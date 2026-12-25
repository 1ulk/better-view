package app.betterview.dash.clipcache;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;

/**
 * Clips copied from the camera, kept in a folder on the phone up to a size
 * limit (oldest first out). A clip is `<hash>.mp4`, with `<hash>.done` next
 * to it once complete; partial files from an earlier run are thrown away.
 */
public final class ClipCache {

    private final File folder;
    private final long maxBytes;
    private final Map<String, ClipDownload> downloads = new HashMap<>();
    /** The clip asked for most recently; the one the viewer is showing. */
    private String current;

    public ClipCache(File folder, long maxBytes) {
        this.folder = folder;
        this.maxBytes = maxBytes;
        //noinspection ResultOfMethodCallIgnored
        folder.mkdirs();
        File[] files = folder.listFiles();
        if (files == null) return;
        for (File file : files) {
            if (file.getName().endsWith(".mp4") && !doneMarker(file).exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    /** The download for this clip: already running, already on the phone, or newly started. */
    public synchronized ClipDownload get(String url, long length) throws IOException {
        current = url;
        ClipDownload existing = downloads.get(url);
        if (existing != null && existing.length == length && !existing.hasFailed()) return existing;
        if (existing != null) forget(url);
        setAsideOthers(url);

        File file = new File(folder, key(url, length) + ".mp4");
        boolean complete = doneMarker(file).exists() && file.length() >= length;
        if (complete) {
            //noinspection ResultOfMethodCallIgnored
            file.setLastModified(System.currentTimeMillis()); // recently used: evicted last
        } else {
            evictFor(length);
        }
        ClipDownload download = new ClipDownload(url, length, file, complete, () -> markDone(file));
        downloads.put(url, download);
        return download;
    }

    /**
     * A different clip is wanted now: set aside the others nobody is reading
     * (a player that's still reading one keeps it until it lets go).
     */
    private void setAsideOthers(String url) {
        for (ClipDownload other : new ArrayList<>(downloads.values())) {
            if (!other.url.equals(url)) setAsideIfUnused(other);
        }
    }

    /** A player request for `download` has finished; set it aside if the viewer has moved on. */
    public synchronized void readerFinished(ClipDownload download) {
        if (!download.url.equals(current)) setAsideIfUnused(download);
    }

    /**
     * Stop a half-finished download nobody's reading, so it doesn't compete
     * for the camera's Wi-Fi (unless it's being saved), and close a finished
     * one; finished clips stay on the phone.
     */
    private void setAsideIfUnused(ClipDownload download) {
        if (download.hasReaders() || downloads.get(download.url) != download) return;
        if (download.isComplete()) {
            download.cancel();
            downloads.remove(download.url);
        } else if (!download.isSaving()) {
            forget(download.url);
        }
    }

    /** Whether the whole clip is on the phone (playable with no camera). Starts nothing. */
    public boolean isCached(String url, long length) {
        File file = new File(folder, key(url, length) + ".mp4");
        return doneMarker(file).exists() && file.length() >= length;
    }

    /**
     * The camera's Wi-Fi has gone: fail every unfinished download at once,
     * so nothing waits on retries that can't succeed. Finished clips stay.
     */
    public synchronized void cameraGone() {
        for (ClipDownload download : new ArrayList<>(downloads.values())) {
            if (download.isComplete()) continue;
            download.fail("the camera's Wi-Fi went off before the whole clip arrived");
            forget(download.url);
        }
    }

    /** Stop downloading this clip and delete what we have (before deleting it on the camera). */
    public synchronized void forget(String url) {
        ClipDownload download = downloads.remove(url);
        if (download != null) deleteCopy(download, download.file);
    }

    /** Also find a complete copy after a restart, when there is no in-memory download for it. */
    public synchronized void forget(String url, long length) {
        ClipDownload download = downloads.remove(url);
        File file = new File(folder, key(url, length) + ".mp4");
        if (download != null) deleteCopy(download, download.file);
        if (download == null || !download.file.equals(file)) deleteCopy(null, file);
    }

    private static void deleteCopy(ClipDownload download, File file) {
        if (download != null) download.cancel();
        //noinspection ResultOfMethodCallIgnored
        file.delete();
        //noinspection ResultOfMethodCallIgnored
        doneMarker(file).delete();
    }

    /** Make room for `incoming` bytes by deleting the least recently used complete clips. */
    private void evictFor(long incoming) {
        File[] clips = folder.listFiles((dir, name) -> name.endsWith(".mp4"));
        if (clips == null) return;
        long used = 0;
        for (File clip : clips) used += clip.length();
        Arrays.sort(clips, Comparator.comparingLong(File::lastModified));
        for (File clip : clips) {
            if (used + incoming <= maxBytes) return;
            if (!doneMarker(clip).exists() || isActive(clip)) continue;
            used -= clip.length();
            //noinspection ResultOfMethodCallIgnored
            clip.delete();
            //noinspection ResultOfMethodCallIgnored
            doneMarker(clip).delete();
        }
    }

    private boolean isActive(File clip) {
        for (ClipDownload download : downloads.values()) {
            if (download.file.equals(clip)) return true;
        }
        return false;
    }

    private static void markDone(File file) {
        try {
            //noinspection ResultOfMethodCallIgnored
            doneMarker(file).createNewFile();
        } catch (IOException ignored) {
            // Then it's downloaded again next time; not worth failing over.
        }
    }

    private static File doneMarker(File clip) {
        return new File(clip.getParentFile(), clip.getName().replace(".mp4", ".done"));
    }

    /** The camera reuses file names once the card wraps around, so the size is part of the key. */
    private static String key(String url, long length) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-1").digest((url + "#" + length).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 10; i++) hex.append(String.format("%02x", digest[i]));
            return hex.toString();
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
