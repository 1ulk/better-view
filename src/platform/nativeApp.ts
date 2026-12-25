/**
 * What only the Android app can do. In a browser these are unavailable and
 * callers fall back to showing instructions instead.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { abortable, sleep, throwIfCancelled } from '../util/async';

/** True inside the Android app, false in a browser. */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** What the phone sees on the camera's network once it has joined. */
export interface CameraNetworkDetails {
  /** This phone's address on the camera's network. */
  address?: string;
  /** The network's gateway: the camera itself. */
  gateway?: string;
  dhcpServer?: string;
  interface?: string;
  /** Whether this app's traffic is now routed over the camera's network. */
  bound?: boolean;
  /** A VPN is running; it can capture the app's traffic to the camera. */
  vpnActive?: boolean;
}

/** The native side lives in android/app/src/main/java/app/betterview/dash/CameraWifiPlugin.java. */
export interface CameraWifiPlugin {
  /**
   * Join the camera's hotspot and route this app's traffic over it. Android asks the user to approve once.
   * `rescan` re-issues the request every few seconds so a just-started hotspot is found sooner; only use
   * it for an already-approved network, since re-issuing would dismiss Android's approval dialog.
   */
  connect(options: { ssid: string; password: string; rescan?: boolean }): Promise<CameraNetworkDetails>;
  /** Stop using the camera's network. */
  disconnect(): Promise<void>;
  /** Whether a VPN is running, which would stop the app reaching the camera. */
  status(): Promise<{ vpnActive: boolean }>;
  /** Fired when the camera's network goes away (e.g. the camera switched its hotspot off). */
  addListener(event: 'lost', listener: () => void): Promise<PluginListenerHandle>;
}

export const CameraWifi = registerPlugin<CameraWifiPlugin>('CameraWifi');

const APPROVED_NETWORKS_KEY = 'betterviewdash.approvedNetworks';

function approvedNetworks(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(APPROVED_NETWORKS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((ssid): ssid is string => typeof ssid === 'string') : [];
  } catch {
    return [];
  }
}

const JOIN_RETRY_DELAY_MS = 3000;

/**
 * Join the camera's hotspot, rescanning quickly if this network was approved
 * before. Tries twice: a camera that still remembers an earlier connection
 * from this phone turns it away until that one times out.
 */
export async function joinCameraWifi(
  network: { ssid: string; password: string },
  signal?: AbortSignal,
): Promise<CameraNetworkDetails> {
  throwIfCancelled(signal);
  const approved = approvedNetworks();
  const connect = () =>
    abortable(CameraWifi.connect({ ...network, rescan: approved.includes(network.ssid) }), signal, () =>
      void CameraWifi.disconnect().catch(() => undefined),
    );
  let details: CameraNetworkDetails;
  try {
    details = await connect();
  } catch {
    // In particular, never let a cancelled first attempt schedule a fresh join.
    throwIfCancelled(signal);
    await abortable(sleep(JOIN_RETRY_DELAY_MS), signal);
    details = await connect();
  }
  throwIfCancelled(signal);
  if (!approved.includes(network.ssid)) {
    try {
      localStorage.setItem(APPROVED_NETWORKS_KEY, JSON.stringify([...approved, network.ssid]));
    } catch {
      // Not remembered: next time is just a little slower.
    }
  }
  return details;
}
