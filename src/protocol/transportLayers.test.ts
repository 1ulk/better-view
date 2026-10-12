import { describe, expect, it } from 'vitest';
import { ByteWriter } from './bytes';
import {
  DEFAULT_CLIENT_ID,
  encodeCloseAll,
  encodeRegister,
  ManagementType,
  MultiLinkService,
  parseManagementMessage,
  splitForHandle,
} from './multilink';
import { identifyProductFamily, reverseUuidBytes } from './productFamilies';
import { decodeSmart, describeSmart, encodeSmart, smartServiceNames } from './smartProto';

describe('multi-link management', () => {
  it('encodes register and close-all requests on handle 0', () => {
    const register = encodeRegister(MultiLinkService.Gfdi);
    expect(register).toHaveLength(13);
    expect(Array.from(register.subarray(0, 2))).toEqual([0, ManagementType.RegisterRequest]);
    expect(Array.from(register.subarray(10, 13))).toEqual([1, 0, 0]);
    expect(encodeCloseAll()[1]).toBe(ManagementType.CloseAllRequest);
  });

  it('parses a successful register response', () => {
    const response = new ByteWriter()
      .u8(0)
      .u8(ManagementType.RegisterResponse)
      .u64(DEFAULT_CLIENT_ID)
      .u16(MultiLinkService.Gfdi)
      .u8(0) // status: success
      .u8(3) // handle
      .u8(0)
      .toBytes();
    expect(parseManagementMessage(response)).toEqual({
      type: ManagementType.RegisterResponse,
      clientId: DEFAULT_CLIENT_ID,
      service: 1,
      status: 0,
      handle: 3,
    });
  });

  it('prefixes every write with the handle', () => {
    const writes = splitForHandle(3, Uint8Array.from({ length: 45 }, (_, i) => i), 20);
    expect(writes.map((write) => write.length)).toEqual([20, 20, 8]);
    expect(writes.every((write) => write[0] === 3)).toBe(true);
  });
});

describe('product families', () => {
  it('reverses UUID bytes', () => {
    expect(reverseUuidBytes('00112233-4455-6677-8899-aabbccddeeff')).toBe('ffeeddcc-bbaa-9988-7766-554433221100');
  });

  it('identifies a dash cam from either byte order', () => {
    expect(identifyProductFamily(['3421AC37-338A-434C-818C-363EE67A3767'])?.codename).toBe('DriveCam');
    expect(identifyProductFamily([reverseUuidBytes('3421ac37-338a-434c-818c-363ee67a3767')])?.protocol).toBe('rocket');
    expect(identifyProductFamily(['0000180f-0000-1000-8000-00805f9b34fb'])).toBeUndefined();
  });
});

describe('Smart protobuf envelope', () => {
  it('knows the services from the APK', () => {
    expect(smartServiceNames()).toEqual(expect.arrayContaining(['core_service', 'wifi_setup_service']));
  });

  it('encodes services at their extension field numbers', () => {
    const encoded = encodeSmart({ wifi_setup_service: { access_point_scan_request: {} } });
    // Field 11, wire type 2 (length-delimited) => tag byte 0x5A.
    expect(encoded[0]).toBe(0x5a);
  });

  it('round-trips a message with nested fields and enums', () => {
    const message = {
      core_service: { feature_capabilities_request: { client_version: 3 } },
    };
    expect(decodeSmart(encodeSmart(message))).toEqual(message);
    expect(describeSmart(message)).toBe('core_service.feature_capabilities_request');
  });

  it('refuses unknown services instead of silently sending nothing', () => {
    expect(() => encodeSmart({ core_servise: {} })).toThrow(/Unknown Smart service "core_servise"/);
  });
});
