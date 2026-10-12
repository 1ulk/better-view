/**
 * Listen to Bluetooth advertisements from every nearby device, like the scan
 * screen of nRF Connect.
 *
 * Unlike connecting, scanning shows a device's *advertised* service UUIDs.
 * Those are what the browser needs to be told about before it will let the
 * page see a device's services, so a scan is how we discover them.
 *
 * Chrome still keeps this API (`requestLEScan`) behind a flag; see
 * `SCAN_FLAG_URL`.
 */
import { CAMERA_PRODUCTS, reverseUuidBytes, type CameraProduct } from './dashcamUuids';
import { describeUuid, toHex } from './gattExplorer';

/** Bluetooth SIG company identifier for Garmin International. */
export const GARMIN_COMPANY_ID = 0x0087;

export const SCAN_FLAG_URL = 'chrome://flags/#enable-experimental-web-platform-features';

/** Garmin timestamps count seconds from 1989-12-31T00:00:00Z. */
const GARMIN_EPOCH_UNIX_SECONDS = 631_065_600;

export interface GarminAdvertisement {
  productNumber: number;
  flags: number;
  /** The device's own clock. */
  clock: Date;
}

/**
 * Decode Garmin manufacturer data: product number (u16), a flags byte, then
 * the device clock as Garmin time (u32), all little-endian. Worked out from a
 * Dash Cam Mini 2, whose clock matched the scan time to within seconds.
 */
export function decodeGarminManufacturerData(bytes: Uint8Array): GarminAdvertisement | undefined {
  if (bytes.length < 7) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    productNumber: view.getUint16(0, true),
    flags: view.getUint8(2),
    clock: new Date((view.getUint32(3, true) + GARMIN_EPOCH_UNIX_SECONDS) * 1000),
  };
}

export interface ScanResult {
  id: string;
  name?: string;
  rssi?: number;
  txPower?: number;
  serviceUuids: string[];
  manufacturerData: Array<{ companyId: number; hex: string }>;
  serviceData: Array<{ uuid: string; hex: string }>;
  /** Garmin company id in the manufacturer data, or a known camera product UUID. */
  isGarmin: boolean;
  product?: CameraProduct;
  garmin?: GarminAdvertisement;
  seenCount: number;
  lastSeen: Date;
}

/** The parts of a BluetoothAdvertisingEvent we use; lets tests pass plain objects. */
export interface AdvertisementLike {
  device: { id: string; name?: string | null };
  name?: string;
  rssi?: number;
  txPower?: number;
  uuids: string[];
  manufacturerData: Map<number, DataView>;
  serviceData: Map<string, DataView>;
}

