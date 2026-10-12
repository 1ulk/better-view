import { describe, expect, it } from 'vitest';
import { crc16 } from './crc16';

const ascii = (text: string) => new TextEncoder().encode(text);

describe('crc16', () => {
  it('matches the published CRC-16/ARC check value', () => {
    // Every CRC catalogue lists 0xBB3D as CRC-16/ARC("123456789").
    expect(crc16(ascii('123456789'))).toBe(0xbb3d);
  });

  it('is zero for empty input', () => {
    expect(crc16(new Uint8Array())).toBe(0);
  });

  it('can be computed incrementally', () => {
    const whole = crc16(ascii('hello world'));
    const partial = crc16(ascii(' world'), crc16(ascii('hello')));
    expect(partial).toBe(whole);
  });
});
