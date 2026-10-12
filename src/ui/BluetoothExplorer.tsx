import { useEffect, useState } from 'react';
import {
  exploreServices,
  fromHex,
  hasWebBluetooth,
  pickBluetoothDevice,
  toHex,
  toPrintable,
  type ExploredCharacteristic,
  type ExploredService,
} from '../bluetooth/gattExplorer';
import { Card, ErrorCallout, useAsyncAction } from './shared';

/**
 * Connect to a camera over Bluetooth and poke at its GATT services. This is
 * where the dash cam's characteristics get mapped; it becomes camera setup
 * (switching Wi-Fi on, reading the hotspot password) once that's done.
 */
export function BluetoothExplorer() {
  const [server, setServer] = useState<BluetoothRemoteGATTServer | null>(null);
  const [services, setServices] = useState<ExploredService[] | null>(null);
  /** Bumped by "Read all"; every readable row reads when it changes. */
  const [readAllRequest, setReadAllRequest] = useState(0);
  const { pending, error, run } = useAsyncAction<'connect'>();

  const connect = () =>
    run('connect', async () => {
      const device = await pickBluetoothDevice();
      const connected = await device.gatt!.connect();
      setServices(await exploreServices(connected));
      setServer(connected);
    });

  const disconnect = () => {
    server?.disconnect();
    setServer(null);
    setServices(null);
  };

  // Drop the connection when leaving this screen.
  useEffect(() => () => server?.disconnect(), [server]);

  return (
    <div className="stack">
      <Card
        title={server ? (server.device.name ?? 'Bluetooth device') : 'Bluetooth explorer'}
        description="Lists the camera's Garmin services and lets you read, subscribe to and write each characteristic."
        actions={
          server ? (
            <>
              <button onClick={() => setReadAllRequest((count) => count + 1)}>Read all</button>
              <button className="secondary" onClick={disconnect}>
                Disconnect
              </button>
            </>
          ) : (
            <button onClick={connect} disabled={pending !== null || !hasWebBluetooth()}>
              {pending === 'connect' ? 'Connecting…' : 'Pick a device'}
            </button>
          )
        }
      >
        {!hasWebBluetooth() && (
          <p className="callout warning">This browser can't use Bluetooth. Use Chrome or Edge on a computer or Android phone.</p>
        )}
        <ErrorCallout error={error && !/cancel/i.test(error.message) ? error : null} />
      </Card>

      {services?.length === 0 && <p className="callout">This device offers none of the Garmin services the app knows about.</p>}
      {services?.map((service) => (
        <Card key={service.uuid} title={service.name ?? 'Unknown service'} description={<span className="mono">{service.uuid}</span>}>
          <ul className="characteristics">
            {service.characteristics.map((characteristic) => (
              <CharacteristicRow key={characteristic.uuid} item={characteristic} readAllRequest={readAllRequest} />
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function CharacteristicRow({ item, readAllRequest }: { item: ExploredCharacteristic; readAllRequest: number }) {
  const [values, setValues] = useState<string[]>([]);
  const [writeText, setWriteText] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const { error, run } = useAsyncAction<'read' | 'subscribe' | 'write'>();
  const { characteristic, properties } = item;

  const record = (view: DataView | undefined) => {
    if (!view) return;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    setValues((previous) => [...previous.slice(-19), `${toHex(bytes)}   ${toPrintable(bytes)}`]);
  };

  const read = () => run('read', async () => record(await characteristic.readValue()));
  const readable = properties.includes('read');

  useEffect(() => {
    if (readAllRequest > 0 && readable) void read();
    // Only react to new "Read all" requests, not to `read` being recreated each render.
  }, [readAllRequest, readable]);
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
        {readable && (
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
