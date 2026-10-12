/**
 * The GFDI message envelope.
 *
 *     ┌────────────┬──────────────┬─────────────┬────────────┐
 *     │ length u16 │ type u16     │ payload …   │ crc16 u16  │
 *     └────────────┴──────────────┴─────────────┴────────────┘
 *
 * `length` counts the whole message including itself and the CRC. The CRC
 * covers everything before it. Devices may also use a "compact" type field:
 * if the top bit of byte 3 is set, the type is `byte2 + 5000` and the low five
 * bits of byte 3 are a sequence number used to match responses.
 *
 * Source: the reader loop in `cb6.java` (case 0) and `wyc.d()` for u16 reads.
 */
import { ByteReader, ByteWriter } from '../bytes';
import { crc16 } from '../crc16';
import { MessageType, ResponseStatus, type ResponseStatusCode } from './messageTypes';

const HEADER_SIZE = 4;
const CRC_SIZE = 2;
const COMPACT_TYPE_FLAG = 0x80;
const COMPACT_TYPE_BASE = 5000;

export interface GfdiMessage {
  type: number;
  payload: Uint8Array;
  /** Present only when the sender used the compact type form. */
  sequence?: number;
}

export class GfdiDecodeError extends Error {}

export function encodeMessage(message: GfdiMessage): Uint8Array {
  const length = HEADER_SIZE + message.payload.length + CRC_SIZE;
  const writer = new ByteWriter().u16(length);
  if (message.sequence === undefined) {
    writer.u16(message.type);
  } else {
    writer.u8(message.type - COMPACT_TYPE_BASE).u8(COMPACT_TYPE_FLAG | (message.sequence & 0x1f));
  }
  writer.raw(message.payload);
  const withoutCrc = writer.toBytes();
  return new ByteWriter().raw(withoutCrc).u16(crc16(withoutCrc)).toBytes();
}

export function decodeMessage(data: Uint8Array): GfdiMessage {
  if (data.length < HEADER_SIZE + CRC_SIZE) {
    throw new GfdiDecodeError(`Message too short (${data.length} bytes)`);
  }
  const reader = new ByteReader(data);
  const length = reader.u16();
  if (length !== data.length) {
    throw new GfdiDecodeError(`Length field says ${length} bytes but got ${data.length}`);
  }
  const expectedCrc = crc16(data.subarray(0, length - CRC_SIZE));
  const actualCrc = data[length - 2]! | (data[length - 1]! << 8);
  if (expectedCrc !== actualCrc) {
    throw new GfdiDecodeError(`CRC mismatch (expected ${expectedCrc}, got ${actualCrc})`);
  }

  const typeLow = data[2]!;
  const typeHigh = data[3]!;
  const payload = data.slice(HEADER_SIZE, length - CRC_SIZE);
  if (typeHigh & COMPACT_TYPE_FLAG) {
    return { type: typeLow + COMPACT_TYPE_BASE, payload, sequence: typeHigh & 0x1f };
  }
  return { type: typeLow | (typeHigh << 8), payload };
}

/** A decoded Response (5000): which request it answers, its status and any extra data. */
export interface GfdiResponse {
  requestType: number;
  status: ResponseStatusCode;
  body: Uint8Array;
}

export function decodeResponse(payload: Uint8Array): GfdiResponse {
  if (payload.length < 3) throw new GfdiDecodeError('Response payload too short');
  const reader = new ByteReader(payload);
  return {
    requestType: reader.u16(),
    status: reader.u8() as ResponseStatusCode,
    body: reader.rest(),
  };
}

/** Build the Response message that answers `request`. */
export function buildResponse(
  request: GfdiMessage,
  status: ResponseStatusCode = ResponseStatus.Ack,
  body: Uint8Array = new Uint8Array(),
): GfdiMessage {
  const payload = new ByteWriter().u16(request.type).u8(status).raw(body).toBytes();
  // Answer in the same header form the device used, so it can match the sequence number.
  return { type: MessageType.Response, payload, sequence: request.sequence };
}
