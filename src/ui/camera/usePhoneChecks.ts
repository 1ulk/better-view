/**
 * Phone settings that stop the app reaching the camera (Android app only):
 *
 * - a VPN (like Tailscale) captures the app's traffic, checked when the
 *   screen shows and whenever the app comes back to the foreground;
 * - Bluetooth being off, watched live. Only once a camera has been
 *   connected, so a first-time user isn't asked for Bluetooth permission
 *   before tapping Connect.
 */
import { useEffect, useState } from 'react';
import { rememberedCamera, watchBluetooth } from '../../bluetooth/cameraBluetooth';
import { CameraWifi, isNativeApp } from '../../platform/nativeApp';

export function usePhoneChecks(): { vpnActive: boolean; bluetoothOff: boolean } {
  const [vpnActive, setVpnActive] = useState(false);
  const [bluetoothOff, setBluetoothOff] = useState(false);

  useEffect(() => {
    if (!isNativeApp()) return;
    const check = () => {
      if (document.visibilityState === 'visible') {
        CameraWifi.status().then(({ vpnActive }) => setVpnActive(vpnActive), () => undefined);
      }
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  useEffect(() => {
    if (!isNativeApp() || !rememberedCamera()) return;
    const stop = watchBluetooth((enabled) => setBluetoothOff(!enabled));
    return () => void stop.then((stopWatching) => stopWatching());
  }, []);

  return { vpnActive, bluetoothOff };
}
