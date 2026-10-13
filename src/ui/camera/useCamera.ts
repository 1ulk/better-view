/**
 * React state for the camera: connecting (Bluetooth + Wi-Fi in the app, by
 * address, or to the demo), its media list, and the actions you can take on it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { connectCameraBluetooth } from '../../bluetooth/cameraBluetooth';
import { runConnectFlow, type ConnectStep } from '../../camera/connectFlow';
import { loadMediaList, saveMediaList } from '../../camera/mediaListCache';
import { createSimulatedCamera } from '../../camera/simulatedCamera';
import { httpTransport, VirbClient } from '../../camera/virbClient';
import type { CameraInfo, CameraMediaItem } from '../../camera/virbProtocol';
import { CameraWifi, isNativeApp, joinCameraWifi, type CameraNetworkDetails } from '../../platform/nativeApp';
import { useAsyncAction } from '../shared';
import { useThumbnails } from './useThumbnails';

export interface CameraConnection {
  client: VirbClient;
  info: CameraInfo;
  /** Where the camera is, e.g. "192.168.0.1" or "demo". */
  address: string;
  isDemo: boolean;
}

type CameraAction = 'connect' | 'bluetooth' | 'refresh' | 'save' | 'snap' | 'delete';

export const DEFAULT_CAMERA_ADDRESS = '192.168.0.1';
/** Where Garmin cameras put themselves on their own hotspot (both appear in the app). */
const HOTSPOT_ADDRESSES = ['192.168.0.1', '192.168.1.1'];

const clientFor = (host: string) => new VirbClient(httpTransport(host));

/**
 * Cameras switch their hotspot off after a minute without traffic (the
 * `powerSave: 1m` feature), so ask for status this often while connected.
 */
const KEEP_ALIVE_MS = 20_000;

