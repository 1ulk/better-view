import { useEffect, useRef, useState } from 'react';
import { describeUuid } from '../bluetooth/gattExplorer';
import {
  buildScanReport,
  canScan,
  companyName,
  mergeScanResult,
  SCAN_FLAG_URL,
  sortScanResults,
  startScan,
  summarizeAdvertisement,
  type ScanResult,
} from '../bluetooth/scanner';
import { sendReport } from './sendReport';
import { Card, ErrorCallout, useAsyncAction } from './shared';

/** Advertisements arrive many times a second; redraw at most this often. */
const REFRESH_MS = 500;

interface BluetoothScannerProps {
  onConnect(result: ScanResult): void;
}

/** A live list of nearby Bluetooth devices and what they advertise. */
export function BluetoothScanner({ onConnect }: BluetoothScannerProps) {
  const [results, setResults] = useState<ScanResult[]>([]);
  const [scanning, setScanning] = useState(false);
  const [garminOnly, setGarminOnly] = useState(false);
  const [sentAs, setSentAs] = useState<string | null>(null);
  const seen = useRef(new Map<string, ScanResult>());
  const stopScan = useRef<(() => void) | null>(null);
  const { pending, error, run } = useAsyncAction<'scan' | 'send'>();

  const start = () =>
    run('scan', async () => {
      seen.current.clear();
      setResults([]);
      stopScan.current = await startScan((event) => {
        const result = summarizeAdvertisement(event);
        seen.current.set(result.id, mergeScanResult(seen.current.get(result.id), result));
      });
      setScanning(true);
    });

  const stop = () => {
    stopScan.current?.();
    stopScan.current = null;
    setScanning(false);
  };

  // Copy collected results into React state on a timer rather than on every packet.
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => setResults([...seen.current.values()]), REFRESH_MS);
    return () => clearInterval(timer);
  }, [scanning]);

  // Never leave the radio scanning after this panel goes away.
  useEffect(() => () => stopScan.current?.(), []);

  const visible = sortScanResults(garminOnly ? results.filter((result) => result.isGarmin) : results);

  if (!canScan()) {
    return (
      <Card title="Scan nearby devices">
        <div className="callout warning">
          <strong>Scanning is switched off in this browser.</strong>
          <p>Chrome keeps Bluetooth scanning behind a setting. To turn it on:</p>
          <ol className="steps">
            <li>
              Open a new tab and go to <code>{SCAN_FLAG_URL}</code>
            </li>
            <li>
              Set <strong>Experimental Web Platform features</strong> to <strong>Enabled</strong>
            </li>
            <li>Tap Relaunch, then come back to this page</li>
          </ol>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title="Scan nearby devices"
      description="Shows what each device advertises. Connect from here to see services the plain device picker hides."
      actions={
        <>
          <label className="inline-toggle">
            <input type="checkbox" checked={garminOnly} onChange={(event) => setGarminOnly(event.target.checked)} />
            Garmin only
          </label>
          {scanning ? (
            <button className="secondary" onClick={stop}>
              Stop
            </button>
          ) : (
            <button onClick={start} disabled={pending !== null}>
              {results.length ? 'Scan again' : 'Start scan'}
            </button>
          )}
          <button
            className="secondary"
            disabled={results.length === 0 || pending !== null}
            onClick={() => run('send', async () => setSentAs(await sendReport('scan', buildScanReport(results))))}
          >
            {pending === 'send' ? 'Sending…' : 'Send to computer'}
          </button>
        </>
      }
    >
      {sentAs && <p className="muted small">Saved on the computer as reports/{sentAs}</p>}
      <ErrorCallout error={error} />
      {scanning && visible.length === 0 && <p className="muted">Listening… make sure the camera is powered on.</p>}
      <ul className="scan-list">
        {visible.map((result) => (
          <li key={result.id} className={result.isGarmin ? 'scan-item garmin' : 'scan-item'}>
            <div className="scan-heading">
              <div>
                <strong>{result.name ?? '(no name)'}</strong>
                {result.isGarmin && <span className="chip accent">{result.product?.description ?? 'Garmin'}</span>}
                <div className="muted small">
                  {result.rssi !== undefined ? `${result.rssi} dBm` : 'signal unknown'} · seen {result.seenCount}×
                </div>
              </div>
              <button className={result.isGarmin ? undefined : 'secondary'} onClick={() => onConnect(result)}>
                Connect
              </button>
            </div>
            <ScanDetails result={result} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

const clockFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

function ScanDetails({ result }: { result: ScanResult }) {
  const lines = [
    ...(result.garmin
      ? [`Garmin product ${result.garmin.productNumber} · device clock ${clockFormat.format(result.garmin.clock)}`]
      : []),
    ...result.serviceUuids.map((uuid) => `service ${uuid}${describeUuid(uuid) ? `  (${describeUuid(uuid)})` : ''}`),
    ...result.serviceData.map((entry) => `service data ${entry.uuid}: ${entry.hex}`),
    ...result.manufacturerData.map((entry) => `${companyName(entry.companyId)} data: ${entry.hex}`),
  ];
  if (lines.length === 0) return <p className="muted small">Advertises no services or data.</p>;
  return <pre className="mono hex">{lines.join('\n')}</pre>;
}
