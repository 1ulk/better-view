package app.betterview.dash;

import android.content.Context;

import java.io.File;
import java.io.IOException;

import app.betterview.dash.clipcache.ClipCache;
import app.betterview.dash.clipcache.ClipServer;

/** The app's one clip cache and the local server that plays from it, shared by the plugins. */
final class Clips {

    /** Room for roughly 20 one-minute clips. */
    private static final long MAX_BYTES = 2L * 1024 * 1024 * 1024;

    private static ClipCache cache;
    private static ClipServer server;

    private Clips() {}

    static synchronized ClipCache cache(Context context) {
        if (cache == null) cache = new ClipCache(new File(context.getCacheDir(), "clips"), MAX_BYTES);
        return cache;
    }

    static synchronized ClipServer server(Context context) throws IOException {
        if (server == null) server = new ClipServer(cache(context));
        return server;
    }
}
