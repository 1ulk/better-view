import { useMemo, useState, type FormEvent } from 'react';
import {
  describeConnectionStatus,
  signalBars,
  WifiPayloadUnreadableError,
  WifiSetupClient,
  type SavedNetwork,
  type ScannedNetwork,
  type SecurityType,
} from '../features/wifiSetup';
import type { GfdiSession } from '../session/gfdiSession';
import { LockIcon, WifiIcon } from './icons';
import { Card, ErrorCallout, useAsyncAction } from './shared';

interface WifiPanelProps {
  session: GfdiSession;
}

type WifiAction = 'scan' | 'saved' | 'save' | 'verify';

export function WifiPanel({ session }: WifiPanelProps) {
  const wifi = useMemo(() => new WifiSetupClient(session), [session]);
  const { pending, busy, error, run } = useAsyncAction<WifiAction>();
  const [scanned, setScanned] = useState<ScannedNetwork[] | null>(null);
  const [saved, setSaved] = useState<SavedNetwork[] | null>(null);
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [security, setSecurity] = useState<SecurityType>('WPA2');

  const scan = () => run('scan', async () => setScanned(await wifi.scan()));
  const loadSaved = () => run('saved', async () => setSaved(await wifi.savedNetworks()));
  const verify = () => run('verify', async () => setSaved(await wifi.verifyConnection()));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run('save', async () => {
      setSaved(await wifi.saveNetwork(ssid.trim(), password, security));
      setPassword('');
    });
  };

  const pick = (network: ScannedNetwork) => {
    setSsid(network.ssid);
    setSecurity(network.security);
  };

  return (
    <div className="stack">
      <Card
        title="Networks the device can see"
        description="Have your device join home Wi-Fi or your phone's hotspot for uploads and updates."
        actions={
          <button onClick={scan} disabled={busy}>
            {pending === 'scan' ? 'Scanning…' : 'Scan'}
          </button>
        }
      >
        {scanned && scanned.length === 0 && <p className="muted">No networks found.</p>}
        {scanned && scanned.length > 0 && (
          <ul className="network-list">
            {scanned.map((network) => (
              <li key={network.ssid}>
                <button className="network" onClick={() => pick(network)} title="Use this network">
                  <span className={`bars bars-${signalBars(network.signalStrength)}`} aria-label={`${network.signalStrength} dBm`}>
                    <WifiIcon size={18} />
                  </span>
                  <span className="network-name">{network.ssid}</span>
                  {network.security !== 'OPEN' && <LockIcon />}
                  <span className="muted small">{network.security}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Add a network">
        <form className="form" onSubmit={save}>
          <label>
            Network name
            <input value={ssid} onChange={(event) => setSsid(event.target.value)} required autoComplete="off" />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={security === 'OPEN'}
              autoComplete="off"
            />
          </label>
          <label>
            Security
            <select value={security} onChange={(event) => setSecurity(event.target.value as SecurityType)}>
              <option value="WPA2">WPA2</option>
              <option value="WPA">WPA</option>
              <option value="WEP">WEP</option>
              <option value="OPEN">Open</option>
            </select>
          </label>
          <button type="submit" disabled={busy || !ssid.trim()}>
            {pending === 'save' ? 'Saving…' : 'Save to device'}
          </button>
        </form>
      </Card>

      <Card
        title="Saved on the device"
        actions={
          <>
            <button className="secondary" onClick={loadSaved} disabled={busy}>
              {pending === 'saved' ? 'Loading…' : 'Refresh'}
            </button>
            <button className="secondary" onClick={verify} disabled={busy || !saved?.length}>
              {pending === 'verify' ? 'Testing…' : 'Test connection'}
            </button>
          </>
        }
      >
        {saved === null && <p className="muted">Press Refresh to read the device's saved networks.</p>}
        {saved?.length === 0 && <p className="muted">No saved networks.</p>}
        {saved && saved.length > 0 && (
          <ul className="saved-list">
            {saved.map((network) => (
              <li key={network.ssid}>
                <span className="network-name">{network.ssid}</span>
                <span className={`status-tag status-tag-${network.status ?? 'Unknown'}`}>
                  {describeConnectionStatus(network.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {error && <WifiError error={error} />}
    </div>
  );
}

function WifiError({ error }: { error: Error }) {
  if (error instanceof WifiPayloadUnreadableError) {
    return (
      <div className="callout warning">
        <strong>The device answered, but its Wi-Fi data is encrypted.</strong>
        <p>{error.message}</p>
        <p>
          Wi-Fi setup is fully tested against the simulator. To make it work with a real device we need the
          cipher from <code>libgecko.so</code>. The README explains how to get it.
        </p>
      </div>
    );
  }
  return <ErrorCallout error={error} />;
}