export function useCamera() {
  const [connection, setConnection] = useState<CameraConnection | null>(null);
  const [media, setMedia] = useState<CameraMediaItem[]>([]);
  const [step, setStep] = useState<ConnectStep | null>(null);
  /** A clip is open in the viewer: give it the camera's bandwidth. */
  const [viewing, setViewing] = useState(false);
  const action = useAsyncAction<CameraAction>();
  const { run } = action;
  const thumbnails = useThumbnails(connection?.client, media, viewing);
  // Fold thumbnails in as they arrive, so components just read `item.thumbnailUrl`.
  const mediaWithThumbnails = useMemo(
    () => media.map((item) => (item.thumbnailUrl || !thumbnails[item.id] ? item : { ...item, thumbnailUrl: thumbnails[item.id] })),
    [media, thumbnails],
  );

  /**
   * Connect to a camera's footage API; throws if it doesn't answer. The last
   * list seen for this camera shows straight away while the fresh one loads.
   */
  const openCamera = useCallback(async (client: VirbClient, address: string, isDemo: boolean) => {
    const info = await client.deviceInfo();
    const cached = isDemo ? undefined : loadMediaList(info);
    if (cached) {
      setMedia(cached);
      setConnection({ client, info, address, isDemo });
    }
    const fresh = await client.mediaList();
    setMedia(fresh);
    setConnection((current) => current ?? { client, info, address, isDemo });
    if (!isDemo) saveMediaList(info, fresh);
  }, []);

  const connect = useCallback(
    (address: string) => run('connect', () => openCamera(clientFor(address.trim()), address.trim(), false)),
    [openCamera, run],
  );

  const connectDemo = useCallback(
    () => run('connect', () => openCamera(new VirbClient(createSimulatedCamera().transport), 'demo', true)),
    [openCamera, run],
  );

  /**
   * The whole thing: Bluetooth → hotspot details → join hotspot → footage. Android app only.
   * `choose` shows the camera picker even when a camera is remembered.
   */
  const connectWithBluetooth = useCallback(
    (choose = false) =>
      run('bluetooth', async () => {
        let joined: CameraNetworkDetails = {};
        try {
          const result = await runConnectFlow({
            connectBluetooth: () => connectCameraBluetooth({ choose }),
            joinWifi: async (network) => (joined = await joinCameraWifi(network)),
            // The hotspot's gateway is the camera; fall back to the usual addresses.
            openFootage: () =>
              firstAnswering(cameraAddresses(joined), (host) => openCamera(clientFor(host), host, false)),
            onStep: setStep,
          });
          // The hotspot stays up without Bluetooth (measured on a Mini 2), so let the camera go.
          await result.bluetooth.disconnect().catch(() => undefined);
        } catch (error) {
          setStep(null);
          throw joined.address ? explainJoinFailure(error as Error, joined) : error;
        }
      }),
    [openCamera, run],
  );

  /** Run something against the camera, then reload the media list. */
  const thenRefresh = useCallback(
    (key: CameraAction, work: (client: VirbClient) => Promise<unknown>) =>
      run(key, async () => {
        if (!connection) return;
        await work(connection.client);
        const fresh = await connection.client.mediaList();
        setMedia(fresh);
        if (!connection.isDemo) saveMediaList(connection.info, fresh);
      }),
    [connection, run],
  );

  const disconnect = useCallback(async () => {
    setConnection(null);
    setMedia([]);
    setStep(null);
    if (isNativeApp()) await CameraWifi.disconnect().catch(() => undefined);
  }, []);

  // Keep the camera's hotspot awake while we're looking at it.
  useEffect(() => {
    if (!connection || connection.isDemo) return;
    const timer = setInterval(() => void connection.client.status().catch(() => undefined), KEEP_ALIVE_MS);
    return () => clearInterval(timer);
  }, [connection]);

  // In the app, notice when the camera's hotspot goes away anyway.
  useEffect(() => {
    if (!isNativeApp()) return;
    const listener = CameraWifi.addListener('lost', () => {
      setConnection(null);
      setStep(null);
      action.setError(new Error("The camera's Wi-Fi switched off. Tap Connect to wake it up again."));
    });
    return () => void listener.then((handle) => handle.remove());
  }, [action.setError]);

  return {
    connection,
    media: mediaWithThumbnails,
    step,
    setViewing,
    pending: action.pending,
    error: action.error,
    clearError: action.clearError,
    connect,
    connectDemo,
    connectWithBluetooth,
    refresh: () => thenRefresh('refresh', async () => undefined),
    saveVideo: () => thenRefresh('save', (client) => client.saveVideo()),
    snapPicture: () => thenRefresh('snap', (client) => client.snapPicture()),
    deleteMedia: (items: CameraMediaItem[]) => thenRefresh('delete', (client) => client.deleteMedia(items)),
    disconnect,
  };
}

export type CameraState = ReturnType<typeof useCamera>;

function cameraAddresses(joined: CameraNetworkDetails): string[] {
  return [...new Set([joined.gateway, joined.dhcpServer, ...HOTSPOT_ADDRESSES].filter((host): host is string => !!host))];
}

/** Explains a failure after joining, so the fix is obvious. */
function explainJoinFailure(error: Error, joined: CameraNetworkDetails): Error {
  if (joined.vpnActive) {
    return new Error(
      "Joined the camera's Wi-Fi, but a VPN (such as Tailscale) is on and is sending the app's traffic elsewhere. Pause the VPN and connect again.",
    );
  }
  const routed = joined.bound ? 'yes' : 'no';
  return new Error(
    `${error.message} (on the camera's Wi-Fi as ${joined.address}, camera at ${joined.gateway ?? 'unknown'}, app traffic routed over it: ${routed})`,
  );
}

/** Try each address in turn; resolve with the first that works. */
async function firstAnswering(addresses: string[], attempt: (address: string) => Promise<void>): Promise<void> {
  let lastError: unknown;
  for (const address of addresses) {
    try {
      return await attempt(address);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
