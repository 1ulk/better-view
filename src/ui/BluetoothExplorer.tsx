import { useCallback, useEffect, useState } from 'react';
import {
  exploreServices,
  fromHex,
  hasWebBluetooth,
  pickBluetoothDevice,
  queueGattOperation,
  toHex,
  type PickOptions,
  toPrintable,
  type ExploredCharacteristic,
  type ExploredService,
} from '../bluetooth/gattExplorer';
import { servicesToRequest, type ScanResult } from '../bluetooth/scanner';
import { BluetoothScanner } from './BluetoothScanner';
import { sendReport } from './sendReport';
import { Card, ErrorCallout, useAsyncAction } from './shared';

/** Values seen per characteristic UUID, newest last, as "hex   text" lines. */
type ValueLog = Record<string, string[]>;

const MAX_VALUES_PER_CHARACTERISTIC = 20;

/**
 * Connect to a camera over Bluetooth and poke at its GATT services. This is
 * where the dash cam's characteristics get mapped; it becomes camera setup
 * (switching Wi-Fi on, reading the hotspot password) once that's done.
 */
export function BluetoothExplorer() {
  const [server, setServer] = useState<BluetoothRemoteGATTServer | null>(null);
  const [services, setServices] = useState<ExploredService[] | null>(null);
  const [values, setValues] = useState<ValueLog>({});
  const [sentAs, setSentAs] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  /** Bumped by "Read all"; every readable row reads when it changes. */
  const [readAllRequest, setReadAllRequest] = useState(0);
  const { pending, error, run } = useAsyncAction<'connect' | 'send'>();

  const connect = (options?: PickOptions) =>
    run('connect', async () => {
      const device = await pickBluetoothDevice(options);
      const connected = await device.gatt!.connect();
      setServices(await exploreServices(connected));
      setValues({});
      setServer(connected);
      setShowScanner(false);
    });

  /** Reconnect to a scanned device, asking for every UUID it advertised. */
  const connectToScanned = (result: ScanResult) =>
    connect({ name: result.name, extraServices: servicesToRequest(result) });

  const disconnect = () => {
    server?.disconnect();
    setServer(null);
    setServices(null);
  };

  const recordValue = useCallback((uuid: string, view: DataView) => {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const line = `${toHex(bytes)}   ${toPrintable(bytes)}`;
    setValues((log) => ({ ...log, [uuid]: [...(log[uuid] ?? []).slice(-(MAX_VALUES_PER_CHARACTERISTIC - 1)), line] }));
  }, []);

  /** Save the report on the computer running the server, so it can be read there. */
  const sendExplorerReport = () =>
    run('send', async () => setSentAs(await sendReport('bluetooth', buildReport(server?.device.name, services ?? [], values))));

  // Drop the connection when leaving this screen.
  useEffect(() => () => server?.disconnect(), [server]);

  return (
    <div className="stack">
      <Card
        title={server ? (server.device.name ?? 'Bluetooth device') : 'Bluetooth explorer'}
        description="Shows the camera's Garmin Bluetooth services. Footage itself only travels over Wi-Fi; Bluetooth is how the camera is set up."
        actions={
          server ? (
            <>
              <button onClick={() => setReadAllRequest((count) => count + 1)}>Read all</button>
              <button className="secondary" onClick={sendExplorerReport} disabled={pending === 'send'}>
                {pending === 'send' ? 'Sending…' : 'Send to computer'}
              </button>
              <button className="secondary" onClick={disconnect}>
                Disconnect
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setShowScanner(true)} disabled={showScanner || !hasWebBluetooth()}>
                Scan nearby
              </button>
              <button className="secondary" onClick={() => connect()} disabled={pending !== null || !hasWebBluetooth()}>
                {pending === 'connect' ? 'Connecting…' : 'Pick a device'}
              </button>
            </>
          )
        }
      >
        {!hasWebBluetooth() && (
          <p className="callout warning">This browser can't use Bluetooth. Use Chrome or Edge on a computer or Android phone.</p>
        )}
        {sentAs && <p className="muted small">Saved on the computer as reports/{sentAs}</p>}
        <ErrorCallout error={error && !/cancel/i.test(error.message) ? error : null} />
      </Card>

      {!server && showScanner && <BluetoothScanner onConnect={connectToScanned} />}

      {services?.length === 0 && <p className="callout">This device offers none of the Garmin services the app knows about.</p>}
      {services?.map((service) => (
        <Card key={service.uuid} title={service.name ?? 'Unknown service'} description={<span className="mono">{service.uuid}</span>}>
          <ul className="characteristics">
            {service.characteristics.map((characteristic) => (
              <CharacteristicRow
                key={characteristic.uuid}
                item={characteristic}
                values={values[characteristic.uuid] ?? []}
                onValue={recordValue}
                readAllRequest={readAllRequest}
              />
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

interface CharacteristicRowProps {
  item: ExploredCharacteristic;
  values: string[];
  onValue(uuid: string, value: DataView): void;
  readAllRequest: number;
}

function CharacteristicRow({ item, values, onValue, readAllRequest }: CharacteristicRowProps) {
  const [writeText, setWriteText] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const { error, run } = useAsyncAction<'read' | 'subscribe' | 'write'>();
  const { characteristic, properties, uuid } = item;
  const readable = properties.includes('read');
  const canWrite = properties.includes('write') || properties.includes('write-no-response');

  const read = () =>
    run('read', async () => {
      onValue(uuid, await queueGattOperation(() => characteristic.readValue()));
    });

  const subscribe = () =>
    run('subscribe', async () => {
      characteristic.addEventListener('characteristicvaluechanged', () => {
        if (characteristic.value) onValue(uuid, characteristic.value);
      });
      await queueGattOperation(() => characteristic.startNotifications());
      setSubscribed(true);
    });

  const write = () =>
    run('write', async () => {
      const buffer = fromHex(writeText).buffer as ArrayBuffer;
      await queueGattOperation(() =>
        properties.includes('write')
          ? characteristic.writeValueWithResponse(buffer)
          : characteristic.writeValueWithoutResponse(buffer),
      );
    });

  useEffect(() => {
    if (readAllRequest > 0 && readable) void read();
    // Only react to new "Read all" requests, not to `read` being recreated each render.
  }, [readAllRequest, readable]);

  return (
    <li className="characteristic">
      <div className="characteristic-heading">
        <div>
          <strong>{item.name ?? 'Unknown characteristic'}</strong>
          <div className="mono muted small">{uuid}</div>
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

/** Plain-text dump of everything on screen, for pasting into a chat or bug report. */
export function buildReport(deviceName: string | undefined, services: ExploredService[], values: ValueLog): string {
  const lines = [`Device: ${deviceName ?? '(no name)'}`, `Captured: ${new Date().toISOString()}`, ''];
  for (const service of services) {
    lines.push(`Service ${service.uuid}  ${service.name ?? 'Unknown service'}`);
    for (const characteristic of service.characteristics) {
      const name = characteristic.name ?? 'Unknown characteristic';
      lines.push(`  ${characteristic.uuid}  ${name}  [${characteristic.properties.join(', ')}]`);
      for (const value of values[characteristic.uuid] ?? []) lines.push(`      ${value}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
