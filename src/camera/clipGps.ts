/**
 * GPS and speed recorded inside a clip.
 *
 * Garmin dash cams (Ambarella-based) put a text track in each MP4, and its
 * low-res preview, with one sample a second: the tag "PNDM" followed by
 * speed (km/h) and position in Garmin "semicircles". See docs/PROTOCOL.md,
 * "GPS in the clip". Everything here works on bytes already on the phone:
 * nothing is looked up online.
 */

export interface GpsPoint {
  /** Seconds from the start of the clip. */
  time: number;
  latitude: number;
  longitude: number;
  speedKmh: number;
}

const SEMICIRCLES_TO_DEGREES = 180 / 2 ** 31;
const PNDM = [0x50, 0x4e, 0x44, 0x4d];
/** u16 length, "PNDM", 4 unknown bytes, u16 speed, 2 flag bytes, i32 latitude, i32 longitude. */
const RECORD_BYTES = 22;

interface Box {
  type: string;
  /** Where the box's contents start (after its header) and end. */
  start: number;
  end: number;
}

/** Somewhere to read a file's bytes from: memory, or the phone's clip cache. */
export interface ByteSource {
  length: number;
  read(start: number, end: number): Promise<Uint8Array>;
}

export const bytesSource = (bytes: Uint8Array): ByteSource => ({
  length: bytes.length,
  read: async (start, end) => bytes.subarray(start, end),
});

/**
 * Every GPS record in an MP4 file, in time order; empty if it has none.
 * Reads only the index (`moov`) and the records themselves, so it's cheap
 * even on a 100 MB clip.
 */
export async function readGpsTrack(source: ByteSource): Promise<GpsPoint[]> {
  const moov = await findTopLevelBox(source, 'moov');
  if (!moov) return [];
  const bytes = await source.read(moov.start, moov.end);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const trak of childBoxes(view, 0, bytes.byteLength).filter((box) => box.type === 'trak')) {
    const mdia = child(view, trak, 'mdia');
    const handler = mdia && child(view, mdia, 'hdlr');
    // hdlr: version/flags, pre_defined, then the handler type.
    if (!mdia || !handler || fourCc(view, fullBoxBody(handler) + 4) !== 'text') continue;
    const points = await readTextTrack(view, mdia, source);
    if (points.length > 0) return points;
  }
  return [];
}

/** Walk the file's top-level boxes (ftyp, mdat, moov…) reading just their headers. */
async function findTopLevelBox(source: ByteSource, type: string): Promise<Box | undefined> {
  for (let offset = 0; offset + 8 <= source.length; ) {
    const header = await source.read(offset, Math.min(offset + 16, source.length));
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    let size = view.getUint32(0);
    let headerSize = 8;
    if (size === 1 && header.byteLength >= 16) {
      size = Number(view.getBigUint64(8));
      headerSize = 16;
    } else if (size === 0) {
      size = source.length - offset;
    }
    if (size < headerSize) return undefined;
    if (fourCc(view, 4) === type) return { type, start: offset + headerSize, end: Math.min(offset + size, source.length) };
    offset += size;
  }
  return undefined;
}

async function readTextTrack(view: DataView, mdia: Box, source: ByteSource): Promise<GpsPoint[]> {
  const mdhd = child(view, mdia, 'mdhd');
  const stbl = descend(view, mdia, ['minf', 'stbl']);
  if (!mdhd || !stbl) return [];
  // mdhd: version/flags, creation and modification times (32- or 64-bit), then the timescale.
  const timescale = view.getUint32(fullBoxBody(mdhd) + (view.getUint8(mdhd.start) === 1 ? 16 : 8));
  const offsets = sampleOffsets(view, stbl);
  const sizes = sampleSizes(view, stbl, offsets.length);
  const times = sampleTimes(view, stbl, offsets.length, timescale);

  const points: GpsPoint[] = [];
  for (const [i, offset] of offsets.entries()) {
    if (sizes[i]! < RECORD_BYTES || offset + RECORD_BYTES > source.length) continue;
    const sample = await source.read(offset, offset + RECORD_BYTES);
    const record = new DataView(sample.buffer, sample.byteOffset, sample.byteLength);
    if (!PNDM.every((byte, j) => record.getUint8(2 + j) === byte)) continue;
    points.push({
      time: times[i]!,
      speedKmh: record.getUint16(10),
      latitude: record.getInt32(14) * SEMICIRCLES_TO_DEGREES,
      longitude: record.getInt32(18) * SEMICIRCLES_TO_DEGREES,
    });
  }
  // A record of exactly 0,0 means no fix yet.
  return points.filter((point) => point.latitude !== 0 || point.longitude !== 0);
}

