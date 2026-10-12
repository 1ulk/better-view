import { describe, expect, it, vi } from 'vitest';
import { CobsDecodeError, CobsFrameReader, cobsDecode, cobsEncode, frameForWire } from './cobs';

const bytes = (...values: number[]) => Uint8Array.from(values);

describe('cobsEncode / cobsDecode', () => {
  // Reference vectors from the COBS paper (Cheshire & Baker) as listed on Wikipedia.
  const vectors: Array<[string, Uint8Array, Uint8Array]> = [
    ['single zero', bytes(0x00), bytes(0x01, 0x01)],
    ['two zeros', bytes(0x00, 0x00), bytes(0x01, 0x01, 0x01)],
    ['zero in the middle', bytes(0x11, 0x22, 0x00, 0x33), bytes(0x03, 0x11, 0x22, 0x02, 0x33)],
    ['no zeros', bytes(0x11, 0x22, 0x33, 0x44), bytes(0x05, 0x11, 0x22, 0x33, 0x44)],
    ['trailing zeros', bytes(0x11, 0x00, 0x00, 0x00), bytes(0x02, 0x11, 0x01, 0x01, 0x01)],
  ];

  it.each(vectors)('%s', (_name, decoded, encoded) => {
    expect(cobsEncode(decoded)).toEqual(encoded);
    expect(cobsDecode(encoded)).toEqual(decoded);
  });

  it('splits runs of 254 non-zero bytes into full blocks', () => {
    const run = Uint8Array.from({ length: 254 }, (_, i) => i + 1);
    const encoded = cobsEncode(run);
    expect(encoded[0]).toBe(0xff);
    expect(encoded).not.toContain(0);
    expect(cobsDecode(encoded)).toEqual(run);
  });

  it('round-trips long random data without ever emitting a zero', () => {
    const data = Uint8Array.from({ length: 2000 }, (_, i) => (i * 37 + (i >> 3)) % 256);
    const encoded = cobsEncode(data);
    expect(encoded).not.toContain(0);
    expect(cobsDecode(encoded)).toEqual(data);
  });

  it('rejects blocks that run past the end', () => {
    expect(() => cobsDecode(bytes(0x05, 0x11))).toThrow(CobsDecodeError);
  });
});

describe('CobsFrameReader', () => {
  it('reassembles frames split across BLE notifications', () => {
    const reader = new CobsFrameReader();
    const wire = frameForWire(bytes(0x10, 0x00, 0x20));
    const first = reader.push(wire.subarray(0, 3));
    const second = reader.push(wire.subarray(3));
    expect(first).toEqual([]);
    expect(second).toEqual([bytes(0x10, 0x00, 0x20)]);
  });

  it('emits several frames from one chunk', () => {
    const reader = new CobsFrameReader();
    const wire = Uint8Array.from([...frameForWire(bytes(1)), ...frameForWire(bytes(2, 3))]);
    expect(reader.push(wire)).toEqual([bytes(1), bytes(2, 3)]);
  });

  it('drops a corrupt frame but keeps the next one', () => {
    const onCorrupt = vi.fn();
    const reader = new CobsFrameReader(onCorrupt);
    const corrupt = bytes(0x00, 0x09, 0x01, 0x00);
    const good = frameForWire(bytes(7));
    expect(reader.push(Uint8Array.from([...corrupt, ...good]))).toEqual([bytes(7)]);
    expect(onCorrupt).toHaveBeenCalledOnce();
  });
});
