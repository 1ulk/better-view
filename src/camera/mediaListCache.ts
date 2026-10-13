/**
 * The last media list seen for each camera, so the footage grid can appear
 * the moment the camera answers, before the fresh list has arrived.
 * Kept in localStorage; any storage problem just means no cached list.
 */
import type { CameraInfo, CameraMediaItem } from './virbProtocol';

const PREFIX = 'dashcam.mediaList.';

const keyFor = (camera: CameraInfo) => PREFIX + (camera.deviceId ?? camera.model);

type StoredItem = Omit<CameraMediaItem, 'date' | 'thumbnailUrl'> & { date?: string };

export function saveMediaList(camera: CameraInfo, items: CameraMediaItem[]): void {
  // Thumbnails live in their own cache; data URLs would bloat this one.
  const stored: StoredItem[] = items.map(({ date, thumbnailUrl: _thumbnail, ...rest }) => ({ ...rest, date: date?.toISOString() }));
  try {
    localStorage.setItem(keyFor(camera), JSON.stringify(stored));
  } catch {
    // Full or unavailable storage: next connect just waits for the camera.
  }
}

export function loadMediaList(camera: CameraInfo): CameraMediaItem[] | undefined {
  try {
    const stored = localStorage.getItem(keyFor(camera));
    if (!stored) return undefined;
    return (JSON.parse(stored) as StoredItem[]).map(({ date, ...rest }) => ({ ...rest, date: date ? new Date(date) : undefined }));
  } catch {
    return undefined;
  }
}
