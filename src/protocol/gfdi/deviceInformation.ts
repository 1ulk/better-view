/**
 * Device Information (5024) — the first message a Garmin device sends.
 *
 * The phone answers with an ACK Response whose body describes the phone in the
 * same layout. Field order and the reply values come from the app's
 * `HandshakeHandler` (`vb4.java`, methods `a()` and `g()`).
 */
import { ByteReader, ByteWriter } from '../bytes';

export interface DeviceInformation {
  protocolVersion: number;
  productNumber: number;
  unitId: number;
  softwareVersion: number;
  maxPacketSize: number;
  bluetoothName: string;
  deviceName: string;
  modelName: string;
  /** Only sent by devices that support both BLE and Bluetooth Classic. */
  dualPairing?: {
    bleMac: string;
    classicMac: string;
  };
  limitation?: number;
}

/**
 * Products whose Device Information carries trailing bytes that are *not* the
 * dual-pairing block. The app skips the optional fields for these.
 */
const PRODUCTS_WITHOUT_OPTIONAL_FIELDS = new Set([2787, 3192, 3307]);

export function parseDeviceInformation(payload: Uint8Array): DeviceInformation {
  const reader = new ByteReader(payload);
  const info: DeviceInformation = {
    protocolVersion: reader.u16(),
    productNumber: reader.u16(),
    unitId: reader.u32(),
    softwareVersion: reader.u16(),
    maxPacketSize: reader.u16(),
    bluetoothName: reader.shortString(),
    deviceName: reader.shortString(),
    modelName: reader.shortString(),
  };

  if (reader.remaining === 0 || PRODUCTS_WITHOUT_OPTIONAL_FIELDS.has(info.productNumber)) {
    return info;
  }
  const isDualPairing = reader.u8() === 1;
  if (isDualPairing) {
    info.dualPairing = { bleMac: readMac(reader), classicMac: readMac(reader) };
  }
  if (reader.remaining > 0) info.limitation = reader.u8();
  return info;
}

/** MAC addresses are sent least-significant byte first. */
function readMac(reader: ByteReader): string {
  return Array.from(reader.bytes(6))
    .reverse()
    .map((byte) => byte.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

/** Software versions are sent as an integer in hundredths: 1234 -> "12.34". */
export function formatSoftwareVersion(version: number): string {
  return (version / 100).toFixed(2);
}

export interface HostInformation {
  appVersion: number;
  bluetoothName: string;
  manufacturer: string;
  model: string;
}

/**
 * Body of the ACK we send back for Device Information.
 *
 * The app reports protocol 150 to modern devices (protocol >= 150) and 113 to
 * older ones, uses 0xFFFF / 0xFFFFFFFF for product and unit, and ends with a 1.
 */
export function buildHostInformation(deviceProtocolVersion: number, host: HostInformation): Uint8Array {
  return new ByteWriter()
    .u16(deviceProtocolVersion >= 150 ? 150 : 113)
    .u16(0xffff)
    .u32(0xffffffff)
    .u16(host.appVersion)
    .u16(0xffff)
    .shortString(host.bluetoothName)
    .shortString(host.manufacturer)
    .shortString(host.model)
    .u8(1)
    .toBytes();
}

/** The reverse of `parseDeviceInformation`, used by the simulator and tests. */
export function encodeDeviceInformation(info: DeviceInformation): Uint8Array {
  const writer = new ByteWriter()
    .u16(info.protocolVersion)
    .u16(info.productNumber)
    .u32(info.unitId)
    .u16(info.softwareVersion)
    .u16(info.maxPacketSize)
    .shortString(info.bluetoothName)
    .shortString(info.deviceName)
    .shortString(info.modelName);
  if (info.dualPairing) {
    writer.u8(1).raw(macBytes(info.dualPairing.bleMac)).raw(macBytes(info.dualPairing.classicMac));
  } else if (info.limitation !== undefined) {
    writer.u8(0);
  }
  if (info.limitation !== undefined) writer.u8(info.limitation);
  return writer.toBytes();
}

function macBytes(mac: string): number[] {
  return mac
    .split(':')
    .map((part) => parseInt(part, 16))
    .reverse();
}
