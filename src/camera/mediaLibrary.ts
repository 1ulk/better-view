/** Presentation helpers for the media browser: filtering, grouping and formatting. */
import type { CameraMediaItem, CameraStatus, MediaKind } from './virbProtocol';

/**
 * Dash cams keep events (saved clips, incidents) and parking-mode clips until
 * deleted; loop recordings get overwritten when the card fills.
 */
export type MediaFilter = 'all' | 'events' | 'parking' | 'loop' | 'photo' | 'phone';

export function filterMedia(items: CameraMediaItem[], filter: MediaFilter): CameraMediaItem[] {
  switch (filter) {
    case 'all':
      return items;
    case 'events':
      return items.filter((item) => item.kind === 'video' && item.favorite && item.subtype !== 'parking');
    case 'parking':
      return items.filter((item) => item.kind === 'video' && item.subtype === 'parking');
    case 'loop':
      return items.filter((item) => item.kind === 'video' && !item.favorite);
    case 'photo':
      return items.filter((item) => item.kind === ('photo' satisfies MediaKind));
    case 'phone':
      return items.filter((item) => item.onPhone);
  }
}

export interface MediaDay {
  key: string;
  label: string;
  items: CameraMediaItem[];
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Group (already sorted) items by calendar day: "Today", "Yesterday", then dates. */
export function groupByDay(items: CameraMediaItem[], now: Date = new Date()): MediaDay[] {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const labels = new Map([
    [dayKey(now), 'Today'],
    [dayKey(yesterday), 'Yesterday'],
  ]);
  const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const days = new Map<string, MediaDay>();
  for (const item of items) {
    const key = item.date ? dayKey(item.date) : 'undated';
    if (!days.has(key)) {
      const label = item.date ? (labels.get(key) ?? longDate.format(item.date)) : 'Unknown date';
      days.set(key, { key, label, items: [] });
    }
    days.get(key)!.items.push(item);
  }
  return [...days.values()];
}

/** 75 → "1:15", 3725 → "1:02:05". */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** 112000000 → "112 MB". */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** A short label for the camera's category, shown on tiles. Loop recordings and photos get none. */
export function categoryLabel(item: CameraMediaItem): string | undefined {
  switch (item.subtype) {
    case 'incident':
      return 'Incident';
    case 'parking':
      return 'Parking';
    case 'saved':
      return 'Saved';
    default:
      // Older firmware only flags kept clips as favourites.
      return item.kind === 'video' && item.favorite ? 'Saved' : undefined;
  }
}

/** Every clip of the drive `item` belongs to, in recording order. */
export function driveOf(items: CameraMediaItem[], item: CameraMediaItem): CameraMediaItem[] {
  if (item.kind !== 'video' || item.driveId === undefined) return [item];
  return items
    .filter((other) => other.kind === 'video' && other.driveId === item.driveId && other.subtype === item.subtype)
    .sort((a, b) => (a.clipIndex ?? 0) - (b.clipIndex ?? 0));
}

/** The clip recorded straight after `item` in the same drive, if any. */
export function nextInDrive(items: CameraMediaItem[], item: CameraMediaItem): CameraMediaItem | undefined {
  const drive = driveOf(items, item);
  return drive[drive.findIndex((clip) => clip.id === item.id) + 1];
}

/** Items recorded more than `months` calendar months before `now`. Undated items are never included. */
export function olderThan(items: CameraMediaItem[], months: number, now: Date = new Date()): CameraMediaItem[] {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - months);
  return items.filter((item) => item.date !== undefined && item.date < cutoff);
}

export function totalBytes(items: CameraMediaItem[]): number {
  return items.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0);
}

/** Below this much free space, the camera is overwriting loop recordings almost immediately. */
const LOW_SPACE_FRACTION = 0.1;

export interface StorageSummary {
  usedFraction: number;
  availableBytes: number;
  totalBytes: number;
  low: boolean;
}

export function storageSummary(status: CameraStatus | undefined): StorageSummary | undefined {
  if (!status?.totalBytes || status.availableBytes === undefined) return undefined;
  const usedFraction = 1 - status.availableBytes / status.totalBytes;
  return {
    usedFraction,
    availableBytes: status.availableBytes,
    totalBytes: status.totalBytes,
    low: status.availableBytes / status.totalBytes < LOW_SPACE_FRACTION,
  };
}
