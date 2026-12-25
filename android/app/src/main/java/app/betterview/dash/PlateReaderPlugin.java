package app.betterview.dash;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.util.Base64;
import android.util.Log;

import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import app.betterview.dash.clipcache.ClipDownload;
import app.betterview.dash.plates.ArgbFrame;
import app.betterview.dash.plates.PlateResult;
import app.betterview.dash.plates.PlateScanner;

/**
 * Reads the number plates in one clip, on the phone (see the :plates module).
 * Nothing leaves the device: the models are in the app, the clip is the
 * phone's own copy (fetched in full quality first if needed), and the results
 * go back to the web side, which keeps them with that clip.
 */
@CapacitorPlugin(name = "PlateReader")
public class PlateReaderPlugin extends Plugin {

    private static final String TAG = "PlateReader";
    /** Plate pictures are scaled up to about this wide, so they're legible on screen. */
    private static final int PICTURE_WIDTH = 360;

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    /** The read in progress; cancelling flips its own flag, so a later read can't un-cancel it. */
    private final AtomicReference<AtomicBoolean> current = new AtomicReference<>();
    private PlateScanner scanner;
    /** Which maths library the models run on, for the log. */
    private String accelerator = "default CPU";

    @PluginMethod
    public void read(PluginCall call) {
        String url = call.getString("url");
        long length = call.getData().optLong("length", 0L);
        if (url == null || length <= 0) {
            call.reject("url and length are required");
            return;
        }
        AtomicBoolean cancelled = new AtomicBoolean();
        AtomicBoolean previous = current.getAndSet(cancelled);
        if (previous != null) previous.set(true); // one read at a time: the newest wins
        work.execute(() -> {
            try {
                ClipDownload clip = Clips.cache(getContext()).get(url, length);
                if (!clip.isComplete()) {
                    clip.awaitComplete((bytes, total) -> progress("download", (double) bytes / total), cancelled::get);
                }
                long started = System.currentTimeMillis();
                List<PlateResult> plates = scanner().scan(new VideoFrames(clip.file), new PlateScanner.Progress() {
                    @Override
                    public void update(double fraction) {
                        progress("reading", fraction);
                    }

                    @Override
                    public boolean cancelled() {
                        return cancelled.get();
                    }
                });
                if (cancelled.get()) {
                    call.reject("Cancelled");
                    return;
                }
                Log.i(TAG, "Read " + plates.size() + " plates in " + (System.currentTimeMillis() - started) + " ms; "
                        + scanner().lastRun() + " on " + accelerator);
                JSArray found = new JSArray();
                for (PlateResult plate : plates) found.put(describe(plate));
                JSObject result = new JSObject();
                result.put("plates", found);
                call.resolve(result);
            } catch (Exception error) {
                Log.w(TAG, "Plate reading failed", error);
                call.reject(cancelled.get() ? "Cancelled" : "Couldn't read plates: " + error.getMessage());
            } finally {
                current.compareAndSet(cancelled, null);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        AtomicBoolean reading = current.get();
        if (reading != null) reading.set(true);
        call.resolve();
    }

    /** The models are loaded once, on first use (they're 13 MB). */
    private synchronized PlateScanner scanner() throws Exception {
        if (scanner == null) {
            OrtSession.SessionOptions options = new OrtSession.SessionOptions();
            options.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors())));
            try {
                options.addXnnpack(Collections.emptyMap()); // faster on ARM where available
                accelerator = "XNNPACK";
            } catch (Throwable unavailable) {
                accelerator = "default CPU (XNNPACK unavailable: " + unavailable.getMessage() + ")";
            }
            OrtEnvironment environment = OrtEnvironment.getEnvironment();
            environment.setTelemetry(false);
            scanner = PlateScanner.withModels(environment, asset("plates/plate-detector.onnx"),
                    asset("plates/plate-reader.onnx"), options);
        }
        return scanner;
    }

    private byte[] asset(String name) throws IOException {
        AssetManager assets = getContext().getAssets();
        try (InputStream in = assets.open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = in.read(buffer)) != -1; ) out.write(buffer, 0, read);
            return out.toByteArray();
        }
    }

    private void progress(String stage, double fraction) {
        JSObject progress = new JSObject();
        progress.put("stage", stage);
        progress.put("fraction", fraction);
        notifyListeners("progress", progress);
    }

    private static JSObject describe(PlateResult plate) throws org.json.JSONException {
        JSObject json = new JSObject();
        json.put("text", plate.text());
        json.put("display", plate.display());
        json.put("confidence", plate.confidence());
        json.put("region", plate.region());
        json.put("firstSeen", plate.firstSeen());
        json.put("lastSeen", plate.lastSeen());
        json.put("bestTime", plate.bestTime());
        json.put("sightings", plate.sightings());
        if (plate.colour() != null) json.put("colour", plate.colour());
        json.put("picture", picture(plate.picture()));
        JSArray box = new JSArray();
        for (float value : plate.box()) box.put((double) value);
        json.put("box", box);
        return json;
    }

    /** The plate's picture as a JPEG data URL, scaled up so it's legible. */
    private static String picture(ArgbFrame frame) {
        Bitmap bitmap = Bitmap.createBitmap(frame.pixels, frame.width, frame.height, Bitmap.Config.ARGB_8888);
        if (frame.width < PICTURE_WIDTH) {
            int height = Math.round(frame.height * (float) PICTURE_WIDTH / frame.width);
            bitmap = Bitmap.createScaledBitmap(bitmap, PICTURE_WIDTH, height, true);
        }
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, 85, jpeg);
        return "data:image/jpeg;base64," + Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP);
    }

    @Override
    protected void handleOnDestroy() {
        AtomicBoolean reading = current.get();
        if (reading != null) reading.set(true);
        work.shutdownNow();
    }
}
