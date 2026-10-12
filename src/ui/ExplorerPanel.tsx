import { useEffect, useState } from 'react';
import { fromHex, toHex } from '../protocol/bytes';
import { exploreServices, type ExploredCharacteristic, type ExploredService } from '../transport/gattExplorer';
import { Card, ErrorCallout, useAsyncAction } from './shared';

interface ExplorerPanelProps {
  server: BluetoothRemoteGATTServer;
}

export function ExplorerPanel({ server }: ExplorerPanelProps) {
  const [services, setServices] = useState<ExploredService[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    exploreServices(server)
      .then(setServices)
      .catch((problem: Error) => setError(problem.message));
  }, [server]);

  if (error) return <ErrorCallout error={error} />;
  if (!services) return <p className="muted">Reading services…</p>;

  return (
    <div className="stack">
      <p className="muted small">
        Browsers only show services the page asked for up front: Garmin's GFDI services, every product UUID from
        the APK, and the standard Battery / Device Information services.
      </p>
      {services.length === 0 && <p className="callout">This device offers none of those services.</p>}
      {services.map((service) => (
        <Card key={service.uuid} title={service.name ?? 'Unknown service'} description={<span className="mono">{service.uuid}</span>}>
          <ul className="characteristics">
            {service.characteristics.map((characteristic) => (
              <CharacteristicRow key={characteristic.uuid} item={characteristic} />
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function CharacteristicRow({ item }: { item: ExploredCharacteristic }) {
  const [values, setValues] = useState<string[]>([]);
  const [writeText, setWriteText] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const { error, run } = useAsyncAction<'read' | 'subscribe' | 'write'>();
  const { characteristic, properties } = item;

  const record = (view: DataView | undefined) => {
    if (!view) return;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    setValues((previous) => [...previous.slice(-19), toHex(bytes)]);
  };

  const read = () => run('read', async () => record(await characteristic.readValue()));
  const subscribe = () =>
    run('subscribe', async () => {
      characteristic.addEventListener('characteristicvaluechanged', () => record(characteristic.value));
      await characteristic.startNotifications();
      setSubscribed(true);
    });
  const write = () =>
    run('write', async () => {
      const buffer = fromHex(writeText).buffer as ArrayBuffer;
      if (properties.includes('write')) await characteristic.writeValueWithResponse(buffer);
      else await characteristic.writeValueWithoutResponse(buffer);
    });

  const canWrite = properties.includes('write') || properties.includes('write-no-response');

  return (
    <li className="characteristic">
      <div className="characteristic-heading">
        <div>
          <strong>{item.name ?? 'Unknown characteristic'}</strong>
          <div className="mono muted small">{item.uuid}</div>
        </div>
        <div className="chips">
          {properties.map((property) => (
            <span className="chip" key={property}>
              {property}
            </span>
          ))}
        </div>
      </div>
      <div className="button-row">
        {properties.includes('read') && (
          <button className="secondary" onClick={read}>
            Read
          </button>
        )}
        {(properties.includes('notify') || properties.includes('indicate')) && (
          <button className="secondary" onClick={subscribe} disabled={subscribed}>
            {subscribed ? 'Subscribed' : 'Subscribe'}
          </button>
        )}
        {canWrite && (
          <>
            <input
              className="mono hex-input"
              placeholder="Hex, e.g. 00 05 …"
              value={writeText}
              onChange={(event) => setWriteText(event.target.value)}
              aria-label="Bytes to write"
            />
            <button className="secondary" onClick={write} disabled={!writeText.trim()}>
              Write
            </button>
          </>
        )}
      </div>
      <ErrorCallout error={error} />
      {values.length > 0 && <pre className="mono hex">{values.join('\n')}</pre>}
    </li>
  );
}
