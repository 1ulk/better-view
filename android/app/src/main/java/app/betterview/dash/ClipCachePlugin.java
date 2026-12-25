package app.betterview.dash;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;

import org.json.JSONObject;

import app.betterview.dash.clipcache.ClipDownload;
import app.betterview.dash.clipcache.ClipServer;

/**
 * Plays clips through a cache on the phone (see clipcache/ClipServer): the
 * web side asks for the local server's port and points the video player at it.
 */
@CapacitorPlugin(name = "ClipCache")
public class ClipCachePlugin extends Plugin {

    @PluginMethod
    public void server(PluginCall call) {
        try {
            ClipServer server = Clips.server(getContext());
            JSObject result = new JSObject();
            result.put("port", server.port());
            result.put("token", server.token());
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Couldn't start the clip player: " + error.getMessage());
        }
    }

    /**
     * Start copying a clip's full-quality file to the phone while the viewer
     * plays its preview, so it can switch to full quality and save instantly.
     */
    @PluginMethod
    public void prefetch(PluginCall call) {
        String url = call.getString("url");
        long length = call.getData().optLong("length", 0L);
        if (url == null || length <= 0) {
            call.reject("url and length are required");
            return;
        }
        try {
            ClipDownload download = Clips.cache(getContext()).get(url, length);
            download.prioritize(0);
            call.resolve(describe(download));
        } catch (IOException error) {
            call.reject("Couldn't start downloading: " + error.getMessage());
        }
    }

    /** How much of a clip's full-quality file is on the phone. */
    @PluginMethod
    public void progress(PluginCall call) {
        String url = call.getString("url");
        long length = call.getData().optLong("length", 0L);
        if (url == null || length <= 0) {
            call.reject("url and length are required");
            return;
        }
        try {
            call.resolve(describe(Clips.cache(getContext()).get(url, length)));
        } catch (IOException error) {
            call.reject(error.getMessage());
        }
    }

    /** Which of `clips` ([{url, length}]) are fully on the phone, for browsing offline. */
    @PluginMethod
    public void cached(PluginCall call) {
        JSArray clips = call.getArray("clips", new JSArray());
        JSArray onPhone = new JSArray();
        for (int i = 0; i < clips.length(); i++) {
            JSONObject clip = clips.optJSONObject(i);
            if (clip == null) continue;
            String url = clip.optString("url", null);
            long length = clip.optLong("length", 0L);
            if (url != null && length > 0 && Clips.cache(getContext()).isCached(url, length)) onPhone.put(url);
        }
        JSObject result = new JSObject();
        result.put("urls", onPhone);
        call.resolve(result);
    }

    private static JSObject describe(ClipDownload download) {
        JSObject result = new JSObject();
        result.put("bytes", download.downloadedBytes());
        result.put("complete", download.isComplete());
        return result;
    }

    /** Stop downloading a clip and drop the phone's copy, so the camera will let it be deleted. */
    @PluginMethod
    public void forget(PluginCall call) {
        String url = call.getString("url");
        long length = call.getData().optLong("length", 0L);
        if (url == null || length <= 0) {
            call.reject("url and length are required");
            return;
        }
        // The length is part of the file key, so a copy can be found even after an app restart.
        Clips.cache(getContext()).forget(url, length);
        call.resolve();
    }
}
