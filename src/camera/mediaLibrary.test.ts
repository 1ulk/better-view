import { describe, expect, it } from 'vitest';
import { filterMedia, formatBytes, formatDuration, groupByDay } from './mediaLibrary';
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
