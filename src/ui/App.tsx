import { useState } from 'react';
import type { SessionState } from '../session/gfdiSession';
import { CameraView } from './camera/CameraView';
import { useCamera, type CameraState } from './camera/useCamera';
import { DeviceOverview } from './DeviceOverview';
import { ExplorerPanel } from './ExplorerPanel';
import { Header, type HeaderStatus } from './Header';
import { CloseIcon } from './icons';
import { PacketLog } from './PacketLog';
import { Card, Tabs } from './shared';
import { useGarminConnection, type GarminConnection } from './useGarminConnection';
import { Welcome } from './Welcome';
import { WifiPanel } from './WifiPanel';

const SESSION_STATUS: Record<SessionState, Pick<HeaderStatus, 'tone' | 'label'>> = {
  idle: { tone: 'idle', label: 'Not connected' },
  'waiting-for-device': { tone: 'busy', label: 'Connecting…' },
  handshaking: { tone: 'busy', label: 'Handshaking…' },
  ready: { tone: 'ok', label: 'Connected' },
  closed: { tone: 'idle', label: 'Disconnected' },
  failed: { tone: 'error', label: 'Connection failed' },
};

export function App() {
  const garmin = useGarminConnection();
  const camera = useCamera();
  const [showCamera, setShowCamera] = useState(false);
  const busy = garmin.state === 'waiting-for-device' || garmin.state === 'handshaking';

  const view = garmin.connection ? 'device' : garmin.explorer ? 'explorer' : showCamera ? 'camera' : 'home';
  const status = headerStatus(view, garmin, camera);
  const onDisconnect =
    view === 'device' ? garmin.disconnect
    : view === 'explorer' ? garmin.closeExplorer
    : view === 'camera' && camera.connection ? camera.disconnect
    : undefined;

  return (
    <div className="app">
      <Header status={status} onDisconnect={onDisconnect} onHome={view === 'camera' && !camera.connection ? () => setShowCamera(false) : undefined} />
      <main className="main">
        {garmin.error && (
          <div className="callout error dismissible" role="alert">
            <span>{garmin.error}</span>
            <button className="icon-button" aria-label="Dismiss" onClick={garmin.dismissError}>
              <CloseIcon />
            </button>
          </div>
        )}

        {view === 'device' && <Dashboard garmin={garmin} />}
        {view === 'explorer' && (
          <>
            {garmin.explorer!.reason && <p className="callout">{garmin.explorer!.reason}</p>}
            <ExplorerPanel server={garmin.explorer!.server} />
          </>
        )}
        {view === 'camera' && <CameraView camera={camera} />}
        {view === 'home' && (
          <Welcome
            busy={busy}
            onConnectBluetooth={garmin.connectBluetooth}
            onBrowseCamera={() => setShowCamera(true)}
            onConnectSimulator={garmin.connectSimulator}
            onExplore={garmin.openExplorer}
          />
        )}
      </main>
    </div>
  );
}

function headerStatus(view: string, garmin: GarminConnection, camera: CameraState): HeaderStatus {
  switch (view) {
    case 'device':
      return { ...SESSION_STATUS[garmin.state], detail: garmin.connection?.link.description };
    case 'explorer':
      return { tone: 'ok', label: 'Exploring Bluetooth' };
    case 'camera':
      return camera.connection
        ? { tone: 'ok', label: 'Camera connected', detail: `${camera.connection.info.model} · ${camera.connection.address}` }
        : { tone: camera.pending === 'connect' ? 'busy' : 'idle', label: 'Camera not connected' };
    default:
      return SESSION_STATUS[garmin.state];
  }
}

type DeviceTab = 'overview' | 'wifi' | 'packets' | 'explorer';

function Dashboard({ garmin }: { garmin: GarminConnection }) {
  const [tab, setTab] = useState<DeviceTab>('overview');
  const { connection, device } = garmin;
  if (!connection) return null;

  const gattServer = connection.bluetoothDevice?.gatt;
  const tabs: Array<[DeviceTab, string, number?]> = [
    ['overview', 'Device'],
    ['wifi', 'Wi-Fi'],
    ['packets', 'Packets', garmin.frames.length],
  ];
  if (gattServer) tabs.push(['explorer', 'Bluetooth']);
  const needsDevice = tab === 'overview' || tab === 'wifi';

  return (
    <>
      <Tabs<DeviceTab> tabs={tabs} selected={tab} onSelect={setTab} />
      {needsDevice && !device && <Handshaking failed={garmin.state === 'failed'} />}
      {device && tab === 'overview' && (
        <DeviceOverview
          device={device}
          session={connection.session}
          shareLocation={garmin.shareLocation}
          onShareLocationChange={garmin.setShareLocation}
        />
      )}
      {device && tab === 'wifi' && <WifiPanel session={connection.session} />}
      {tab === 'packets' && <PacketLog frames={garmin.frames} onClear={garmin.clearFrames} />}
      {tab === 'explorer' && gattServer && <ExplorerPanel server={gattServer} />}
    </>
  );
}

function Handshaking({ failed }: { failed: boolean }) {
  return (
    <Card className="handshaking">
      {failed ? (
        <p>
          The handshake didn't finish. The packet log shows how far it got, and the Bluetooth tab shows what the
          device offers.
        </p>
      ) : (
        <>
          <div className="spinner" aria-hidden="true" />
          <p>Waiting for the device to introduce itself…</p>
        </>
      )}
    </Card>
  );
}
