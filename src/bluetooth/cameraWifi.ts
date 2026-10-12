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
import { queueGattOperation } from './gattExplorer';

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
  /** e.g. "02:00:00:00:00:01" */
  mac: string;
}

/** Parse one network entry starting at `offset`; undefined if there isn't a complete one. */
export function parseNetworkInfo(bytes: Uint8Array, offset = 0): CameraNetwork | undefined {
  const textStart = offset + MAC_LENGTH;
  const end = bytes.indexOf(0, textStart);
  const textEnd = end === -1 ? bytes.length : end;
  if (textEnd - textStart <= PASSWORD_LENGTH) return undefined;

  const text = new TextDecoder().decode(bytes.subarray(textStart, textEnd));
  const mac = Array.from(bytes.subarray(offset, textStart), (byte) => byte.toString(16).padStart(2, '0').toUpperCase());
  return { mac: mac.join(':'), password: text.slice(0, PASSWORD_LENGTH), ssid: text.slice(PASSWORD_LENGTH) };
}

/** The other cameras linked with this one (e.g. a rear camera). */
export function parseNetworkMemberInfo(bytes: Uint8Array): CameraNetwork[] {
  const member = parseNetworkInfo(bytes, MEMBER_INFO_HEADER_LENGTH);
  return member ? [member] : [];
}

export interface CameraWifiState {
  network?: CameraNetwork;
  linkedCameras: CameraNetwork[];
  wifiOn?: boolean;
}

const bytesOf = (view: DataView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

/** Read everything Wi-Fi related from a connected, paired camera. */
export async function readCameraWifi(server: BluetoothRemoteGATTServer): Promise<CameraWifiState> {
  const network = await server.getPrimaryService(NETWORK_SERVICE);
  const info = await network.getCharacteristic(NETWORK_INFO_CHARACTERISTIC);
  const state: CameraWifiState = {
    network: parseNetworkInfo(bytesOf(await queueGattOperation(() => info.readValue()))),
    linkedCameras: [],
  };

  const members = await network.getCharacteristic(NETWORK_MEMBER_INFO_CHARACTERISTIC).catch(() => undefined);
  if (members) state.linkedCameras = parseNetworkMemberInfo(bytesOf(await queueGattOperation(() => members.readValue())));

  const wifiOn = await wifiOnCharacteristic(server).catch(() => undefined);
  if (wifiOn) state.wifiOn = bytesOf(await queueGattOperation(() => wifiOn.readValue()))[0] === 1;
  return state;
}

/** Switch the camera's Wi-Fi hotspot on or off. */
export async function setCameraWifi(server: BluetoothRemoteGATTServer, on: boolean): Promise<void> {
  const characteristic = await wifiOnCharacteristic(server);
  await queueGattOperation(() => characteristic.writeValueWithResponse(Uint8Array.of(on ? 1 : 0)));
}

async function wifiOnCharacteristic(server: BluetoothRemoteGATTServer) {
  const wireless = await server.getPrimaryService(WIRELESS_SERVICE);
  return wireless.getCharacteristic(WIFI_ON_CHARACTERISTIC);
}
