/**
 * Save camera footage to the phone's gallery and share it (Android app only).
 * The native side is android/app/src/main/java/app/betterview/dash/MediaSaverPlugin.java.
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { CameraMediaItem } from '../camera/virbProtocol';

interface MediaSaverPlugin {
  /** `length` (a clip's real size) lets the native side save from its clip cache. */
  save(options: { url: string; fileName: string; mimeType: string; length?: number }): Promise<{ uri: string }>;
  share(options: { uri: string; mimeType: string }): Promise<void>;
  addListener(
    event: 'progress',
    listener: (progress: { url: string; bytes: number; total: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const MediaSaver = registerPlugin<MediaSaverPlugin>('MediaSaver');

export function mimeTypeFor(item: CameraMediaItem): string {
  if (item.kind === 'video') return 'video/mp4';
  return /\.png$/i.test(item.name) ? 'image/png' : 'image/jpeg';
}

export interface SavedMedia {
  uri: string;
  mimeType: string;
}

/** Download `item` into the gallery; `onProgress` gets 0–1. */
export async function saveToPhone(item: CameraMediaItem, onProgress: (fraction: number) => void): Promise<SavedMedia> {
  const mimeType = mimeTypeFor(item);
  const listener = await MediaSaver.addListener('progress', ({ url, bytes, total }) => {
    if (url === item.url) onProgress(total > 0 ? bytes / total : 0);
  });
  try {
    const length = item.kind === 'video' ? item.sizeBytes : undefined;
    const { uri } = await MediaSaver.save({ url: item.url, fileName: item.name, mimeType, length });
    return { uri, mimeType };
  } finally {
    await listener.remove();
  }
}

export function shareSaved(saved: SavedMedia): Promise<void> {
  return MediaSaver.share(saved);
}
