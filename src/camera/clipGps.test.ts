import { beforeAll, describe, expect, it } from 'vitest';
import { clipWithGps, gpsRecord } from '../../tests/mp4';
import { bytesSource, formatSpeed, mapLink, positionAt, readGpsTrack, sketchRoute, type GpsPoint } from './clipGps';

const parseGpsTrack = (bytes: Uint8Array) => readGpsTrack(bytesSource(bytes));

// A made-up drive: 50 km/h heading east, a new fix every other second (the camera repeats the last one between).
const clip = clipWithGps([
  gpsRecord(48, 51.5, -0.12),
  gpsRecord(48, 51.5, -0.12),
  gpsRecord(50, 51.5, -0.1186),
  gpsRecord(50, 51.5, -0.1186),
  gpsRecord(53, 51.5, -0.1172),
]);

describe('parseGpsTrack', () => {
  it('reads speed and position for every second of the clip', async () => {
    const track = await parseGpsTrack(clip);
    expect(track).toHaveLength(5);
    expect(track.map((point) => point.time)).toEqual([0, 1, 2, 3, 4]);
    expect(track.map((point) => point.speedKmh)).toEqual([48, 48, 50, 50, 53]);
    expect(track[2]!.latitude).toBeCloseTo(51.5, 6);
    expect(track[2]!.longitude).toBeCloseTo(-0.1186, 6);
  });

  it('finds nothing in a file without a GPS track', async () => {
    expect(await parseGpsTrack(Uint8Array.from([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65]))).toEqual([]);
    expect(await parseGpsTrack(new Uint8Array(0))).toEqual([]);
  });

  it('reads only the index and the records, not the whole file', async () => {
    const read: Array<[number, number]> = [];
    const source = bytesSource(clip);
    await readGpsTrack({ length: source.length, read: (start, end) => (read.push([start, end]), source.read(start, end)) });
    const bytesRead = read.reduce((sum, [start, end]) => sum + end - start, 0);
    expect(bytesRead).toBeLessThan(clip.length);
  });

  it('skips records without a fix', async () => {
    expect(await parseGpsTrack(clipWithGps([gpsRecord(0, 0, 0), gpsRecord(30, 51.5, -0.12)]))).toHaveLength(1);
  });
});

describe('positionAt', () => {
  let track: GpsPoint[];
  beforeAll(async () => {
    track = await parseGpsTrack(clip);
  });

  it('moves smoothly between fixes rather than jumping every other second', () => {
    const halfway = positionAt(track, 1)!; // between the fixes at 0 s and 2 s
    expect(halfway.longitude).toBeCloseTo(-0.1193, 6);
    expect(halfway.speedKmh).toBe(48);
  });

  it('holds the first and last fix outside the track', () => {
    expect(positionAt(track, -1)!.longitude).toBeCloseTo(-0.12, 6);
    expect(positionAt(track, 99)!.longitude).toBeCloseTo(-0.1172, 6);
    expect(positionAt([], 3)).toBeUndefined();
  });
});

describe('formatSpeed', () => {
  it('uses miles in the UK and US, kilometres elsewhere', () => {
    expect(formatSpeed(80, 'en-GB')).toBe('50 mph');
    expect(formatSpeed(80, 'en-US')).toBe('50 mph');
    expect(formatSpeed(80, 'de-DE')).toBe('80 km/h');
  });
});

describe('sketchRoute', () => {
  it('draws the route north-up inside the box', async () => {
    const track = await parseGpsTrack(clip);
    const { points, project } = sketchRoute(track, 100, 60);
    const xs = points.split(' ').map((pair) => Number(pair.split(',')[0]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(100);
    // Heading east: the end is to the right of the start.
    expect(project(track.at(-1)!).x).toBeGreaterThan(project(track[0]!).x);
  });
});

describe('mapLink', () => {
  it('hands the spot to a map app in the app, or OpenStreetMap in a browser', () => {
    const spot = { latitude: 51.5, longitude: -0.12 };
    expect(mapLink(spot, true)).toBe('geo:51.500000,-0.120000?q=51.500000,-0.120000');
    expect(mapLink(spot, false)).toBe('https://www.openstreetmap.org/?mlat=51.500000&mlon=-0.120000#map=17/51.500000/-0.120000');
  });
});
