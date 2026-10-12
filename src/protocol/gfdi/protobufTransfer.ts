/**
 * Protobuf Request (5043) and Protobuf Response (5044) carry a serialized
 * `GDI.Proto.Smart.Smart` message, split into chunks when it is large.
 *
 * Chunk payload:
 *     request id u16 · data offset u32 · total length u32 · chunk length u32 · chunk bytes
 *
 * Each chunk is ACKed with a Response (5000) whose body is:
 *     request id u16 · data offset u32 · failed u8 (0 = ok) · chunk status u8
 *
 * A request we send with id N is answered by a 5044 with id N, and vice versa.
 * Source: `c68.java` (receiving + ACK) and `b68.java` (sending, id counter).
 */
import { ByteReader, ByteWriter } from '../bytes';

const CHUNK_HEADER_SIZE = 14;

export const ChunkStatus = {
  NoError: 0,
  UnknownRequestId: 100,
  DuplicatePacket: 101,
  MissingPacket: 102,
  ExceededProtobufLength: 103,
  ParseError: 200,
  UnknownProtobufMessage: 201,
} as const;

export type ChunkStatusCode = (typeof ChunkStatus)[keyof typeof ChunkStatus];

export interface ProtobufChunk {
  requestId: number;
  dataOffset: number;
  totalLength: number;
  data: Uint8Array;
}

export function encodeProtobufChunks(requestId: number, message: Uint8Array, maxChunkSize: number): Uint8Array[] {
  if (maxChunkSize <= 0) throw new RangeError('maxChunkSize must be positive');
  const chunks: Uint8Array[] = [];
  let offset = 0;
  do {
    const data = message.subarray(offset, offset + maxChunkSize);
    chunks.push(encodeProtobufChunk({ requestId, dataOffset: offset, totalLength: message.length, data }));
    offset += data.length;
  } while (offset < message.length);
  return chunks;
}

export function encodeProtobufChunk(chunk: ProtobufChunk): Uint8Array {
  return new ByteWriter()
    .u16(chunk.requestId)
    .u32(chunk.dataOffset)
    .u32(chunk.totalLength)
    .u32(chunk.data.length)
    .raw(chunk.data)
    .toBytes();
}

export function parseProtobufChunk(payload: Uint8Array): ProtobufChunk {
  if (payload.length < CHUNK_HEADER_SIZE) throw new RangeError('Protobuf chunk header is truncated');
  const reader = new ByteReader(payload);
  const requestId = reader.u16();
  const dataOffset = reader.u32();
  const totalLength = reader.u32();
  const chunkLength = reader.u32();
  return { requestId, dataOffset, totalLength, data: reader.bytes(chunkLength) };
}

export interface ChunkAck {
  requestId: number;
  dataOffset: number;
  status: ChunkStatusCode;
}

export function encodeChunkAck(ack: ChunkAck): Uint8Array {
  const failed = ack.status === ChunkStatus.NoError || ack.status === ChunkStatus.DuplicatePacket ? 0 : 1;
  return new ByteWriter().u16(ack.requestId).u32(ack.dataOffset).u8(failed).u8(ack.status).toBytes();
}

export function parseChunkAck(body: Uint8Array): ChunkAck {
  const reader = new ByteReader(body);
  const requestId = reader.u16();
  const dataOffset = reader.u32();
  reader.u8(); // "failed" flag; the status byte carries the same information
  return { requestId, dataOffset, status: reader.u8() as ChunkStatusCode };
}

export type ReassemblyResult =
  | { status: ChunkStatusCode; complete?: undefined }
  | { status: typeof ChunkStatus.NoError; complete: Uint8Array };

/**
 * Joins incoming chunks back into whole protobuf messages, applying the same
 * duplicate / missing / overflow checks as the app.
 */
export class ProtobufReassembler {
  private readonly pending = new Map<number, Uint8Array[]>();

  accept(chunk: ProtobufChunk): ReassemblyResult {
    const parts = this.pending.get(chunk.requestId) ?? [];
    const received = parts.reduce((sum, part) => sum + part.length, 0);

    if (chunk.dataOffset > received) {
      this.pending.delete(chunk.requestId);
      return { status: ChunkStatus.MissingPacket };
    }
    if (chunk.dataOffset < received) return { status: ChunkStatus.DuplicatePacket };
    if (received + chunk.data.length > chunk.totalLength) {
      this.pending.delete(chunk.requestId);
      return { status: ChunkStatus.ExceededProtobufLength };
    }

    parts.push(chunk.data);
    if (received + chunk.data.length < chunk.totalLength) {
      this.pending.set(chunk.requestId, parts);
      return { status: ChunkStatus.NoError };
    }

    this.pending.delete(chunk.requestId);
    const complete = new Uint8Array(chunk.totalLength);
    let offset = 0;
    for (const part of parts) {
      complete.set(part, offset);
      offset += part.length;
    }
    return { status: ChunkStatus.NoError, complete };
  }
}
