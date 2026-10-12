import { describe, expect, it } from 'vitest';
import { fromHex } from '../../tests/hex';
import { parseNetworkInfo, parseNetworkMemberInfo } from './cameraWifi';

// Synthetic network entries in the documented layout; no real camera identifiers.
const MINI2_NETWORK_INFO = fromHex(
  '02 00 00 00 00 01 54 45 53 54 70 61 73 73 30 31 44 43 20 4D 69 6E 69 32 2D 30 30 30 30 31 00 A0 88 AC',
);
const MINI2_NETWORK_MEMBER_INFO = fromHex(
  '1E 01 02 00 00 00 00 02 54 45 53 54 70 61 73 73 30 32 44 43 36 37 57 2D 30 30 30 30 32 00 00 00 00 00',
);

describe('parseNetworkInfo', () => {
  it('splits MAC, 10-character password and network name', () => {
    expect(parseNetworkInfo(MINI2_NETWORK_INFO)).toEqual({
      mac: '02:00:00:00:00:01',
      password: 'TESTpass01',
      ssid: 'DC Mini2-00001',
    });
  });

  it('ignores bytes after the terminating zero', () => {
    expect(parseNetworkInfo(MINI2_NETWORK_INFO)?.ssid).not.toContain(' ');
  });

  it('refuses data too short to hold a password and name', () => {
    expect(parseNetworkInfo(fromHex('00 00 00 00 00 00 41 42 00'))).toBeUndefined();
    expect(parseNetworkInfo(new Uint8Array(4))).toBeUndefined();
  });
});

describe('parseNetworkMemberInfo', () => {
  it('reads the linked camera after the two-byte header', () => {
    expect(parseNetworkMemberInfo(MINI2_NETWORK_MEMBER_INFO)).toEqual([
      { mac: '02:00:00:00:00:02', password: 'TESTpass02', ssid: 'DC67W-00002' },
    ]);
  });

  it('is empty when no camera is linked', () => {
    expect(parseNetworkMemberInfo(new Uint8Array(32))).toEqual([]);
  });
});
