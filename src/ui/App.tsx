import { CameraView } from './camera/CameraView';
import { useCamera, type CameraState } from './camera/useCamera';
import { Header, type HeaderStatus } from './Header';

export function App() {
  const camera = useCamera();
  return (
    <div className="app">
      <Header
        status={cameraStatus(camera)}
        onDisconnect={camera.connection ? camera.disconnect : undefined}
        disconnectLabel={camera.connection?.offline ? 'Close' : 'Disconnect'}
      />
      <main className="main">
        <CameraView camera={camera} />
      </main>
    </div>
  );
}

function cameraStatus(camera: CameraState): HeaderStatus {
  if (camera.connection?.offline) {
    return { tone: 'idle', label: 'Offline', detail: `${camera.connection.info.model} · on this phone` };
  }
  if (camera.connection) {
    const { info, address } = camera.connection;
    return { tone: 'ok', label: 'Connected', detail: `${info.model} · ${address}` };
  }
  if (camera.pending === 'connect' || camera.pending === 'bluetooth') return { tone: 'busy', label: 'Connecting…' };
  return { tone: 'idle', label: 'Not connected' };
}
