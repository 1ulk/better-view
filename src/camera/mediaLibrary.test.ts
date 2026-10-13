import { describe, expect, it } from 'vitest';
import {
  categoryLabel,
  driveOf,
  filterMedia,
  formatBytes,
  formatDuration,
  groupByDay,
  nextInDrive,
  olderThan,
  storageSummary,
  totalBytes,
} from './mediaLibrary';
import type { CameraMediaItem } from './virbProtocol';

const item = (name: string, kind: CameraMediaItem['kind'], date?: Date, favorite = false): CameraMediaItem => ({
  id: name,
  name,
  kind,
  url: name,
  date,
  favorite,
  canQueryThumbnail: false,
});

const now = new Date(2026, 9, 12, 18, 0);
const items = [
  item('a.MP4', 'video', new Date(2026, 9, 12, 9, 0), true),
  item('b.JPG', 'photo', new Date(2026, 9, 12, 8, 0)),
  item('c.MP4', 'video', new Date(2026, 9, 11, 22, 0)),
  item('d.MP4', 'video', new Date(2026, 9, 3, 7, 0)),
  item('e.MP4', 'video'),
];

describe('groupByDay', () => {
  it('labels today and yesterday, then full dates', () => {
    const days = groupByDay(items, now);
    const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    expect(days.map((day) => day.label)).toEqual(['Today', 'Yesterday', fullDate.format(items[3]!.date), 'Unknown date']);
    expect(days[0]!.items.map((entry) => entry.name)).toEqual(['a.MP4', 'b.JPG']);
  });
});

describe('filterMedia', () => {
  it('splits videos into events and loop recordings', () => {
    expect(filterMedia(items, 'events').map((entry) => entry.name)).toEqual(['a.MP4']);
    const parked = { ...items[2]!, favorite: true, subtype: 'parking' };
    expect(filterMedia([parked], 'parking')).toEqual([parked]);
    expect(filterMedia([parked], 'events')).toEqual([]);
    expect(filterMedia(items, 'loop').map((entry) => entry.name)).toEqual(['c.MP4', 'd.MP4', 'e.MP4']);
    expect(filterMedia(items, 'photo').map((entry) => entry.name)).toEqual(['b.JPG']);
    expect(filterMedia(items, 'all')).toHaveLength(5);
  });
});

describe('formatting', () => {
  it('formats durations', () => {
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(3725)).toBe('1:02:05');
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1_800_000)).toBe('1.8 MB');
    expect(formatBytes(112_000_000)).toBe('112 MB');
    expect(formatBytes(21_474_836_480)).toBe('21 GB');
  });
});

describe('drives', () => {
  const clip = (name: string, driveId: number, clipIndex: number, subtype = 'unsaved'): CameraMediaItem => ({
    ...item(name, 'video'),
    driveId,
    clipIndex,
    subtype,
    sizeBytes: 100,
  });
  const clips = [clip('c', 7, 2), clip('a', 7, 0), clip('x', 8, 0), clip('b', 7, 1), clip('s', 7, 0, 'saved')];

  it('collects a drive in recording order, keeping categories apart', () => {
    expect(driveOf(clips, clips[0]!).map((entry) => entry.name)).toEqual(['a', 'b', 'c']);
    expect(driveOf(clips, clips[4]!).map((entry) => entry.name)).toEqual(['s']);
  });

  it('finds the next clip, and nothing after the last one', () => {
    expect(nextInDrive(clips, clips[1]!)?.name).toBe('b');
    expect(nextInDrive(clips, clips[0]!)).toBeUndefined();
  });

  it('totals sizes', () => {
    expect(totalBytes(clips)).toBe(500);
  });
});

describe('labels and storage', () => {
  it('labels kept footage only', () => {
    expect(categoryLabel({ ...item('a', 'video'), subtype: 'incident' })).toBe('Incident');
    expect(categoryLabel({ ...item('a', 'video'), subtype: 'unsaved' })).toBeUndefined();
  });

  it('picks items older than a number of months, leaving undated ones alone', () => {
    const now = new Date(2026, 9, 13);
    const items = [
      item('new', 'video', new Date(2026, 8, 20)),
      item('edge', 'video', new Date(2026, 6, 13)),
      item('old', 'video', new Date(2026, 6, 12)),
      item('undated', 'video'),
    ];
    expect(olderThan(items, 3, now).map((each) => each.name)).toEqual(['old']);
    expect(olderThan(items, 1, now).map((each) => each.name)).toEqual(['edge', 'old']);
  });

  it('picks out the clips cached on the phone', () => {
    const items = [{ ...item('a', 'video'), onPhone: true }, item('b', 'video'), item('c', 'photo')];
    expect(filterMedia(items, 'phone').map((each) => each.name)).toEqual(['a']);
  });

  it('flags a card under 10% free', () => {
    // Synthetic example with less than 10% free.
    expect(storageSummary({ totalBytes: 16_000_000_000, availableBytes: 1_000_000_000 })).toMatchObject({ low: true });
    expect(storageSummary({ totalBytes: 100, availableBytes: 50 })).toMatchObject({ low: false, usedFraction: 0.5 });
    expect(storageSummary(undefined)).toBeUndefined();
  });
});
