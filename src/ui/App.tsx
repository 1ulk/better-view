import { useState } from 'react';
import { BluetoothExplorer } from './BluetoothExplorer';
import { CameraView } from './camera/CameraView';
import { useCamera, type CameraState } from './camera/useCamera';
import { Header, type HeaderStatus } from './Header';
import { Tabs } from './shared';

type Area = 'footage' | 'bluetooth';

export function App() {
  const camera = useCamera();
  const [area, setArea] = useState<Area>('footage');

  return (
    <div className="app">
      <Header status={cameraStatus(camera)} onDisconnect={camera.connection ? camera.disconnect : undefined} />
      <main className="main">
        <Tabs<Area>
          tabs={[
            ['footage', 'Footage'],
            ['bluetooth', 'Bluetooth'],
          ]}
          selected={area}
          onSelect={setArea}
        />
        {area === 'footage' && <CameraView camera={camera} />}
        {area === 'bluetooth' && <BluetoothExplorer />}
      </main>
    </div>
  );
}

function cameraStatus(camera: CameraState): HeaderStatus {
  if (camera.connection) {
    const { info, address } = camera.connection;
    return { tone: 'ok', label: 'Connected', detail: `${info.model} · ${address}` };
  }
  if (camera.pending === 'connect') return { tone: 'busy', label: 'Connecting…' };
  return { tone: 'idle', label: 'Not connected' };
}
