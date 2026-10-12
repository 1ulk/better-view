// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildPtrQuery, camerasFromRecords, parseDnsResponse, VIRB_SERVICE } from './mdns';

/** Encode a name, optionally ending in a compression pointer to `pointer`. */
function name(text: string, pointer?: number): Buffer {
  const parts = text
    .split('.')
    .filter(Boolean)
    .map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)]));
  const end = pointer === undefined ? Buffer.from([0]) : Buffer.from([0xc0 | (pointer >> 8), pointer & 0xff]);
  return Buffer.concat([...parts, end]);
}

function record(recordName: Buffer, type: number, data: Buffer): Buffer {
  const fixed = Buffer.alloc(10);
  fixed.writeUInt16BE(type, 0);
  fixed.writeUInt16BE(1, 2); // class IN
  fixed.writeUInt32BE(120, 4); // TTL
  fixed.writeUInt16BE(data.length, 8);
  return Buffer.concat([recordName, fixed, data]);
}

/** What a dash cam replies: PTR, then SRV and A in the additional section. */
function cameraResponse(): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2); // response, authoritative
  header.writeUInt16BE(1, 6); // one answer
  header.writeUInt16BE(2, 10); // two additional records
  const serviceName = name(VIRB_SERVICE);
  const serviceOffset = 12; // the first name in the packet, used for compression below
  const instance = Buffer.concat([name('Dash Cam 67W', serviceOffset)]);

  const srvData = Buffer.alloc(6);
  srvData.writeUInt16BE(80, 4);
  const target = name('dashcam.local');

  return Buffer.concat([
    header,
    record(serviceName, 12, instance),
    record(instance, 33, Buffer.concat([srvData, target])),
    record(target, 1, Buffer.from([192, 168, 1, 20])),
  ]);
}

describe('mDNS', () => {
  it('builds a PTR query for the VIRB service', () => {
    const query = buildPtrQuery();
    expect(query.readUInt16BE(4)).toBe(1); // one question
    expect(query.subarray(12).toString('latin1')).toContain('_garmin-virb');
    expect(query.readUInt16BE(query.length - 4)).toBe(12); // PTR
  });

  it('parses records, following name compression', () => {
    expect(parseDnsResponse(cameraResponse())).toEqual([
      { name: VIRB_SERVICE, type: 12, data: `Dash Cam 67W.${VIRB_SERVICE}` },
      { name: `Dash Cam 67W.${VIRB_SERVICE}`, type: 33, data: 'dashcam.local:80' },
      { name: 'dashcam.local', type: 1, data: '192.168.1.20' },
    ]);
  });

  it('turns records into cameras', () => {
    expect(camerasFromRecords(parseDnsResponse(cameraResponse()))).toEqual([
      { name: 'Dash Cam 67W', address: '192.168.1.20', port: 80 },
    ]);
  });

  it('skips services without an address', () => {
    const records = parseDnsResponse(cameraResponse()).filter((r) => r.type !== 1);
    expect(camerasFromRecords(records)).toEqual([]);
  });
});
