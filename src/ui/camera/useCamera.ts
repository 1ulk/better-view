/**
 * React state for the camera: connecting (Bluetooth + Wi-Fi in the app, by
 * address, or to the demo), its media list and storage, and the actions you
 * can take on it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { connectCameraBluetooth } from '../../bluetooth/cameraBluetooth';
import { saveCurrentClip, takePhoto } from '../../bluetooth/cameraTriggers';
import type { CameraNetwork } from '../../bluetooth/cameraWifi';
import { cameraLabels, knownCameraModels, rememberCameraModel } from '../../camera/cameraNames';
import { runConnectFlow, runJoinFlow, type ConnectStep, type JoinFlowDeps } from '../../camera/connectFlow';
import { rememberVisit } from '../../camera/lastVisit';
import { loadMediaList, saveMediaList, type SavedList } from '../../camera/mediaListCache';
import { forgetPlates } from '../../camera/plateStore';
import { createSimulatedCamera, DEMO_CAMERAS } from '../../camera/simulatedCamera';
import { httpTransport, VirbClient } from '../../camera/virbClient';
import type { CameraInfo, CameraMediaItem, CameraStatus } from '../../camera/virbProtocol';
import { clipsOnPhone, forgetClips } from '../../platform/clipCache';
import { CameraWifi, isNativeApp, joinCameraWifi, type CameraNetworkDetails } from '../../platform/nativeApp';
import { isCancelled, throwIfCancelled } from '../../util/async';
import { useAsyncAction } from '../shared';
import { useThumbnails } from './useThumbnails';

export interface CameraConnection {
  client: VirbClient;
  info: CameraInfo;
  /** Where the camera is, e.g. "192.168.0.1" or "demo". */
  address: string;
  isDemo: boolean;
  /**
   * Browsing what's on this phone with no camera: the last list seen and the
   * clips cached here. `savedAt` is when that list was read from the camera.
   */
  offline?: {
    savedAt: Date;
    /** Set when the camera's Wi-Fi went off mid-session, rather than offline browsing chosen from the start. */
    wifiOff?: boolean;
  };
  /** The hotspot we joined, when the app joined it. */
  network?: CameraNetwork;
}

type CameraAction = 'connect' | 'bluetooth' | 'switch' | 'quick' | 'refresh' | 'save' | 'snap' | 'delete';

