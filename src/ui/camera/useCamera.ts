/**
 * React state for the camera: connecting (Bluetooth + Wi-Fi in the app, by
 * address, or to the demo), its media list, and the actions you can take on it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { connectCameraBluetooth, type CameraBluetooth } from '../../bluetooth/cameraBluetooth';
import { runConnectFlow, type ConnectStep } from '../../camera/connectFlow';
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
  const bluetooth = useRef<CameraBluetooth | null>(null);
  const action = useAsyncAction<CameraAction>();
  const { run } = action;
  const thumbnails = useThumbnails(connection?.client, media, viewing);
  // Fold thumbnails in as they arrive, so components just read `item.thumbnailUrl`.
  const mediaWithThumbnails = useMemo(
    () => media.map((item) => (item.thumbnailUrl || !thumbnails[item.id] ? item : { ...item, thumbnailUrl: thumbnails[item.id] })),
    [media, thumbnails],
  );

  /** Connect to a camera's footage API; throws if it doesn't answer. */
  const openCamera = useCallback(async (client: VirbClient, address: string, isDemo: boolean) => {
    const info = await client.deviceInfo();
    setMedia(await client.mediaList());
    setConnection({ client, info, address, isDemo });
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
            connectBluetooth: () => connectCameraBluetooth({ choose, onDisconnect: () => (bluetooth.current = null) }),
            joinWifi: async (network) => (joined = await joinCameraWifi(network)),
            // The hotspot's gateway is the camera; fall back to the usual addresses.
            openFootage: () =>
              firstAnswering(cameraAddresses(joined), (host) => openCamera(clientFor(host), host, false)),
            onStep: setStep,
          });
          bluetooth.current = result.bluetooth;
        } catch (error) {
          setStep(null);
          throw joined.address ? new Error(`${(error as Error).message} ${describeJoin(joined)}`) : error;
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
        setMedia(await connection.client.mediaList());
      }),
    [connection, run],
  );

  const disconnect = useCallback(async () => {
    setConnection(null);
    setMedia([]);
    setStep(null);
    await bluetooth.current?.disconnect().catch(() => undefined);
    bluetooth.current = null;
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

/** Shown with errors after joining, so failures are easy to diagnose. */
function describeJoin(joined: CameraNetworkDetails): string {
  const routed = joined.bound ? 'yes' : 'no (a VPN may be blocking it)';
  return `(on the camera's Wi-Fi as ${joined.address}, camera at ${joined.gateway ?? 'unknown'}, app traffic routed over it: ${routed})`;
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
