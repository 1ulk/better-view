import { describe, expect, it } from 'vitest';
import { fromHex, toHex } from '../bytes';
import { buildResponse, decodeMessage, decodeResponse, encodeMessage, GfdiDecodeError } from './message';
import { MessageType, ResponseStatus, messageTypeName } from './messageTypes';

describe('encodeMessage', () => {
  it('lays out length, type, payload and CRC little-endian', () => {
    const encoded = encodeMessage({ type: MessageType.SystemEvent, payload: Uint8Array.of(8, 0) });
    // length 8 = 0x0008, type 5030 = 0x13A6, payload 08 00, then CRC-16/ARC of the first six bytes.
    expect(toHex(encoded.subarray(0, 6))).toBe('08 00 A6 13 08 00');
    expect(encoded).toHaveLength(8);
  });

  it('round-trips through decodeMessage', () => {
    const payload = fromHex('01 02 03 00 FF');
    const decoded = decodeMessage(encodeMessage({ type: MessageType.ProtobufRequest, payload }));
    expect(decoded).toEqual({ type: MessageType.ProtobufRequest, payload });
  });
});

describe('decodeMessage', () => {
  it('rejects a bad CRC', () => {
    const encoded = encodeMessage({ type: 5024, payload: Uint8Array.of(1, 2, 3) });
    encoded[encoded.length - 1]! ^= 0xff;
    expect(() => decodeMessage(encoded)).toThrow(/CRC/);
  });

  it('rejects a length that does not match', () => {
    const encoded = encodeMessage({ type: 5024, payload: Uint8Array.of(1, 2, 3) });
    expect(() => decodeMessage(encoded.subarray(0, encoded.length - 1))).toThrow(GfdiDecodeError);
  });

  it('understands the compact type form with a sequence number', () => {
    // Byte 3 has the top bit set: type = byte2 + 5000, sequence = low five bits.
    const compact = encodeMessage({ type: 5030, payload: Uint8Array.of(8, 0), sequence: 5 });
    expect(compact[2]).toBe(30);
    expect(compact[3]).toBe(0x85);
    expect(decodeMessage(compact)).toEqual({ type: 5030, payload: Uint8Array.of(8, 0), sequence: 5 });
  });
});

describe('responses', () => {
  it('builds an ACK naming the request type', () => {
    const response = buildResponse({ type: 5024, payload: new Uint8Array() }, ResponseStatus.Ack, Uint8Array.of(9));
    expect(response.type).toBe(MessageType.Response);
    expect(decodeResponse(response.payload)).toEqual({ requestType: 5024, status: 0, body: Uint8Array.of(9) });
  });

  it('echoes the sequence number of a compact request', () => {
    const response = buildResponse({ type: 5030, payload: new Uint8Array(), sequence: 3 });
    expect(response.sequence).toBe(3);
  });
});

describe('messageTypeName', () => {
  it('names known and unknown IDs', () => {
    expect(messageTypeName(5024)).toBe('DeviceInformation');
    expect(messageTypeName(4242)).toBe('Unknown(4242)');
  });
});
