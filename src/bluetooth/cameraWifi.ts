/**
 * Read the camera's Wi-Fi hotspot details over Bluetooth, and switch the
 * hotspot on. This is the step the official app hides behind its "connect
 * to camera Wi-Fi" flow.
 *
 * Network info (characteristic ABD23151), as parsed by the app's converter
 * (libgecko.so, called from CreateReadNetworkInfoRequest):
 *
 *     bytes 0–5    MAC address of the camera's Wi-Fi
 *     bytes 6–15   password, 10 characters, plain text
 *     bytes 16…    network name (SSID), up to a zero byte
 *
 * Network member info (ABD23152) lists the other cameras linked to this one
 * in the same layout, after a two-byte header.
 *
 * Wi-Fi on (ABD23121) is one byte: 0 = off, 1 = on.
 */
import { garminUuid } from './dashcamGatt';

export const NETWORK_SERVICE = garminUuid(0x3150);
export const NETWORK_INFO_CHARACTERISTIC = garminUuid(0x3151);
export const NETWORK_MEMBER_INFO_CHARACTERISTIC = garminUuid(0x3152);
export const WIRELESS_SERVICE = garminUuid(0x3120);
export const WIFI_ON_CHARACTERISTIC = garminUuid(0x3121);

const MAC_LENGTH = 6;
const PASSWORD_LENGTH = 10;
const MEMBER_INFO_HEADER_LENGTH = 2;

export interface CameraNetwork {
  ssid: string;
  password: string;
  /** e.g. "02:00:00:00:00:01" (a synthetic, locally administered address) */
  mac: string;
}

/** Parse one network entry starting at `offset`; undefined if there isn't a complete one. */
export function parseNetworkInfo(bytes: Uint8Array, offset = 0): CameraNetwork | undefined {
  return readNetworkEntry(bytes, offset)?.network;
}

/** One entry, and where the next one starts (just past its terminating zero). */
function readNetworkEntry(bytes: Uint8Array, offset: number): { network: CameraNetwork; end: number } | undefined {
  const textStart = offset + MAC_LENGTH;
  const zero = bytes.indexOf(0, textStart);
  const textEnd = zero === -1 ? bytes.length : zero;
  if (textEnd - textStart <= PASSWORD_LENGTH) return undefined;

  const text = new TextDecoder().decode(bytes.subarray(textStart, textEnd));
  const mac = Array.from(bytes.subarray(offset, textStart), (byte) => byte.toString(16).padStart(2, '0').toUpperCase());
  return {
    network: { mac: mac.join(':'), password: text.slice(0, PASSWORD_LENGTH), ssid: text.slice(PASSWORD_LENGTH) },
    end: textEnd + 1,
  };
}

/**
 * The other cameras in this camera's multi-camera set-up (front, rear,
 * interior…). Layout, from the app's decoder: total length, number of
 * cameras, then that many network entries back to back. Like the app, a
 * count that doesn't match what's there means nothing is trusted.
 */
export function parseNetworkMemberInfo(bytes: Uint8Array): CameraNetwork[] {
  if (bytes.length < MEMBER_INFO_HEADER_LENGTH || bytes.length < bytes[0]!) return [];
  const count = bytes[1]!;
  const members: CameraNetwork[] = [];
  let offset = MEMBER_INFO_HEADER_LENGTH;
  while (members.length < count) {
    const entry = readNetworkEntry(bytes, offset);
    if (!entry) break;
    members.push(entry.network);
    offset = entry.end;
  }
  return members.length === count ? members : [];
}

export interface CameraWifiState {
  network?: CameraNetwork;
  linkedCameras: CameraNetwork[];
  wifiOn?: boolean;
}

/**
 * The two GATT operations the Wi-Fi steps need. Implemented over the native
 * Bluetooth plugin in the app and over Web Bluetooth in the browser.
 */
export interface GattAccess {
  read(service: string, characteristic: string): Promise<DataView>;
  write(service: string, characteristic: string, value: Uint8Array): Promise<void>;
}

const bytesOf = (view: DataView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

/** Read everything Wi-Fi related from a connected, paired camera. */
export async function readCameraWifi(gatt: GattAccess): Promise<CameraWifiState> {
  const state: CameraWifiState = {
    network: parseNetworkInfo(bytesOf(await gatt.read(NETWORK_SERVICE, NETWORK_INFO_CHARACTERISTIC))),
    linkedCameras: [],
  };
  // Older cameras may lack these; the network info above is what matters.
  const members = await gatt.read(NETWORK_SERVICE, NETWORK_MEMBER_INFO_CHARACTERISTIC).catch(() => undefined);
  if (members) state.linkedCameras = parseNetworkMemberInfo(bytesOf(members));
  const wifiOn = await gatt.read(WIRELESS_SERVICE, WIFI_ON_CHARACTERISTIC).catch(() => undefined);
  if (wifiOn) state.wifiOn = bytesOf(wifiOn)[0] === 1;
  return state;
}

/** Switch the camera's Wi-Fi hotspot on or off. */
export function setCameraWifi(gatt: GattAccess, on: boolean): Promise<void> {
  return gatt.write(WIRELESS_SERVICE, WIFI_ON_CHARACTERISTIC, Uint8Array.of(on ? 1 : 0));
}
