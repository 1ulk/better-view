package app.betterview.dash;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins that live in this app (rather than an npm package) are registered by hand.
        registerPlugin(CameraWifiPlugin.class);
        registerPlugin(MediaSaverPlugin.class);
        registerPlugin(ClipCachePlugin.class);
        registerPlugin(PlateReaderPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
