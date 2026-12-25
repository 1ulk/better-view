package app.betterview.dash;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import app.betterview.dash.clipcache.ClipDownload;

/**
 * Saves camera footage into the phone's gallery and shares it.
 *
 * Clips come from the clip cache (see clipcache/), so a clip that's been
 * watched is saved straight from the phone, and one still downloading is
 * finished rather than fetched twice. Photos are downloaded directly. Either
 * way it happens in this app because only its process is bound to the
 * camera's Wi-Fi (CameraWifiPlugin). Files land in Movies/Better View Dash or
 * Pictures/Better View Dash via MediaStore, which needs no storage permission.
 */
@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {

    private static final String FOLDER = "Better View Dash";
    private static final int BUFFER_BYTES = 256 * 1024;
    private static final long PROGRESS_EVERY_BYTES = 1024 * 1024;
    private static final int TIMEOUT_MS = 15_000;

    /** One download at a time, off the plugin thread so other camera requests keep flowing. */
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void save(PluginCall call) {
        String url = call.getString("url");
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType");
        // The clip's real size from the camera's list; when known, the clip cache is used.
        // (optLong: PluginCall.getLong ignores numbers that arrive as Integers.)
        long length = call.getData().optLong("length", 0L);
        if (url == null || fileName == null || mimeType == null) {
            call.reject("url, fileName and mimeType are required");
            return;
        }
        downloads.execute(() -> {
            try {
                Uri saved = download(url, fileName, mimeType, length);
                JSObject result = new JSObject();
                result.put("uri", saved.toString());
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Couldn't save " + fileName + ": " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        String uri = call.getString("uri");
        String mimeType = call.getString("mimeType", "video/mp4");
        if (uri == null) {
            call.reject("uri is required");
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mimeType)
                .putExtra(Intent.EXTRA_STREAM, Uri.parse(uri))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().runOnUiThread(() -> getActivity().startActivity(Intent.createChooser(send, "Share")));
        call.resolve();
    }

    private Uri download(String url, String fileName, String mimeType, long length) throws IOException {
        boolean video = mimeType.startsWith("video/");
        Uri collection = video
                ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String folder = (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/" + FOLDER;

        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folder);
        // Hidden from other apps until the download completes.
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        ContentResolver resolver = getContext().getContentResolver();
        Uri item = resolver.insert(collection, values);
        if (item == null) throw new IOException("the gallery refused a new file");

        try (OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("couldn't write to the gallery");
            if (length > 0) copyFromClipCache(url, length, out);
            else copyFromCamera(url, out);
        } catch (IOException error) {
            resolver.delete(item, null, null);
            throw error;
        }

        ContentValues finished = new ContentValues();
        finished.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(item, finished, null, null);
        return item;
    }

    private void copyFromClipCache(String url, long length, OutputStream out) throws IOException {
        File file;
        try {
            ClipDownload download = Clips.cache(getContext()).get(url, length);
            download.awaitComplete((bytes, total) -> reportProgress(url, bytes, total));
            file = download.file;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException("interrupted");
        }
        try (InputStream in = new FileInputStream(file)) {
            copy(in, out, length);
        }
    }

    private void copyFromCamera(String url, OutputStream out) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        try (InputStream in = connection.getInputStream()) {
            long total = connection.getContentLengthLong();
            long done = 0;
            long reported = 0;
            byte[] buffer = new byte[BUFFER_BYTES];
            for (int read; (read = in.read(buffer)) != -1; ) {
                out.write(buffer, 0, read);
                done += read;
                if (done - reported >= PROGRESS_EVERY_BYTES) {
                    reportProgress(url, done, total);
                    reported = done;
                }
            }
            reportProgress(url, done, total);
        } finally {
            connection.disconnect();
        }
    }

    /** Copy exactly `length` bytes (the cache file can be longer than the clip). */
    private static void copy(InputStream in, OutputStream out, long length) throws IOException {
        byte[] buffer = new byte[BUFFER_BYTES];
        for (long left = length; left > 0; ) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, left));
            if (read == -1) throw new IOException("the cached clip is shorter than expected");
            out.write(buffer, 0, read);
            left -= read;
        }
    }

    private void reportProgress(String url, long bytes, long total) {
        JSObject progress = new JSObject();
        progress.put("url", url);
        progress.put("bytes", bytes);
        progress.put("total", total);
        notifyListeners("progress", progress);
    }

    @Override
    protected void handleOnDestroy() {
        downloads.shutdownNow();
    }
}
