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
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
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
 *
 * Speed: a freshly switched-on camera needs a few seconds before its hotspot
 * is visible. Android scans once when the request is made and then only on
 * its own slow schedule (~20 s), so with `rescan` we re-issue the request
 * every few seconds; each new request scans immediately.
 */
@CapacitorPlugin(name = "CameraWifi")
public class CameraWifiPlugin extends Plugin {

    private static final String TAG = "CameraWifi";
    /** How long to keep trying to find and join the network. */
    private static final long TIMEOUT_MS = 60_000;
    /** How often to re-issue the request (and so rescan) while the hotspot isn't visible yet. */
    private static final long RESCAN_INTERVAL_MS = 3_000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ConnectivityManager.NetworkCallback callback;
    private Network cameraNetwork;
    private NetworkRequest request;
    /** The JS call waiting for the join to finish; null once answered. */
    private PluginCall pendingCall;
    private long deadline;
    private String ssid;

    @PluginMethod
    public void connect(PluginCall call) {
        String ssid = call.getString("ssid");
        String password = call.getString("password");
        boolean rescan = Boolean.TRUE.equals(call.getBoolean("rescan", false));
        if (ssid == null || password == null) {
            call.reject("ssid and password are required");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Joining the camera's Wi-Fi needs Android 10 or newer");
            return;
        }
        release();

        this.ssid = ssid;
        request = new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                // The camera's network has no internet; don't let Android reject it for that.
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .setNetworkSpecifier(new WifiNetworkSpecifier.Builder()
                        .setSsid(ssid)
                        .setWpa2Passphrase(password)
                        .build())
                .build();
        pendingCall = call;
        deadline = SystemClock.elapsedRealtime() + TIMEOUT_MS;
        requestCameraNetwork();
        handler.postDelayed(rescan ? this::rescanOrGiveUp : this::giveUpIfPending, rescan ? RESCAN_INTERVAL_MS : TIMEOUT_MS);
    }

    /** Checked before connecting, so a VPN can be flagged up front. */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("vpnActive", isVpnActive(connectivity()));
        call.resolve(result);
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

    private void requestCameraNetwork() {
        ConnectivityManager connectivity = connectivity();
        callback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                handler.removeCallbacksAndMessages(null);
                cameraNetwork = network;
                // From now on every socket this app opens, including the WebView's, goes to the camera.
                boolean bound = connectivity.bindProcessToNetwork(network);
                JSObject details = describe(connectivity.getLinkProperties(network));
                details.put("bound", bound);
                details.put("vpnActive", isVpnActive(connectivity));
                Log.i(TAG, "Joined " + ssid + ": " + details);
                answer(details, null);
            }

            @Override
            public void onUnavailable() {
                answer(null, "Couldn't join the camera's Wi-Fi. Is its hotspot on, and was the request approved?");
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
        connectivity.requestNetwork(request, callback);
    }

    /** Still not joined: ask again (which scans right away), or give up at the deadline. */
    private void rescanOrGiveUp() {
        if (pendingCall == null || cameraNetwork != null) return;
        if (SystemClock.elapsedRealtime() >= deadline) {
            giveUpIfPending();
            return;
        }
        Log.i(TAG, "Hotspot not joined yet, asking again to trigger a scan");
        unregister();
        requestCameraNetwork();
        handler.postDelayed(this::rescanOrGiveUp, RESCAN_INTERVAL_MS);
    }

    private void giveUpIfPending() {
        if (pendingCall == null) return;
        answer(null, "Couldn't find the camera's Wi-Fi within a minute. Is its hotspot on?");
        release();
    }

    private void answer(JSObject result, String error) {
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) return;
        if (error == null) call.resolve(result);
        else call.reject(error);
    }

    /** Stop using the camera's network; the phone goes back to its normal connection. */
    private void release() {
        handler.removeCallbacksAndMessages(null);
        connectivity().bindProcessToNetwork(null);
        unregister();
        cameraNetwork = null;
        answer(null, "Cancelled");
    }

    private void unregister() {
        if (callback == null) return;
        try {
            connectivity().unregisterNetworkCallback(callback);
        } catch (IllegalArgumentException alreadyUnregistered) {
            // Android already dropped it.
        }
        callback = null;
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

    /** A VPN (e.g. Tailscale) can capture this app's traffic to the camera and send it over mobile data. */
    private static boolean isVpnActive(ConnectivityManager connectivity) {
        for (Network network : connectivity.getAllNetworks()) {
            NetworkCapabilities capabilities = connectivity.getNetworkCapabilities(network);
            if (capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
        }
        return false;
    }

    private ConnectivityManager connectivity() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }
}
