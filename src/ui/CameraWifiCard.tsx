import { useEffect, useState } from 'react';
import { readCameraWifi, setCameraWifi, type CameraNetwork, type CameraWifiState } from '../bluetooth/cameraWifi';
import { Card, ErrorCallout, useAsyncAction } from './shared';

/** The camera's own Wi-Fi hotspot: its name and password, and a switch to turn it on. */
export function CameraWifiCard({ server }: { server: BluetoothRemoteGATTServer }) {
  const [state, setState] = useState<CameraWifiState | null>(null);
  const { pending, error, run } = useAsyncAction<'read' | 'toggle'>();

  useEffect(() => {
    void run('read', async () => setState(await readCameraWifi(server)));
  }, [server, run]);

  const toggle = (on: boolean) =>
    run('toggle', async () => {
      await setCameraWifi(server, on);
      setState(await readCameraWifi(server));
    });

  return (
    <Card
      className="camera-wifi"
      title="Camera Wi-Fi"
      description="Join this network to browse footage. The camera switches its hotspot off again after a while."
      actions={
        state?.wifiOn !== undefined && (
          <button onClick={() => toggle(!state.wifiOn)} disabled={pending !== null}>
            {pending === 'toggle' ? 'Switching…' : state.wifiOn ? 'Turn Wi-Fi off' : 'Turn Wi-Fi on'}
          </button>
        )
      }
    >
      {pending === 'read' && !state && <p className="muted">Reading the camera's network details…</p>}
      {state?.wifiOn !== undefined && (
        <p className={state.wifiOn ? 'wifi-status on' : 'wifi-status'}>
          <span className="status-dot" /> Hotspot is {state.wifiOn ? 'on' : 'off'}
        </p>
      )}
      {state?.network && <NetworkDetails network={state.network} />}
      {state && !state.network && <p className="muted">The camera didn't report a Wi-Fi network.</p>}
      {state && state.linkedCameras.length > 0 && (
        <>
          <h3 className="subheading">Linked cameras</h3>
          {state.linkedCameras.map((camera) => (
            <NetworkDetails key={camera.mac} network={camera} />
          ))}
        </>
      )}
      <ErrorCallout error={error} />
    </Card>
  );
}

function NetworkDetails({ network }: { network: CameraNetwork }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <dl className="network-details">
      <div>
        <dt>Network</dt>
        <dd>
          <span className="mono">{network.ssid}</span>
          <CopyButton text={network.ssid} label="network name" />
        </dd>
      </div>
      <div>
        <dt>Password</dt>
        <dd>
          <span className="mono">{revealed ? network.password : '•'.repeat(network.password.length)}</span>
          <button className="ghost small-button" onClick={() => setRevealed(!revealed)}>
            {revealed ? 'Hide' : 'Show'}
          </button>
          <CopyButton text={network.password} label="password" />
        </dd>
      </div>
    </dl>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button className="ghost small-button" onClick={copy} aria-label={`Copy ${label}`}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}
