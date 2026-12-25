package app.betterview.dash.clipcache;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicInteger;

import android.util.Log;

/**
 * One clip being copied from the camera into a cache file, over a single
 * connection at a time.
 *
 * The camera answers each request slowly (a second or more) and stores the
 * MP4 index at the end of the file, so a player on its own makes several
 * slow round trips before the first frame. Here, readers say where they
 * want to read (`prioritize`) and the download jumps there, then carries on
 * filling the rest of the file in order, so later reads, replays and saves
 * come from the phone.
 */
public final class ClipDownload {

    /** How far ahead of the current position a new read can be and still be reached by carrying on. */
    private static final long LOOKAHEAD_BYTES = 8L * 1024 * 1024;
    private static final int BUFFER_BYTES = 64 * 1024;
    private static final int TIMEOUT_MS = 15_000;
    private static final int MAX_FAILURES = 5;
    private static final String TAG = "ClipCache";

    final String url;
    /** The clip's real size from the camera's media list; the file on the card is padded past it. */
    final long length;
    public final File file;

    private final ByteRanges have = new ByteRanges();
    private final RandomAccessFile store;
    private final Runnable onComplete;
    private volatile long priority = 0;
    private volatile boolean cancelled;
    /** Being saved to the gallery: keep downloading even when another clip is opened. */
    private volatile boolean saving;
    /** Player requests currently reading this clip. */
    private final AtomicInteger readers = new AtomicInteger();
    private volatile IOException failure;
    private Thread worker;

    ClipDownload(String url, long length, File file, boolean alreadyComplete, Runnable onComplete) throws IOException {
        this.url = url;
        this.length = length;
        this.file = file;
        this.onComplete = onComplete;
        this.store = new RandomAccessFile(file, "rw");
        if (alreadyComplete) have.add(0, length);
    }

    /** Start downloading in the background, if there's anything left to fetch. */
    synchronized void start() {
        if (worker != null || isComplete()) return;
        worker = new Thread(this::run, "ClipDownload");
        worker.setDaemon(true);
        worker.start();
    }

    /** Fetch from `offset` next, because a reader is waiting there. */
    public void prioritize(long offset) {
        priority = Math.max(0, Math.min(offset, length));
        start();
    }

    /** Gave up after repeated errors (e.g. the camera said the file doesn't exist). */
    boolean hasFailed() {
        return failure != null;
    }

    public boolean isComplete() {
        return have.firstMissing(0, length) >= length;
    }

    boolean isSaving() {
        return saving;
    }

    void addReader() {
        readers.incrementAndGet();
    }

    void removeReader() {
        readers.decrementAndGet();
    }

    boolean hasReaders() {
        return readers.get() > 0;
    }

    public long downloadedBytes() {
        return have.total();
    }

