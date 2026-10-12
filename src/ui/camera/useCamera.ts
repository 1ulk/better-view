/**
 * React state for the dash cam's Wi-Fi side: which camera we're talking to,
 * its media list, and the actions you can take on it.
 */
import { useCallback, useState } from 'react';
import { createSimulatedCamera } from '../../camera/simulatedCamera';
import { httpTransport, proxiedMediaUrl, VirbClient } from '../../camera/virbClient';
import type { CameraInfo, CameraMediaItem } from '../../camera/virbProtocol';
import { useAsyncAction } from '../shared';

export interface CameraConnection {
  client: VirbClient;
  info: CameraInfo;
  /** Where the camera is, e.g. "192.168.0.1" or "demo". */
  address: string;
  isDemo: boolean;
}

export interface DiscoveredCamera {
  name: string;
  address: string;
  port: number;
}

type CameraAction = 'connect' | 'discover' | 'refresh' | 'save' | 'snap' | 'delete';

export const DEFAULT_CAMERA_ADDRESS = '192.168.0.1';

export function useCamera() {
  const [connection, setConnection] = useState<CameraConnection | null>(null);
  const [media, setMedia] = useState<CameraMediaItem[]>([]);
  const [discovered, setDiscovered] = useState<DiscoveredCamera[] | null>(null);
  const action = useAsyncAction<CameraAction>();
  const { run } = action;

  const open = useCallback(
    (client: VirbClient, address: string, isDemo: boolean) =>
      run('connect', async () => {
        const info = await client.deviceInfo();
        setMedia(await client.mediaList());
        setConnection({ client, info, address, isDemo });
      }),
    [run],
  );

  const connect = useCallback(
    (address: string) => {
      const host = address.trim();
      return open(new VirbClient(httpTransport(host), (url) => proxiedMediaUrl(url, host)), host, false);
    },
    [open],
  );

  const connectDemo = useCallback(() => open(new VirbClient(createSimulatedCamera().transport), 'demo', true), [open]);

  /** Ask the local server to look for cameras over mDNS (`_garmin-virb._tcp`). */
  const discover = useCallback(
    () =>
      run('discover', async () => {
        const response = await fetch('/camera/discover');
        if (!response.ok) throw new Error('Camera search failed');
        setDiscovered(((await response.json()) as { cameras: DiscoveredCamera[] }).cameras);
      }),
    [run],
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

  return {
    connection,
    media,
    discovered,
    pending: action.pending,
    error: action.error,
    clearError: action.clearError,
    connect,
    connectDemo,
    discover,
    refresh: () => thenRefresh('refresh', async () => undefined),
    saveVideo: () => thenRefresh('save', (client) => client.saveVideo()),
    snapPicture: () => thenRefresh('snap', (client) => client.snapPicture()),
    deleteMedia: (items: CameraMediaItem[]) => thenRefresh('delete', (client) => client.deleteMedia(items)),
    disconnect: () => {
      setConnection(null);
      setMedia([]);
    },
  };
}

export type CameraState = ReturnType<typeof useCamera>;
