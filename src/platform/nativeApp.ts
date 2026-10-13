/**
 * What only the Android app can do. In a browser these are unavailable and
 * callers fall back to showing instructions instead.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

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
}

/** The native side lives in android/app/src/main/java/app/dashcam/viewer/CameraWifiPlugin.java. */
export interface CameraWifiPlugin {
  /** Join the camera's hotspot and route this app's traffic over it. Android asks the user to approve once. */
  connect(options: { ssid: string; password: string }): Promise<CameraNetworkDetails>;
  /** Stop using the camera's network. */
  disconnect(): Promise<void>;
  /** Fired when the camera's network goes away (e.g. the camera switched its hotspot off). */
  addListener(event: 'lost', listener: () => void): Promise<PluginListenerHandle>;
}

export const CameraWifi = registerPlugin<CameraWifiPlugin>('CameraWifi');
