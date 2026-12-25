/**
 * The last media list seen for each camera, so the footage grid can appear
 * the moment the camera answers, and can be browsed with no camera at all.
 * Kept in localStorage; any storage problem just means no cached list.
 */
import { lastVisit } from './lastVisit';
import type { CameraInfo, CameraMediaItem } from './virbProtocol';

const PREFIX = 'betterviewdash.mediaList.';

const keyFor = (camera: CameraInfo) => PREFIX + (camera.deviceId ?? camera.model);

type StoredItem = Omit<CameraMediaItem, 'date' | 'thumbnailUrl'> & { date?: string };

interface StoredList {
  camera: CameraInfo;
  savedAt: string;
  items: StoredItem[];
}

export interface SavedList {
  camera: CameraInfo;
  savedAt: Date;
  items: CameraMediaItem[];
}

export function saveMediaList(camera: CameraInfo, items: CameraMediaItem[], savedAt: Date = new Date()): void {
  // Thumbnails live in their own cache; data URLs would bloat this one.
  const stored: StoredList = {
    camera,
    savedAt: savedAt.toISOString(),
    items: items.map(({ date, thumbnailUrl: _thumbnail, ...rest }) => ({ ...rest, date: date?.toISOString() })),
  };
  try {
    localStorage.setItem(keyFor(camera), JSON.stringify(stored));
  } catch {
    // Full or unavailable storage: next connect just waits for the camera.
  }
}

export function loadMediaList(camera: CameraInfo): CameraMediaItem[] | undefined {
  return readList(keyFor(camera))?.items;
}

/** Every camera with a list on this phone, most recently seen first. */
export function savedLists(): SavedList[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .map(readList)
      .filter((list): list is SavedList => list !== undefined)
      .sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime());
  } catch {
    return [];
  }
}

function readList(key: string): SavedList | undefined {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return undefined;
    const parsed = JSON.parse(stored) as StoredList | StoredItem[];
    // Lists saved by earlier versions were a bare array; borrow what the last visit recorded.
    const visit = lastVisit();
    const list: StoredList = Array.isArray(parsed)
      ? {
          camera: { model: visit?.model ?? 'Dash cam', deviceId: key.slice(PREFIX.length) },
          savedAt: (visit?.at ?? new Date(0)).toISOString(),
          items: parsed,
        }
      : parsed;
    return {
      camera: list.camera,
      savedAt: new Date(list.savedAt),
      items: list.items.map(({ date, ...rest }) => ({ ...rest, date: date ? new Date(date) : undefined })),
    };
  } catch {
    return undefined;
  }
}