/** Where each sample is in the file. Text samples sit one per chunk on these cameras; stsc handles the rest. */
function sampleOffsets(view: DataView, stbl: Box): number[] {
  const stco = child(view, stbl, 'stco');
  const co64 = child(view, stbl, 'co64');
  const chunks: number[] = [];
  if (stco) {
    const body = fullBoxBody(stco);
    for (let i = 0, n = view.getUint32(body); i < n; i++) chunks.push(view.getUint32(body + 4 + 4 * i));
  } else if (co64) {
    const body = fullBoxBody(co64);
    for (let i = 0, n = view.getUint32(body); i < n; i++) chunks.push(Number(view.getBigUint64(body + 4 + 8 * i)));
  }
  const stsc = child(view, stbl, 'stsc');
  if (!stsc) return chunks;
  // Expand chunks to samples: each stsc entry says how many samples the chunks from `firstChunk` hold.
  const sizes = sampleSizes(view, stbl, Number.MAX_SAFE_INTEGER);
  const body = fullBoxBody(stsc);
  const entries = view.getUint32(body);
  const firstChunkOf = (e: number) => view.getUint32(body + 4 + 12 * e) - 1;
  const offsets: number[] = [];
  for (let e = 0; e < entries; e++) {
    const firstChunk = firstChunkOf(e);
    const perChunk = view.getUint32(body + 8 + 12 * e);
    const nextFirst = e + 1 < entries ? firstChunkOf(e + 1) : chunks.length;
    for (let chunk = firstChunk; chunk < nextFirst; chunk++) {
      let position = chunks[chunk]!;
      for (let s = 0; s < perChunk; s++) {
        offsets.push(position);
        position += sizes[offsets.length - 1] ?? 0;
      }
    }
  }
  return offsets;
}

function sampleSizes(view: DataView, stbl: Box, count: number): number[] {
  const stsz = child(view, stbl, 'stsz');
  if (!stsz) return [];
  const body = fullBoxBody(stsz);
  const fixed = view.getUint32(body);
  const n = Math.min(count, view.getUint32(body + 4));
  return Array.from({ length: n }, (_, i) => (fixed !== 0 ? fixed : view.getUint32(body + 8 + 4 * i)));
}

function sampleTimes(view: DataView, stbl: Box, count: number, timescale: number): number[] {
  const stts = child(view, stbl, 'stts');
  const times: number[] = [];
  if (!stts || timescale === 0) return Array.from({ length: count }, (_, i) => i);
  const body = fullBoxBody(stts);
  let ticks = 0;
  for (let e = 0, entries = view.getUint32(body); e < entries && times.length < count; e++) {
    const samples = view.getUint32(body + 4 + 8 * e);
    const delta = view.getUint32(body + 8 + 8 * e);
    for (let s = 0; s < samples && times.length < count; s++) {
      times.push(ticks / timescale);
      ticks += delta;
    }
  }
  return times;
}

