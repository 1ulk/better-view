/**
 * Little-endian byte reading and writing. Every multi-byte integer in the
 * Garmin protocols is little-endian.
 */

export class ByteWriter {
  private readonly bytes: number[] = [];

  u8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    return this.u8(value).u8(value >>> 8);
  }

  u32(value: number): this {
    return this.u16(value & 0xffff).u16(value >>> 16);
  }

  /** 64-bit unsigned integer. */
  u64(value: bigint): this {
    for (let i = 0n; i < 8n; i++) this.u8(Number((value >> (8n * i)) & 0xffn));
    return this;
  }

  raw(data: Uint8Array | readonly number[]): this {
    for (const byte of data) this.bytes.push(byte & 0xff);
    return this;
  }

  /** A UTF-8 string preceded by a one-byte length, as used in GFDI handshake messages. */
  shortString(value: string): this {
    const encoded = new TextEncoder().encode(value).slice(0, 255);
    return this.u8(encoded.length).raw(encoded);
  }

  get length(): number {
    return this.bytes.length;
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

export class ByteReader {
  private offset = 0;

  constructor(private readonly data: Uint8Array) {}

  get remaining(): number {
    return this.data.length - this.offset;
  }

  private take(count: number): Uint8Array {
    if (count > this.remaining) {
      throw new RangeError(`Wanted ${count} bytes but only ${this.remaining} remain`);
    }
    const slice = this.data.subarray(this.offset, this.offset + count);
    this.offset += count;
    return slice;
  }

  u8(): number {
    return this.take(1)[0]!;
  }

  u16(): number {
    const [lo, hi] = this.take(2);
    return lo! | (hi! << 8);
  }

  u32(): number {
    const low = this.u16();
    const high = this.u16();
    return (low + high * 0x10000) >>> 0;
  }

  u64(): bigint {
    const low = BigInt(this.u32());
    const high = BigInt(this.u32());
    return low | (high << 32n);
  }

  bytes(count: number): Uint8Array {
    return this.take(count).slice();
  }

  rest(): Uint8Array {
    return this.bytes(this.remaining);
  }

  shortString(): string {
    return new TextDecoder().decode(this.take(this.u8()));
  }
}

export function toHex(data: Uint8Array, separator = ' '): string {
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(separator);
}

/** Parse "0A 1b ff", "0a1bff" or "0x0A,0x1B" into bytes. */
export function fromHex(text: string): Uint8Array {
  const digits = text.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  if (digits.length % 2 !== 0) throw new Error('Hex string must have an even number of digits');
  const bytes = new Uint8Array(digits.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Split `data` into consecutive pieces of at most `size` bytes. */
export function chunkBytes(data: Uint8Array, size: number): Uint8Array[] {
  if (size <= 0) throw new RangeError('Chunk size must be positive');
  const pieces: Uint8Array[] = [];
  for (let offset = 0; offset < data.length; offset += size) pieces.push(data.subarray(offset, offset + size));
  return pieces;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
