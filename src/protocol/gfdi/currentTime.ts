/**
 * Current Time (5052): the device asks the phone for the time.
 *
 * Request payload:  reference id u32
 * ACK body:         reference id u32 · garmin time u32 · utc offset s32 (seconds)
 *                   · next DST start u32 · next DST end u32
 *
 * ⚠ The APK only names this message (`g54.java`); the layout comes from
 * Gadgetbridge's `CurrentTimeRequestMessage`.
 */
import { ByteReader, ByteWriter } from '../bytes';

/** Garmin timestamps count seconds from 1989-12-31T00:00:00Z. */
export const GARMIN_EPOCH_UNIX_SECONDS = 631_065_600;

export function toGarminTime(date: Date): number {
  return Math.floor(date.getTime() / 1000) - GARMIN_EPOCH_UNIX_SECONDS;
}

export function parseCurrentTimeRequest(payload: Uint8Array): { referenceId: number } {
  return { referenceId: new ByteReader(payload).u32() };
}

export function buildCurrentTimeReply(referenceId: number, now: Date = new Date()): Uint8Array {
  const utcOffsetSeconds = -now.getTimezoneOffset() * 60;
  return new ByteWriter()
    .u32(referenceId)
    .u32(toGarminTime(now))
    .u32(utcOffsetSeconds >>> 0) // signed value, written as two's complement
    .u32(0) // DST transitions: unknown in the browser, 0 means "none"
    .u32(0)
    .toBytes();
}