function childBoxes(view: DataView, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  for (let offset = start; offset + 8 <= end; ) {
    let size = view.getUint32(offset);
    let header = 8;
    if (size === 1 && offset + 16 <= end) {
      size = Number(view.getBigUint64(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({ type: fourCc(view, offset + 4), start: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

/** Where a "full box" (hdlr, mdhd, stco…) has its fields: after its version and flags. */
const fullBoxBody = (box: Box): number => box.start + 4;

function child(view: DataView, parent: Box, type: string): Box | undefined {
  return childBoxes(view, parent.start, parent.end).find((box) => box.type === type);
}

function descend(view: DataView, from: Box, path: string[]): Box | undefined {
  return path.reduce<Box | undefined>((box, type) => box && child(view, box, type), from);
}

function fourCc(view: DataView, offset: number): string {
  return String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)));
}

/**
 * Where the car was at `time`, moving smoothly between fixes (the camera
 * repeats a position for a second or two until the next fix arrives).
 */
export function positionAt(track: GpsPoint[], time: number): GpsPoint | undefined {
  const fixes = track.filter((point, i) => i === 0 || point.latitude !== track[i - 1]!.latitude || point.longitude !== track[i - 1]!.longitude);
  if (fixes.length === 0) return undefined;
  const speed = [...track].reverse().find((point) => point.time <= time)?.speedKmh ?? track[0]!.speedKmh;
  const nextIndex = fixes.findIndex((point) => point.time > time);
  if (nextIndex === 0) return { ...fixes[0]!, time, speedKmh: speed };
  if (nextIndex === -1) return { ...fixes.at(-1)!, time, speedKmh: speed };
  const before = fixes[nextIndex - 1]!;
  const after = fixes[nextIndex]!;
  const t = (time - before.time) / (after.time - before.time);
  return {
    time,
    latitude: before.latitude + (after.latitude - before.latitude) * t,
    longitude: before.longitude + (after.longitude - before.longitude) * t,
    speedKmh: speed,
  };
}

/** "47 mph" or "75 km/h". The UK and US read road speeds in miles. */
export function formatSpeed(kmh: number, locale: string = navigator.language): string {
  return /^en-(GB|US)\b/i.test(locale) ? `${Math.round(kmh / 1.609344)} mph` : `${Math.round(kmh)} km/h`;
}

/**
 * Fit the track into a width × height box for drawing (north up, equal
 * scale both ways), returning the SVG polyline points and a function to
 * place any position on it.
 */
export function sketchRoute(track: GpsPoint[], width: number, height: number, padding = 6) {
  const latitudes = track.map((point) => point.latitude);
  const longitudes = track.map((point) => point.longitude);
  const midLatitude = ((Math.min(...latitudes) + Math.max(...latitudes)) / 2) * (Math.PI / 180);
  // Degrees of longitude are shorter than degrees of latitude away from the equator.
  const x = (longitude: number) => longitude * Math.cos(midLatitude);
  const minX = Math.min(...longitudes.map(x));
  const maxY = Math.max(...latitudes);
  const spanX = Math.max(...longitudes.map(x)) - minX;
  const spanY = maxY - Math.min(...latitudes);
  const scale = Math.min((width - 2 * padding) / (spanX || 1e-9), (height - 2 * padding) / (spanY || 1e-9));
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const project = (point: { latitude: number; longitude: number }) => ({
    x: offsetX + (x(point.longitude) - minX) * scale,
    y: offsetY + (maxY - point.latitude) * scale,
  });
  const points = track.map((point) => {
    const { x: px, y: py } = project(point);
    return `${px.toFixed(1)},${py.toFixed(1)}`;
  });
  return { points: points.join(' '), project };
}

/**
 * A link that opens the spot in a map app of the user's choosing (on
 * Android, a `geo:` link: Organic Maps, OsmAnd and others work offline), or
 * OpenStreetMap in a browser. Nothing is sent anywhere unless it's tapped.
 */
export function mapLink(point: { latitude: number; longitude: number }, inApp: boolean): string {
  const lat = point.latitude.toFixed(6);
  const lon = point.longitude.toFixed(6);
  return inApp
    ? `geo:${lat},${lon}?q=${lat},${lon}`
    : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}
