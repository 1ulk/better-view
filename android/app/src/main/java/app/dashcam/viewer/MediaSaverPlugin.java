package app.dashcam.viewer;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Saves camera footage into the phone's gallery and shares it.
 *
 * Downloads run here rather than through Android's DownloadManager because
 * only this app's process is bound to the camera's Wi-Fi (CameraWifiPlugin);
 * the system downloader wouldn't reach it. Files land in Movies/Dash Cam or
 * Pictures/Dash Cam via MediaStore, which needs no storage permission on
 * Android 10+.
 */
@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {

    private static final String FOLDER = "Dash Cam";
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
        if (url == null || fileName == null || mimeType == null) {
            call.reject("url, fileName and mimeType are required");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving needs Android 10 or newer");
            return;
        }
        downloads.execute(() -> {
            try {
                Uri saved = download(url, fileName, mimeType);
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

    private Uri download(String url, String fileName, String mimeType) throws IOException {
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

        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        try (InputStream in = connection.getInputStream(); OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("couldn't write to the gallery");
            long total = connection.getContentLengthLong();
            byte[] buffer = new byte[BUFFER_BYTES];
            long done = 0;
            long reported = 0;
            for (int read; (read = in.read(buffer)) != -1; ) {
                out.write(buffer, 0, read);
                done += read;
                if (done - reported >= PROGRESS_EVERY_BYTES) {
                    reportProgress(url, done, total);
                    reported = done;
                }
            }
            reportProgress(url, done, total);
        } catch (IOException error) {
            resolver.delete(item, null, null);
            throw error;
        } finally {
            connection.disconnect();
        }

        ContentValues finished = new ContentValues();
        finished.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(item, finished, null, null);
        return item;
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
