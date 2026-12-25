/**
 * What the camera had on it last time, shown on the connect screen
 * ("Front, yesterday 18:04 · 3 events, 412 clips") before reconnecting.
 * Kept in localStorage; any storage problem just means no summary.
 */
import { filterMedia } from './mediaLibrary';
import type { CameraInfo, CameraMediaItem } from './virbProtocol';

const KEY = 'betterviewdash.lastVisit';

export interface LastVisit {
  model: string;
  at: Date;
  events: number;
  clips: number;
}

export function rememberVisit(camera: CameraInfo, media: CameraMediaItem[], at: Date = new Date()): void {
  const visit = {
    model: camera.model,
    at: at.toISOString(),
    events: filterMedia(media, 'events').length,
    clips: media.filter((item) => item.kind === 'video').length,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(visit));
  } catch {
    // Not worth failing a connection over.
  }
}

export function lastVisit(): LastVisit | undefined {
  try {
    const stored = localStorage.getItem(KEY);
    if (!stored) return undefined;
    const visit = JSON.parse(stored) as Omit<LastVisit, 'at'> & { at: string };
    return { ...visit, at: new Date(visit.at) };
  } catch {
    return undefined;
  }
}
