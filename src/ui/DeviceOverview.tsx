import { useState } from 'react';
import { formatSoftwareVersion } from '../protocol/gfdi/deviceInformation';
import { responseStatusName } from '../protocol/gfdi/messageTypes';
import { SystemEvent, type SystemEventCode } from '../protocol/gfdi/systemEvent';
import type { ConnectedDevice, GfdiSession } from '../session/gfdiSession';
import { Card, ErrorCallout, useAsyncAction } from './shared';

interface DeviceOverviewProps {
  device: ConnectedDevice;
  session: GfdiSession;
  shareLocation: boolean;
  onShareLocationChange(value: boolean): void;
}

/** Events that make sense to send by hand. The rest are sent automatically or are destructive. */
const MANUAL_EVENTS: Array<[string, SystemEventCode]> = [
  ['Sync complete', SystemEvent.SyncComplete],
  ['Pairing complete', SystemEvent.PairComplete],
  ['App in foreground', SystemEvent.HostDidEnterForeground],
  ['App in background', SystemEvent.HostDidEnterBackground],
  ['Time updated', SystemEvent.TimeUpdated],
];

export function DeviceOverview({ device, session, shareLocation, onShareLocationChange }: DeviceOverviewProps) {
  const { info, capabilities } = device;
  const [result, setResult] = useState<string | null>(null);
  const { pending, error, run } = useAsyncAction();

  const facts: Array<[string, string]> = [
    ['Model', info.modelName || '—'],
    ['Bluetooth name', info.bluetoothName],
    ['Product number', String(info.productNumber)],
    ['Firmware', formatSoftwareVersion(info.softwareVersion)],
    ['Unit ID', String(info.unitId)],
    ['GFDI protocol', String(info.protocolVersion)],
    ['Max packet', `${info.maxPacketSize} bytes`],
  ];
  if (info.dualPairing) facts.push(['BLE / Classic MAC', `${info.dualPairing.bleMac} / ${info.dualPairing.classicMac}`]);

  const report = (label: string, action: () => Promise<string>) =>
    run(label, async () => {
      setResult(null);
      setResult(`${label}: ${await action()}`);
    });

  const sendEvent = (label: string, event: SystemEventCode) =>
    report(label, async () => responseStatusName((await session.sendSystemEvent(event)).status));

  const askCapabilities = () =>
    report('Feature capabilities', async () => {
      const reply = await session.sendProtobuf({ core_service: { feature_capabilities_request: { client_version: 1 } } });
      return JSON.stringify(reply.core_service?.feature_capabilities_response ?? reply);
    });

  return (
    <div className="stack">
      <section className="card device-card">
        <div className="device-heading">
          <h2>{info.deviceName || info.bluetoothName}</h2>
          <span className="muted">Firmware {formatSoftwareVersion(info.softwareVersion)}</span>
        </div>
        <dl className="facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Card title="Phone features">
        <label className="toggle">
          <input type="checkbox" checked={shareLocation} onChange={(event) => onShareLocationChange(event.target.checked)} />
          <span>
            Share this browser's location when the device asks
            <small className="muted">Answers core_service.get_location_request using the browser's GPS.</small>
          </span>
        </label>
      </Card>

      <Card title="Send to device">
        <div className="button-row">
          <button onClick={askCapabilities} disabled={pending !== null}>
            Ask for capabilities
          </button>
          {MANUAL_EVENTS.map(([label, event]) => (
            <button key={label} className="secondary" onClick={() => sendEvent(label, event)} disabled={pending !== null}>
              {label}
            </button>
          ))}
        </div>
        {pending && <p className="muted small">{pending}…</p>}
        {result && <p className="result mono">{result}</p>}
        <ErrorCallout error={error} />
      </Card>

      <Card title="Capability bits" description="From the device's Configuration message (5050). Bit meanings are internal to Garmin.">
        <div className="chips">
          {[...capabilities]
            .sort((a, b) => a - b)
            .map((bit) => (
              <span className="chip" key={bit}>
                {bit}
              </span>
            ))}
        </div>
      </Card>
    </div>
  );
}
