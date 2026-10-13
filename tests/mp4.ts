/** Build tiny MP4 files in tests, shaped like a dash cam clip's GPS track. */

const fourCc = (type: string) => [...type].map((char) => char.charCodeAt(0));
const u16 = (value: number) => [(value >>> 8) & 0xff, value & 0xff];
const u32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

export function box(type: string, ...contents: number[][]): number[] {
  const body = contents.flat();
  return [...u32(8 + body.length), ...fourCc(type), ...body];
}

/** A box with a version/flags word before its fields. */
const fullBox = (type: string, ...fields: number[][]) => box(type, u32(0), ...fields);

const SEMICIRCLES_PER_DEGREE = 2 ** 31 / 180;

/** One GPS record as the camera writes it: length, "PNDM", 4 unknown bytes, speed, flags, latitude, longitude. */
export function gpsRecord(speedKmh: number, latitude: number, longitude: number): number[] {
  const semicircles = (degrees: number) => u32(Math.round(degrees * SEMICIRCLES_PER_DEGREE) >>> 0);
  return [...u16(20), ...fourCc('PNDM'), ...u32(0), ...u16(speedKmh), 1, 0, ...semicircles(latitude), ...semicircles(longitude)];
}

/**
 * A clip whose media data holds `records` (one a second) between filler,
 * with a video track first and the GPS text track after it, index at the end.
 */
export function clipWithGps(records: number[][]): Uint8Array {
  const ftyp = box('ftyp', fourCc('avc1'), u32(0));
  const filler = Array<number>(37).fill(0xaa); // stands in for video frames between records
  const mdatStart = ftyp.length + 8;
  const offsets: number[] = [];
  const media: number[] = [];
  for (const record of records) {
    media.push(...filler);
    offsets.push(mdatStart + media.length);
    media.push(...record);
  }
  const handler = (type: string) => fullBox('hdlr', u32(0), fourCc(type), u32(0), u32(0), u32(0), [0]);
  const videoTrak = box('trak', box('mdia', fullBox('mdhd', u32(0), u32(0), u32(90000), u32(0), u32(0)), handler('vide')));
  const textTrak = box(
    'trak',
    box(
      'mdia',
      fullBox('mdhd', u32(0), u32(0), u32(1000), u32(records.length * 1000), u32(0)),
      handler('text'),
      box(
        'minf',
        box(
          'stbl',
          fullBox('stts', u32(1), u32(records.length), u32(1000)),
          fullBox('stsc', u32(1), u32(1), u32(1), u32(1)),
          fullBox('stsz', u32(0), u32(records.length), ...records.map((record) => u32(record.length))),
          fullBox('stco', u32(records.length), ...offsets.map(u32)),
        ),
      ),
    ),
  );
  return Uint8Array.from([...ftyp, ...box('mdat', media), ...box('moov', videoTrak, textTrak)]);
}
