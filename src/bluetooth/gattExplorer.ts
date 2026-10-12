/**
 * Pick a dash cam over Web Bluetooth and list its services and
 * characteristics with friendly names.
 *
 * Browsers only reveal services named in `optionalServices` when the device
 * is picked, so we ask for the dash cam service, every camera product UUID
 * and the other Garmin services found in the app, plus a few standard ones.
 */
import {
  CAMERA_PRODUCTS,
  cameraProductUuids,
  DASHCAM_SERVICE,
  dashcamCharacteristicId,
  GARMIN_ADVERTISED_SERVICE,
  GARMIN_MULTILINK_SERVICE,
  reverseUuidBytes,
  UNIDENTIFIED_GARMIN_SERVICES,
} from './dashcamUuids';
import { DASHCAM_NAMES, DASHCAM_SERVICE_UUIDS } from './dashcamGatt';

export interface ExploredCharacteristic {
  uuid: string;
  name?: string;
  properties: string[];
  characteristic: BluetoothRemoteGATTCharacteristic;
}

export interface ExploredService {
  uuid: string;
  name?: string;
  characteristics: ExploredCharacteristic[];
}

export const GENERIC_ACCESS_SERVICE = '00001800-0000-1000-8000-00805f9b34fb';

const STANDARD_NAMES: Record<string, string> = {
  [GENERIC_ACCESS_SERVICE]: 'Generic Access',
  '00002a01-0000-1000-8000-00805f9b34fb': 'Appearance',
  '0000180a-0000-1000-8000-00805f9b34fb': 'Device Information',
  '0000180f-0000-1000-8000-00805f9b34fb': 'Battery',
  '00002a00-0000-1000-8000-00805f9b34fb': 'Device Name',
  '00002a19-0000-1000-8000-00805f9b34fb': 'Battery Level',
  '00002a24-0000-1000-8000-00805f9b34fb': 'Model Number',
  '00002a25-0000-1000-8000-00805f9b34fb': 'Serial Number',
  '00002a26-0000-1000-8000-00805f9b34fb': 'Firmware Revision',
  '00002a29-0000-1000-8000-00805f9b34fb': 'Manufacturer Name',
};

/** Standard services worth seeing: Generic Access, Device Information, Battery. */
const STANDARD_SERVICES = [0x1800, 0x180a, 0x180f];

function buildNameTable(): Map<string, string> {
  const names = new Map(Object.entries(STANDARD_NAMES));
  names.set(DASHCAM_SERVICE, 'Garmin automotive multi-link service');
  for (const uuid of UNIDENTIFIED_GARMIN_SERVICES) names.set(uuid, 'Garmin service (purpose unknown)');
  names.set(GARMIN_MULTILINK_SERVICE, 'Garmin multi-link service');
  names.set(GARMIN_ADVERTISED_SERVICE, 'Garmin (0xFE1F)');
  for (const product of CAMERA_PRODUCTS) {
    const label = `${product.description} (${product.codename})`;
    names.set(product.uuid, label);
    names.set(reverseUuidBytes(product.uuid), `${label}, reversed`);
  }
  return names;
}

const NAMES = buildNameTable();

export function describeUuid(uuid: string): string | undefined {
  const lower = uuid.toLowerCase();
  const known = DASHCAM_NAMES.get(lower) ?? NAMES.get(lower);
  if (known) return known;
  const dashcamId = dashcamCharacteristicId(lower);
  return dashcamId ? `Dash cam characteristic 0x${dashcamId}` : undefined;
}

export function characteristicProperties(properties: BluetoothCharacteristicProperties): string[] {
  const flags: Array<[keyof BluetoothCharacteristicProperties, string]> = [
    ['read', 'read'],
    ['write', 'write'],
    ['writeWithoutResponse', 'write-no-response'],
    ['notify', 'notify'],
    ['indicate', 'indicate'],
  ];
  return flags.filter(([key]) => properties[key]).map(([, label]) => label);
}

export const hasWebBluetooth = (): boolean => typeof navigator !== 'undefined' && 'bluetooth' in navigator;

export interface PickOptions {
  /** Only offer devices with exactly this name (e.g. one picked from a scan). */
  name?: string;
  /** More service UUIDs to ask for, e.g. the ones a scan saw the device advertise. */
  extraServices?: string[];
}

/** Show the browser's device picker. Garmin services, and any extras, are requested up front. */
export async function pickBluetoothDevice({ name, extraServices = [] }: PickOptions = {}): Promise<BluetoothDevice> {
  if (!hasWebBluetooth()) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on a computer or Android.');
  const optionalServices = [
    ...new Set([
      ...extraServices,
      ...DASHCAM_SERVICE_UUIDS,
      GARMIN_ADVERTISED_SERVICE,
      DASHCAM_SERVICE,
      ...cameraProductUuids(),
      ...UNIDENTIFIED_GARMIN_SERVICES,
    ]),
    ...STANDARD_SERVICES,
  ];
  return navigator.bluetooth.requestDevice(
    name ? { filters: [{ name }], optionalServices } : { acceptAllDevices: true, optionalServices },
  );
}

export async function exploreServices(server: BluetoothRemoteGATTServer): Promise<ExploredService[]> {
  const services = await server.getPrimaryServices();
  return Promise.all(
    services.map(async (service) => {
      const characteristics = await service.getCharacteristics().catch(() => []);
      return {
        uuid: service.uuid,
        name: describeUuid(service.uuid),
        characteristics: characteristics.map((characteristic) => ({
          uuid: characteristic.uuid,
          name: describeUuid(characteristic.uuid),
          properties: characteristicProperties(characteristic.properties),
          characteristic,
        })),
      };
    }),
  );
}

let gattQueue: Promise<unknown> = Promise.resolve();

/**
 * Run GATT operations one at a time. Web Bluetooth rejects a read, write or
 * subscribe while another is still in flight ("GATT operation already in
 * progress"), so everything that touches a characteristic goes through here.
 */
export function queueGattOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = gattQueue.then(operation);
  gattQueue = result.catch(() => undefined);
  return result;
}

export function toHex(data: Uint8Array): string {
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

/** Printable ASCII with dots for everything else, like a hex dump's right-hand column. */
export function toPrintable(data: Uint8Array): string {
  return Array.from(data, (byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '·')).join('');
}

/** Parse "0A 1b ff", "0a1bff" or "0x0A,0x1B" into bytes. */
export function fromHex(text: string): Uint8Array {
  const digits = text.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  if (digits.length % 2 !== 0) throw new Error('Hex needs an even number of digits');
  return Uint8Array.from(digits.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/** Values seen per characteristic UUID, newest last, as "hex   text" lines. */
export type ValueLog = Record<string, string[]>;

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
