import { describe, expect, it } from 'vitest';
import { ByteReader } from '../bytes';
import { encodeCapabilities, parseCapabilities } from './configuration';
import {
  buildHostInformation,
  encodeDeviceInformation,
  formatSoftwareVersion,
  parseDeviceInformation,
  type DeviceInformation,
} from './deviceInformation';
import { encodeSystemEvent, SystemEvent, systemEventName } from './systemEvent';

const dashCam: DeviceInformation = {
  protocolVersion: 150,
  productNumber: 4321,
  unitId: 3_456_789_012,
  softwareVersion: 512,
  maxPacketSize: 375,
  bluetoothName: 'Dash Cam 67W',
  deviceName: 'Garmin',
  modelName: 'Dash Cam 67W',
};

describe('Device Information', () => {
  it('parses the minimal layout', () => {
    expect(parseDeviceInformation(encodeDeviceInformation(dashCam))).toEqual(dashCam);
  });

  it('parses dual-pairing MACs, which arrive least-significant byte first', () => {
    const info = { ...dashCam, dualPairing: { bleMac: 'AA:BB:CC:DD:EE:01', classicMac: 'AA:BB:CC:DD:EE:02' }, limitation: 0 };
    const payload = encodeDeviceInformation(info);
    // Flag, BLE MAC (reversed), Classic MAC (reversed), limitation: the last 14 bytes.
    expect(Array.from(payload.slice(-14, -7))).toEqual([1, 0x01, 0xee, 0xdd, 0xcc, 0xbb, 0xaa]);
    expect(parseDeviceInformation(payload)).toEqual(info);
  });

  it('ignores trailing bytes for products the app special-cases', () => {
    const payload = encodeDeviceInformation({ ...dashCam, productNumber: 2787, limitation: 4 });
    expect(parseDeviceInformation(payload).limitation).toBeUndefined();
  });

  it('formats software versions in hundredths', () => {
    expect(formatSoftwareVersion(512)).toBe('5.12');
  });
});

describe('host information reply', () => {
  const host = { appVersion: 42928, bluetoothName: 'Browser', manufacturer: 'Web', model: 'Chrome' };

  it('uses protocol 150 for modern devices and 113 for old ones', () => {
    expect(new ByteReader(buildHostInformation(150, host)).u16()).toBe(150);
    expect(new ByteReader(buildHostInformation(120, host)).u16()).toBe(113);
  });

  it('follows the layout of the Android app', () => {
    const reader = new ByteReader(buildHostInformation(150, host));
    reader.u16();
    expect(reader.u16()).toBe(0xffff); // product number
    expect(reader.u32()).toBe(0xffffffff); // unit id
    expect(reader.u16()).toBe(42928); // app version
    expect(reader.u16()).toBe(0xffff); // max packet size
    expect(reader.shortString()).toBe('Browser');
    expect(reader.shortString()).toBe('Web');
    expect(reader.shortString()).toBe('Chrome');
    expect(reader.u8()).toBe(1);
    expect(reader.remaining).toBe(0);
  });
});

describe('Configuration capabilities', () => {
  it('round-trips a bit set', () => {
    const capabilities = new Set([0, 6, 8, 52, 95]);
    expect(parseCapabilities(encodeCapabilities(capabilities))).toEqual(capabilities);
  });

  it('stores bit N in byte N/8 with a length prefix', () => {
    expect(Array.from(encodeCapabilities([6, 8]))).toEqual([2, 0b0100_0000, 0b0000_0001]);
  });
});

describe('System Event', () => {
  it('is the event code followed by a zero', () => {
    expect(Array.from(encodeSystemEvent(SystemEvent.HandshakeComplete))).toEqual([8, 0]);
    expect(systemEventName(4)).toBe('PairComplete');
  });
});
