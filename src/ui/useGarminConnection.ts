/**
 * React state for "the device we're talking to": connecting over Bluetooth or
 * to the simulator, the live packet log, and tearing it all down again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { answerLocationRequests, browserPosition, type Position } from '../features/location';
import {
  GfdiSession,
  type ConnectedDevice,
  type FrameLogEntry,
  type SessionState,
} from '../session/gfdiSession';
import type { GfdiLink } from '../session/link';
import { SimulatedDevice } from '../transport/simulator/simulatedDevice';
import { SimulatedLink } from '../transport/simulator/simulatedLink';
import { NoGfdiServiceError, requestGarminDevice, WebBluetoothLink } from '../transport/webBluetoothLink';

/** Keep the log bounded so a chatty device can't slow the page down. */
const MAX_FRAMES = 2000;

/** Garmin's head office in Olathe, Kansas: where the simulated device "is". */
const simulatedPosition = async (): Promise<Position> => ({
  latitude: 38.8553,
  longitude: -94.7997,
  accuracy: 5,
  timestamp: Date.now(),
});

export type ConnectionKind = 'bluetooth' | 'simulator';

export interface ActiveConnection {
  kind: ConnectionKind;
  session: GfdiSession;
  link: GfdiLink;
  bluetoothDevice?: BluetoothDevice;
}

export function useGarminConnection() {
  const [connection, setConnection] = useState<ActiveConnection | null>(null);
  const [state, setState] = useState<SessionState>('idle');
  const [device, setDevice] = useState<ConnectedDevice | null>(null);
  const [frames, setFrames] = useState<FrameLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shareLocation, setShareLocation] = useState(true);
  /** A device opened only for the Bluetooth explorer (by choice, or because it has no GFDI service). */
  const [explorer, setExplorer] = useState<{ server: BluetoothRemoteGATTServer; reason?: string } | null>(null);
  const connectionRef = useRef<ActiveConnection | null>(null);

  const attach = useCallback(async (kind: ConnectionKind, link: GfdiLink, bluetoothDevice?: BluetoothDevice) => {
    const session = new GfdiSession(link);
    const active: ActiveConnection = { kind, session, link, bluetoothDevice };
    connectionRef.current = active;
    setConnection(active);
    setFrames([]);
    setDevice(null);
    session.on('state', setState);
    session.on('device', setDevice);
    session.on('frame', (frame) => setFrames((previous) => [...previous.slice(-(MAX_FRAMES - 1)), frame]));
    session.on('error', (problem) => setError(problem.message));
    if (link instanceof SimulatedLink) link.connect();
    await session.start();
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (problem) {
      const message = (problem as Error).message;
      // Closing the browser's device picker isn't an error worth showing.
      if (!/cancelled|canceled|User cancelled/i.test(message)) setError(message);
    }
  }, []);

  const connectBluetooth = useCallback(
    () =>
      run(async () => {
        setState('waiting-for-device');
        const bluetoothDevice = await requestGarminDevice().catch((problem: Error) => {
          setState('idle');
          throw problem;
        });
        let link: WebBluetoothLink;
        try {
          link = await WebBluetoothLink.open(bluetoothDevice);
        } catch (problem) {
          if (problem instanceof NoGfdiServiceError && bluetoothDevice.gatt?.connected) {
            // Not a GFDI device: show what it does offer instead of a dead end.
            setState('idle');
            setExplorer({ server: bluetoothDevice.gatt, reason: problem.message });
            return;
          }
          setState('failed');
          bluetoothDevice.gatt?.disconnect();
          throw problem;
        }
        await attach('bluetooth', link, bluetoothDevice);
      }),
    [attach, run],
  );

  const connectSimulator = useCallback(
    () => run(() => attach('simulator', new SimulatedLink(new SimulatedDevice({ latencyMs: 40, requestLocationAfterMs: 4000 })))),
    [attach, run],
  );

  const openExplorer = useCallback(
    () =>
      run(async () => {
        const bluetoothDevice = await requestGarminDevice({ anyDevice: true });
        setExplorer({ server: await bluetoothDevice.gatt!.connect() });
      }),
    [run],
  );

  const closeExplorer = useCallback(() => {
    setExplorer((current) => {
      current?.server.disconnect();
      return null;
    });
  }, []);

  const disconnect = useCallback(async () => {
    const active = connectionRef.current;
    connectionRef.current = null;
    setConnection(null);
    setDevice(null);
    setState('idle');
    await active?.session.close().catch(() => undefined);
  }, []);

  // Answer the device's location requests while sharing is switched on.
  // The simulator gets a fixed position so the demo never triggers a permission prompt.
  useEffect(() => {
    if (!connection || !shareLocation) return;
    const getPosition = connection.kind === 'simulator' ? simulatedPosition : browserPosition;
    return answerLocationRequests(connection.session, getPosition);
  }, [connection, shareLocation]);

  // Don't leave a Bluetooth connection open when the page goes away.
  useEffect(() => () => void connectionRef.current?.session.close(), []);

  return {
    connection,
    state,
    device,
    frames,
    error,
    shareLocation,
    setShareLocation,
    explorer,
    openExplorer,
    closeExplorer,
    clearFrames: () => setFrames([]),
    dismissError: () => setError(null),
    connectBluetooth,
    connectSimulator,
    disconnect,
  };
}

export type GarminConnection = ReturnType<typeof useGarminConnection>;
