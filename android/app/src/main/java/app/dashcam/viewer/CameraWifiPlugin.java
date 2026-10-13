package app.dashcam.viewer;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.RouteInfo;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.util.Log;

import java.net.Inet4Address;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Joins the dash cam's Wi-Fi hotspot and routes this app's traffic over it.
 *
 * Android 10+ lets an app request a specific Wi-Fi network without changing
 * the phone's main connection: the user approves once in a system dialog,
 * the rest of the phone keeps using mobile data, and only this app talks to
 * the camera. That's the same mechanism Garmin Drive uses, minus the retries.
 */
@CapacitorPlugin(name = "CameraWifi")
public class CameraWifiPlugin extends Plugin {

    private static final String TAG = "CameraWifi";

    /** How long Android may spend finding and joining the network before giving up. */
    private static final int TIMEOUT_MS = 60_000;

    private ConnectivityManager.NetworkCallback callback;
    private Network cameraNetwork;

    @PluginMethod
    public void connect(PluginCall call) {
        String ssid = call.getString("ssid");
        String password = call.getString("password");
        if (ssid == null || password == null) {
            call.reject("ssid and password are required");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Joining the camera's Wi-Fi needs Android 10 or newer");
            return;
        }
        release();

        ConnectivityManager connectivity = connectivity();
        NetworkRequest request = new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                // The camera's network has no internet; don't let Android reject it for that.
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .setNetworkSpecifier(new WifiNetworkSpecifier.Builder()
                        .setSsid(ssid)
                        .setWpa2Passphrase(password)
                        .build())
                .build();

        callback = new ConnectivityManager.NetworkCallback() {
            private boolean answered = false;

            @Override
            public void onAvailable(Network network) {
                cameraNetwork = network;
                // From now on every socket this app opens, including the WebView's, goes to the camera.
                boolean bound = connectivity.bindProcessToNetwork(network);
                JSObject details = describe(connectivity.getLinkProperties(network));
                details.put("bound", bound);
                Log.i(TAG, "Joined " + ssid + ": " + details);
                if (!answered) {
                    answered = true;
                    call.resolve(details);
                }
            }

            @Override
            public void onUnavailable() {
                if (!answered) {
                    answered = true;
                    call.reject("Couldn't join the camera's Wi-Fi. Is its hotspot on, and was the request approved?");
                }
                callback = null;
            }

            @Override
            public void onLost(Network network) {
                if (network.equals(cameraNetwork)) {
                    connectivity.bindProcessToNetwork(null);
                    cameraNetwork = null;
                    notifyListeners("lost", new JSObject());
                }
            }
        };
        connectivity.requestNetwork(request, callback, TIMEOUT_MS);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        release();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        release();
    }

    /** Stop using the camera's network; the phone goes back to its normal connection. */
    private void release() {
        if (callback == null) return;
        ConnectivityManager connectivity = connectivity();
        connectivity.bindProcessToNetwork(null);
        try {
            connectivity.unregisterNetworkCallback(callback);
        } catch (IllegalArgumentException alreadyUnregistered) {
            // Android already dropped it (e.g. after onUnavailable).
        }
        callback = null;
        cameraNetwork = null;
    }

    /**
     * The phone's address on the camera's network and the network's gateway,
     * which is the camera itself.
     */
    private static JSObject describe(LinkProperties properties) {
        JSObject details = new JSObject();
        if (properties == null) return details;
        for (LinkAddress address : properties.getLinkAddresses()) {
            if (address.getAddress() instanceof Inet4Address) {
                details.put("address", address.getAddress().getHostAddress());
            }
        }
        for (RouteInfo route : properties.getRoutes()) {
            if (route.isDefaultRoute() && route.getGateway() instanceof Inet4Address) {
                details.put("gateway", route.getGateway().getHostAddress());
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && properties.getDhcpServerAddress() != null) {
            details.put("dhcpServer", properties.getDhcpServerAddress().getHostAddress());
        }
        details.put("interface", properties.getInterfaceName());
        return details;
    }

    private ConnectivityManager connectivity() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }
}
