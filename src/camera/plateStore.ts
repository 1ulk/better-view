/**
 * Plates read from a clip, kept with that clip on the phone and nowhere
 * else: no list across clips, nothing sent anywhere, and deleted when the
 * clip is deleted or the user removes them.
 */
import type { CameraMediaItem } from './virbProtocol';

/** One plate seen in a clip (see PlateResult.java). */
export interface PlateFound {
  /** "AB12CDE" */
  text: string;
  /** "AB12 CDE" */
  display: string;
  /** 0–1 */
  confidence: number;
  /** "United Kingdom", … */
  region: string;
  firstSeen: number;
  lastSeen: number;
  /** When it was clearest, seconds into the clip. */
  bestTime: number;
  sightings: number;
  colour?: string;
  /** A JPEG data URL of the plate and a little around it. */
  picture: string;
  /** Where the plate was at `bestTime`, as fractions of the frame: x1, y1, x2, y2. */
  box: [number, number, number, number];
}

export interface ClipPlates {
  readAt: Date;
  plates: PlateFound[];
}

const PREFIX = 'betterviewdash.plates.';
/** The camera reuses file names, so the size is part of the key. */
const keyFor = (item: CameraMediaItem) => `${PREFIX}${item.url}#${item.sizeBytes ?? ''}`;

/** Below this, a reading is shown as a best guess rather than an answer. */
export const CLEAR_READING = 0.6;

export function savePlates(item: CameraMediaItem, plates: PlateFound[], readAt: Date = new Date()): void {
  try {
    localStorage.setItem(keyFor(item), JSON.stringify({ readAt: readAt.toISOString(), plates }));
  } catch {
    // Storage full: the results are still shown, just not kept.
  }
}

export function loadPlates(item: CameraMediaItem): ClipPlates | undefined {
  try {
    const stored = localStorage.getItem(keyFor(item));
    if (!stored) return undefined;
    const parsed = JSON.parse(stored) as { readAt: string; plates: PlateFound[] };
    return { readAt: new Date(parsed.readAt), plates: parsed.plates };
  } catch {
    return undefined;
  }
}

export function forgetPlates(items: CameraMediaItem[]): void {
  try {
    for (const item of items) localStorage.removeItem(keyFor(item));
  } catch {
    // Nothing stored, nothing to forget.
  }
}