/** Things the camera can do over Bluetooth alone, without joining its Wi-Fi. */
export type QuickAction = 'photo' | 'clip';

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
  const [status, setStatus] = useState<CameraStatus>();
  /** Every camera in the multi-camera set-up we last connected through, including that one. */
  const [cameraGroup, setCameraGroup] = useState<CameraNetwork[]>([]);
  /** Wi-Fi name → model, for labelling the cameras in the set-up. */
  const [models, setModels] = useState(knownCameraModels);
  /** The demo's simulated cameras, kept while switching between them so changes stick. */
  const demoClients = useRef(new Map<string, VirbClient>());
  /** Aborts the connection attempt in progress (the Cancel button). */
  const connecting = useRef<AbortController | null>(null);

  /** A fresh signal for a new connection attempt, replacing any earlier one. */
  const startConnecting = useCallback(() => {
    connecting.current?.abort();
    connecting.current = new AbortController();
    return connecting.current.signal;
  }, []);
  const [step, setStep] = useState<ConnectStep | null>(null);
  /** A short "it worked" message, e.g. after a Bluetooth quick action. */
  const [notice, setNotice] = useState<string | null>(null);
  /** A clip is open in the viewer: give it the camera's bandwidth. */
  const [viewing, setViewing] = useState(false);
  const action = useAsyncAction<CameraAction>();
  const { run } = action;
  // Offline, thumbnails come only from the phone's cache.
  const thumbnails = useThumbnails(connection?.offline ? undefined : connection?.client, media, viewing);
  /** URLs of clips wholly on the phone. */
  const [onPhone, setOnPhone] = useState<Set<string>>(new Set());
  // Fold thumbnails and "on phone" in as they're known, so components just read the item.
  const mediaWithThumbnails = useMemo(
    () =>
      media.map((item) => {
        const thumbnailUrl = item.thumbnailUrl ?? thumbnails[item.id];
        const cached = onPhone.has(item.url);
        return thumbnailUrl === item.thumbnailUrl && cached === !!item.onPhone ? item : { ...item, thumbnailUrl, onPhone: cached };
      }),
    [media, thumbnails, onPhone],
  );

  // Which clips are on the phone: checked when the list changes and when a clip is closed (it may have just finished caching).
  useEffect(() => {
    if (viewing || connection?.isDemo) return;
    let current = true;
    void clipsOnPhone(media).then((urls) => current && setOnPhone(urls));
    return () => {
      current = false;
    };
  }, [media, viewing, connection?.isDemo]);

  /**
   * Connect to a camera's footage API; throws if it doesn't answer. The last
   * list seen for this camera shows straight away while the fresh one loads.
   */
  const openCamera = useCallback(
    async (client: VirbClient, address: string, isDemo: boolean, network?: CameraNetwork, signal?: AbortSignal) => {
      throwIfCancelled(signal);
      const info = await client.deviceInfo();
      throwIfCancelled(signal);
      const opened: CameraConnection = { client, info, address, isDemo, network };
      const cached = isDemo ? undefined : loadMediaList(info);
      if (cached) {
        setMedia(cached);
        setConnection(opened);
      }
      const fresh = await client.mediaList();
      throwIfCancelled(signal);
      setMedia(fresh);
      setConnection((current) => current ?? opened);
      if (network) setModels((previous) => ({ ...previous, [network.ssid]: info.model }));
      if (!isDemo) {
        saveMediaList(info, fresh);
        rememberVisit(info, fresh);
        if (network) rememberCameraModel(network.ssid, info.model);
      }
      void client.status().then(setStatus, () => undefined);
    },
    [],
  );

  /** Join `network` and open the camera on it, remembering what Android reports about the join. */
  const joinDeps = useCallback((signal: AbortSignal) => {
    let joined: CameraNetworkDetails = {};
    const deps: JoinFlowDeps = {
      signal,
      // Releasing the network request is what makes a pending join give up.
      joinWifi: async (network) => (joined = await joinCameraWifi(network, signal)),
      // The hotspot's gateway is the camera; fall back to the usual addresses.
      openFootage: (network) =>
        firstAnswering(cameraAddresses(joined), (host) => openCamera(clientFor(host), host, false, network, signal)),
      onStep: setStep,
    };
    return { deps, joined: () => joined };
  }, [openCamera]);

  const connect = useCallback(
    (address: string) => run('connect', () => openCamera(clientFor(address.trim()), address.trim(), false)),
    [openCamera, run],
  );

  const demoClient = useCallback((ssid: string) => {
    let client = demoClients.current.get(ssid);
    if (!client) {
      const device = DEMO_CAMERAS.find((camera) => camera.network.ssid === ssid)?.device;
      client = new VirbClient(createSimulatedCamera({ device }).transport);
      demoClients.current.set(ssid, client);
    }
    return client;
  }, []);

  const connectDemo = useCallback(
    () =>
      run('connect', async () => {
        demoClients.current.clear();
        const [front] = DEMO_CAMERAS;
        setCameraGroup(DEMO_CAMERAS.map((camera) => camera.network));
        // A real camera's model is learned on first connect; the demo's are known up front.
        setModels((previous) => ({
          ...previous,
          ...Object.fromEntries(DEMO_CAMERAS.map(({ network, device }) => [network.ssid, device.model])),
        }));
        await openCamera(demoClient(front!.network.ssid), 'demo', true, front!.network);
      }),
    [demoClient, openCamera, run],
  );

  /**
   * The whole thing: Bluetooth → hotspot details → join hotspot → footage. Android app only.
   * `choose` shows the camera picker even when a camera is remembered.
   */
  const connectWithBluetooth = useCallback(
    (choose = false) =>
      run('bluetooth', async () => {
        const signal = startConnecting();
        const { deps, joined } = joinDeps(signal);
        try {
          const result = await runConnectFlow({ ...deps, connectBluetooth: () => connectCameraBluetooth({ choose, signal }) });
          setCameraGroup([result.network, ...result.linkedCameras]);
          // The hotspot stays up without Bluetooth (measured on a Mini 2), so let the camera go.
          await result.bluetooth.disconnect().catch(() => undefined);
        } catch (error) {
          setStep(null);
          if (isCancelled(error)) {
            setConnection(null);
            setMedia([]);
            setStatus(undefined);
            return;
          }
          throw joined().address ? explainJoinFailure(error as Error, joined()) : error;
        }
      }),
    [joinDeps, run, startConnecting],
  );

  const labels = useMemo(() => cameraLabels(cameraGroup, models), [cameraGroup, models]);

  /** Hop to another camera of the same set-up (front → rear, say) using the Wi-Fi details we already read. */
  const switchCamera = useCallback(
    (network: CameraNetwork) =>
      run('switch', async () => {
        const wasDemo = connection?.isDemo;
        setConnection(null);
        setMedia([]);
        setStatus(undefined);
        if (wasDemo) return openCamera(demoClient(network.ssid), 'demo', true, network);
        const { deps, joined } = joinDeps(startConnecting());
        try {
          await runJoinFlow(network, deps);
        } catch (error) {
          setStep(null);
          if (isCancelled(error)) {
            setConnection(null);
            setMedia([]);
            setStatus(undefined);
            return;
          }
          if (joined().address) throw explainJoinFailure(error as Error, joined());
          throw new Error(
            `Couldn't find the Wi-Fi of ${labels.get(network.ssid) ?? network.ssid}; it's probably switched off. Use "Use a different camera" to wake it over Bluetooth.`,
          );
        }
      }),
    [connection?.isDemo, demoClient, joinDeps, labels, openCamera, run, startConnecting],
  );

  /** Stop connecting (Bluetooth search, Wi-Fi join or waiting for the camera). */
  const cancelConnecting = useCallback(() => {
    connecting.current?.abort();
    connecting.current = null;
    setStep(null);
    // Already on the camera's Wi-Fi? Go back to the phone's normal connection.
    if (isNativeApp()) void CameraWifi.disconnect().catch(() => undefined);
  }, []);

  /** Take a photo or keep the current clip over Bluetooth, without joining the camera's Wi-Fi. */
  const quickAction = useCallback(
    (kind: QuickAction) =>
      run('quick', async () => {
        setNotice(null);
        const signal = startConnecting();
        const bluetooth = await connectCameraBluetooth({ signal }).catch((error: unknown) => {
          if (isCancelled(error)) return null;
          throw error;
        });
        if (!bluetooth) return;
        try {
          await (kind === 'photo' ? takePhoto(bluetooth) : saveCurrentClip(bluetooth));
        } finally {
          await bluetooth.disconnect().catch(() => undefined);
        }
        setNotice(kind === 'photo' ? 'Photo taken.' : 'Clip saved. It will show under Events.');
      }),
    [run, startConnecting],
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
        setStatus(await connection.client.status().catch(() => undefined));
      }),
    [connection, run],
  );

  /** Look through a camera's last list and the clips cached on the phone, with no camera. */
  const browseOffline = useCallback((list: SavedList) => {
    setMedia(list.items);
    setStatus(undefined);
    setStep(null);
    setConnection({
      client: offlineClient,
      info: list.camera,
      address: 'this phone',
      isDemo: false,
      offline: { savedAt: list.savedAt },
    });
  }, []);

  const disconnect = useCallback(async () => {
    setConnection(null);
    setMedia([]);
    setStatus(undefined);
    setStep(null);
    if (isNativeApp()) await CameraWifi.disconnect().catch(() => undefined);
  }, []);

  // Keep the camera's hotspot awake while we're looking at it.
  useEffect(() => {
    if (!connection || connection.isDemo || connection.offline) return;
    const keepAlive = () => void connection.client.status().then(setStatus, () => undefined);
    const timer = setInterval(keepAlive, KEEP_ALIVE_MS);
    return () => clearInterval(timer);
  }, [connection]);

  // In the app, notice when the camera's hotspot goes away anyway.
  useEffect(() => {
    if (!isNativeApp()) return;
    // Carry on offline rather than dropping everything: clips on the phone still play, and plates can still be read.
    const listener = CameraWifi.addListener('lost', () => {
      setStep(null);
      setStatus(undefined);
      setConnection((current) =>
        current && !current.isDemo && !current.offline
          ? { ...current, client: offlineClient, offline: { savedAt: new Date(), wifiOff: true } }
          : current,
      );
    });
    return () => void listener.then((handle) => handle.remove());
  }, []);

  /** From the offline view: find the camera again and join its Wi-Fi. */
  const reconnect = useCallback(() => {
    setConnection(null);
    setMedia([]);
    void connectWithBluetooth();
  }, [connectWithBluetooth]);

  return {
    connection,
    media: mediaWithThumbnails,
    status,
    /** Every camera in the set-up (just one for most people), labelled, with the one we're on marked. */
    cameras: cameraGroup.map((network) => ({
      network,
      label: labels.get(network.ssid) ?? network.ssid,
      current: network.ssid === connection?.network?.ssid,
    })),
    step,
    notice,
    setViewing,
    pending: action.pending,
    error: action.error,
    clearError: action.clearError,
    connect,
    connectDemo,
    connectWithBluetooth,
    browseOffline,
    reconnect,
    switchCamera,
    quickAction,
    cancelConnecting,
    refresh: () => thenRefresh('refresh', async () => undefined),
    saveVideo: () => thenRefresh('save', (client) => client.saveVideo()),
    snapPicture: () => thenRefresh('snap', (client) => client.snapPicture()),
    // The phone's copy of a clip keeps the camera's file open, so drop it first.
    deleteMedia: (items: CameraMediaItem[]) =>
      thenRefresh('delete', async (client) => {
        await forgetClips(items);
        await client.deleteMedia(items);
        forgetPlates(items); // plates read from a clip go with it
      }),
    disconnect,
  };
}

export type CameraState = ReturnType<typeof useCamera>;

/** Stands in for the camera while browsing offline; anything that needs the camera says so. */
const offlineClient = new VirbClient(async () => {
  throw new Error("That needs the camera. You're looking at what's on this phone; connect to the camera first.");
});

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
      if (isCancelled(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}