    /**
     * Read up to `count` bytes at `position` into `buffer`, waiting up to
     * `timeoutMs` for them to arrive. Returns how many were read.
     */
    int read(long position, byte[] buffer, int count, long timeoutMs) throws IOException, InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        synchronized (this) {
            while (have.availableFrom(position) <= position) {
                if (failure != null) throw failure;
                if (cancelled) throw new IOException("cancelled");
                long remaining = deadline - System.currentTimeMillis();
                if (remaining <= 0) throw new IOException("timed out waiting for the camera");
                wait(remaining);
            }
        }
        int available = (int) Math.min(count, have.availableFrom(position) - position);
        synchronized (store) {
            store.seek(position);
            store.readFully(buffer, 0, available);
        }
        return available;
    }

    /** Wait until the whole clip is here, reporting downloaded bytes about every half second. */
    public void awaitComplete(Progress progress) throws IOException, InterruptedException {
        awaitComplete(progress, () -> false);
    }

    /** As above, giving up (with "cancelled") once `stop` says so; the download itself carries on. */
    public void awaitComplete(Progress progress, java.util.function.BooleanSupplier stop) throws IOException, InterruptedException {
        saving = true;
        prioritize(have.firstMissing(0, length));
        synchronized (this) {
            while (!isComplete()) {
                // A failure says why (e.g. the camera went); check it before plain cancellation.
                if (failure != null) throw failure;
                if (cancelled || stop.getAsBoolean()) throw new IOException("cancelled");
                progress.update(downloadedBytes(), length);
                wait(500);
            }
        }
        progress.update(length, length);
    }

    public interface Progress {
        void update(long bytes, long total);
    }

    /** Give up for good (e.g. the camera has gone): everyone waiting gets `reason`. */
    void fail(String reason) {
        failure = new IOException(reason);
        synchronized (this) {
            notifyAll();
        }
        if (worker != null) worker.interrupt();
    }

    /** Stop downloading and close the cache file (the camera then lets go of the clip too). */
    void cancel() {
        cancelled = true;
        synchronized (this) {
            notifyAll();
        }
        if (worker != null) worker.interrupt();
        try {
            synchronized (store) {
                store.close();
            }
        } catch (IOException ignored) {
            // Closing anyway.
        }
    }

    private void run() {
        int failures = 0;
        while (!cancelled && failure == null) {
            long from = have.firstMissing(priority, length);
            if (from >= length) from = have.firstMissing(0, length);
            if (from >= length) break;
            long to = have.nextPresent(from, length);
            try {
                stream(from, to);
                failures = 0;
            } catch (IOException error) {
                if (cancelled || failure != null) return;
                Log.w(TAG, name() + ": fetching " + from + "-" + to + " failed: " + error.getMessage());
                if (++failures >= MAX_FAILURES) {
                    failure = error;
                    synchronized (this) {
                        notifyAll();
                    }
                    return;
                }
                sleepQuietly(500L * failures);
            }
        }
        if (!cancelled && isComplete()) onComplete.run();
        synchronized (this) {
            notifyAll();
        }
    }

    /** Copy bytes [from, to) from the camera, stopping early if a reader needs something far from here. */
    private void stream(long from, long to) throws IOException {
        long started = System.currentTimeMillis();
        Log.i(TAG, name() + ": fetching " + from + "-" + to + " (wanted at " + priority + ")");
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        // Open-ended, like the WebView's own player: the camera served a bounded range
        // ("bytes=0-49999999") at a small fraction of the speed. Reading stops at `to`.
        connection.setRequestProperty("Range", "bytes=" + from + "-");
        try (InputStream in = connection.getInputStream()) {
            if (connection.getResponseCode() != HttpURLConnection.HTTP_PARTIAL && from > 0) {
                throw new IOException("the camera ignored the byte range (HTTP " + connection.getResponseCode() + ")");
            }
            Log.i(TAG, name() + ": camera answered in " + (System.currentTimeMillis() - started) + " ms");
            byte[] buffer = new byte[BUFFER_BYTES];
            long position = from;
            while (position < to && !cancelled && failure == null) {
                int read = in.read(buffer, 0, (int) Math.min(buffer.length, to - position));
                if (read == -1) throw new IOException("the camera ended the clip early");
                synchronized (store) {
                    store.seek(position);
                    store.write(buffer, 0, read);
                }
                have.add(position, position + read);
                position += read;
                synchronized (this) {
                    notifyAll();
                }
                if (!stillWanted(position)) {
                    Log.i(TAG, name() + ": jumping to " + priority + " after " + rate(from, position, started));
                    return;
                }
            }
            Log.i(TAG, name() + ": fetched " + from + "-" + position + ", " + rate(from, position, started));
        } finally {
            connection.disconnect();
        }
    }

    private String name() {
        return url.substring(url.lastIndexOf('/') + 1);
    }

    private static String rate(long from, long to, long startedMs) {
        long ms = Math.max(1, System.currentTimeMillis() - startedMs);
        return String.format(java.util.Locale.ROOT, "%.1f MB in %.1f s (%.2f MB/s)", (to - from) / 1e6, ms / 1e3, (to - from) / 1e3 / ms);
    }

    /** Whether carrying on from `position` soon reaches what the latest reader is waiting for. */
    private boolean stillWanted(long position) {
        long needed = have.firstMissing(priority, length);
        return needed >= length || (needed >= position && needed <= position + LOOKAHEAD_BYTES);
    }

    private static void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
