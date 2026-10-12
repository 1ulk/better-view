import { describe, expect, it } from 'vitest';
import {
  ChunkStatus,
  encodeChunkAck,
  encodeProtobufChunks,
  parseChunkAck,
  parseProtobufChunk,
  ProtobufReassembler,
} from './protobufTransfer';

const message = Uint8Array.from({ length: 25 }, (_, i) => i);

describe('protobuf chunks', () => {
  it('splits a message and records offsets and the total length', () => {
    const chunks = encodeProtobufChunks(7, message, 10).map(parseProtobufChunk);
    expect(chunks.map((chunk) => chunk.dataOffset)).toEqual([0, 10, 20]);
    expect(chunks.every((chunk) => chunk.totalLength === 25 && chunk.requestId === 7)).toBe(true);
    expect(chunks[2]!.data).toEqual(message.subarray(20));
  });

  it('still sends one chunk for an empty message', () => {
    expect(encodeProtobufChunks(1, new Uint8Array(), 10)).toHaveLength(1);
  });

  it('has a 14-byte header', () => {
    expect(encodeProtobufChunks(1, Uint8Array.of(9), 10)[0]).toHaveLength(15);
  });
});

describe('ProtobufReassembler', () => {
  it('joins chunks back together', () => {
    const reassembler = new ProtobufReassembler();
    const results = encodeProtobufChunks(3, message, 10).map((chunk) => reassembler.accept(parseProtobufChunk(chunk)));
    expect(results.slice(0, 2).every((result) => !result.complete)).toBe(true);
    expect(results[2]!.complete).toEqual(message);
  });

  it('flags duplicates and gaps like the app does', () => {
    const reassembler = new ProtobufReassembler();
    const [first, second, third] = encodeProtobufChunks(3, message, 10).map(parseProtobufChunk);
    reassembler.accept(first!);
    expect(reassembler.accept(first!).status).toBe(ChunkStatus.DuplicatePacket);
    expect(reassembler.accept(third!).status).toBe(ChunkStatus.MissingPacket);
    // After a gap the transfer is abandoned, so the next chunk has nothing to attach to.
    expect(reassembler.accept(second!).status).toBe(ChunkStatus.MissingPacket);
  });

  it('rejects data beyond the declared length', () => {
    const reassembler = new ProtobufReassembler();
    const result = reassembler.accept({ requestId: 1, dataOffset: 0, totalLength: 2, data: Uint8Array.of(1, 2, 3) });
    expect(result.status).toBe(ChunkStatus.ExceededProtobufLength);
  });
});

describe('chunk ACKs', () => {
  it('round-trips and sets the failed flag for errors', () => {
    const ack = { requestId: 9, dataOffset: 20, status: ChunkStatus.ParseError };
    const encoded = encodeChunkAck(ack);
    expect(encoded[6]).toBe(1);
    expect(parseChunkAck(encoded)).toEqual(ack);
    expect(encodeChunkAck({ ...ack, status: ChunkStatus.NoError })[6]).toBe(0);
  });
});
