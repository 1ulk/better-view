/**
 * Configuration (5050) — a bit set of capabilities.
 *
 * Payload: one length byte, then that many bytes of little-endian bit flags
 * (bit N lives in byte N / 8, position N % 8). The device sends its set after
 * Device Information; the phone ACKs it and replies with its own set.
 * Source: `vb4.java` (`j()` parses, the 5050 branch of `a()` builds).
 */
import { ByteReader, ByteWriter } from '../bytes';

export function parseCapabilities(payload: Uint8Array): Set<number> {
  const reader = new ByteReader(payload);
  const bitmap = reader.bytes(reader.u8());
  const capabilities = new Set<number>();
  bitmap.forEach((byte, byteIndex) => {
    for (let bit = 0; bit < 8; bit++) {
      if (byte & (1 << bit)) capabilities.add(byteIndex * 8 + bit);
    }
  });
  return capabilities;
}

export function encodeCapabilities(capabilities: Iterable<number>): Uint8Array {
  const bits = [...capabilities];
  const size = bits.length === 0 ? 0 : Math.floor(Math.max(...bits) / 8) + 1;
  const bitmap = new Uint8Array(size);
  for (const bit of bits) bitmap[bit >> 3]! |= 1 << (bit & 7);
  return new ByteWriter().u8(size).raw(bitmap).toBytes();
}

/**
 * Capability bits this web app advertises. These are the bits the Android app
 * always sets (`vb4.f()`: bits 6, 8 and 52), which are the ones that don't
 * depend on phone features we can't offer from a browser.
 */
export const HOST_CAPABILITIES: readonly number[] = [6, 8, 52];

/** Bit 95 tells us the device understands the protobuf FeatureCapabilities request (`p54.java`). */
export const CAPABILITY_FEATURE_CAPABILITIES = 95;
