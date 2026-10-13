/**
 * Whether a VPN is on (Android app only), checked when the screen shows and
 * whenever the app comes back to the foreground, since a VPN like Tailscale
 * stops the app reaching the camera.
 */
import { useEffect, useState } from 'react';
import { CameraWifi, isNativeApp } from '../../platform/nativeApp';

export function useVpnCheck(): boolean {
  const [vpnActive, setVpnActive] = useState(false);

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

  return vpnActive;
}
