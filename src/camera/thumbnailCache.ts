/**
 * Thumbnails kept on the phone between connections, so the footage grid is
 * filled instantly next time instead of asking the camera for each image again.
 *
 * Stored in IndexedDB, keyed by the clip's URL plus its date (the camera
 * reuses file names once it wraps around). Any storage failure just means a
 * cache miss.
 */
import type { CameraMediaItem } from './virbProtocol';

const DATABASE = 'betterviewdash';
const STORE = 'thumbnails';

let database: Promise<IDBDatabase | null> | undefined;

function open(): Promise<IDBDatabase | null> {
  database ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return database;
}

export function thumbnailKey(item: CameraMediaItem): string {
  return `${item.url}@${item.date?.getTime() ?? ''}`;
}

export async function cachedThumbnail(item: CameraMediaItem): Promise<string | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    const request = db.transaction(STORE).objectStore(STORE).get(thumbnailKey(item));
    request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : undefined);
    request.onerror = () => resolve(undefined);
  });
}

export async function cacheThumbnail(item: CameraMediaItem, url: string): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put(url, thumbnailKey(item));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
  });
}