const bytesOf = (view: DataView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

function productFor(uuids: string[]): CameraProduct | undefined {
  const advertised = new Set(uuids.map((uuid) => uuid.toLowerCase()));
  return CAMERA_PRODUCTS.find((product) => advertised.has(product.uuid) || advertised.has(reverseUuidBytes(product.uuid)));
}

export function summarizeAdvertisement(event: AdvertisementLike, now: Date = new Date()): ScanResult {
  const serviceUuids = event.uuids.map((uuid) => uuid.toLowerCase());
  const manufacturerData = [...event.manufacturerData].map(([companyId, view]) => ({ companyId, hex: toHex(bytesOf(view)) }));
  const serviceData = [...event.serviceData].map(([uuid, view]) => ({ uuid: uuid.toLowerCase(), hex: toHex(bytesOf(view)) }));
  const product = productFor([...serviceUuids, ...serviceData.map((entry) => entry.uuid)]);
  const garminData = event.manufacturerData.get(GARMIN_COMPANY_ID);
  return {
    id: event.device.id,
    name: event.name ?? event.device.name ?? undefined,
    rssi: event.rssi,
    txPower: event.txPower,
    serviceUuids,
    manufacturerData,
    serviceData,
    isGarmin: Boolean(product) || manufacturerData.some((entry) => entry.companyId === GARMIN_COMPANY_ID),
    product,
    garmin: garminData ? decodeGarminManufacturerData(bytesOf(garminData)) : undefined,
    seenCount: 1,
    lastSeen: now,
  };
}

/**
 * Fold a new advertisement into what we already know about the device.
 * Devices split their data across several packets (e.g. the name only in the
 * scan response), so fields are kept from earlier packets when a new one lacks them.
 */
export function mergeScanResult(previous: ScanResult | undefined, next: ScanResult): ScanResult {
  if (!previous) return next;
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  const byKey = <T,>(a: T[], b: T[], key: (item: T) => string) => [
    ...new Map([...a, ...b].map((item) => [key(item), item])).values(),
  ];
  const manufacturerData = byKey(previous.manufacturerData, next.manufacturerData, (entry) => String(entry.companyId));
  return {
    ...next,
    name: next.name ?? previous.name,
    rssi: next.rssi ?? previous.rssi,
    txPower: next.txPower ?? previous.txPower,
    serviceUuids: union(previous.serviceUuids, next.serviceUuids),
    manufacturerData,
    serviceData: byKey(previous.serviceData, next.serviceData, (entry) => entry.uuid),
    isGarmin: previous.isGarmin || next.isGarmin,
    product: next.product ?? previous.product,
    garmin: next.garmin ?? previous.garmin,
    seenCount: previous.seenCount + 1,
  };
}

/** Garmin devices first, then strongest signal first. */
export function sortScanResults(results: ScanResult[]): ScanResult[] {
  return [...results].sort(
    (a, b) => Number(b.isGarmin) - Number(a.isGarmin) || (b.rssi ?? -999) - (a.rssi ?? -999),
  );
}

/** Every UUID worth asking the browser for when connecting to this device. */
export function servicesToRequest(result: ScanResult): string[] {
  return [...new Set([...result.serviceUuids, ...result.serviceData.map((entry) => entry.uuid)])];
}

export function companyName(companyId: number): string {
  return companyId === GARMIN_COMPANY_ID ? 'Garmin' : `0x${companyId.toString(16).padStart(4, '0')}`;
}

export function buildScanReport(results: ScanResult[]): string {
  const lines = [`Bluetooth scan, ${new Date().toISOString()}, ${results.length} devices`, ''];
  for (const result of sortScanResults(results)) {
    lines.push(`${result.name ?? '(no name)'}  rssi=${result.rssi ?? '?'}  seen=${result.seenCount}${result.isGarmin ? '  GARMIN' : ''}`);
    if (result.garmin) {
      lines.push(`  garmin product=${result.garmin.productNumber} flags=0x${result.garmin.flags.toString(16)} clock=${result.garmin.clock.toISOString()}`);
    }
    for (const uuid of result.serviceUuids) lines.push(`  service ${uuid}  ${describeUuid(uuid) ?? ''}`.trimEnd());
    for (const entry of result.manufacturerData) lines.push(`  manufacturer ${companyName(entry.companyId)}: ${entry.hex}`);
    for (const entry of result.serviceData) lines.push(`  service data ${entry.uuid}: ${entry.hex}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function canScan(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && typeof navigator.bluetooth.requestLEScan === 'function';
}

/** Start scanning; `onAdvertisement` is called for every packet. Returns a function that stops the scan. */
export async function startScan(onAdvertisement: (event: AdvertisementLike) => void): Promise<() => void> {
  if (!canScan()) throw new Error(`Scanning needs Chrome's experimental features flag: open ${SCAN_FLAG_URL}`);
  const bluetooth = navigator.bluetooth;
  const listener = (event: Event) => onAdvertisement(event as BluetoothAdvertisingEvent as unknown as AdvertisementLike);
  bluetooth.addEventListener('advertisementreceived', listener);
  try {
    const scan = await bluetooth.requestLEScan({ acceptAllAdvertisements: true, keepRepeatedDevices: true });
    return () => {
      scan.stop();
      bluetooth.removeEventListener('advertisementreceived', listener);
    };
  } catch (error) {
    bluetooth.removeEventListener('advertisementreceived', listener);
    throw error;
  }
}
