/**
 * Play clips through the app's cache (Android app only). The native side,
 * android/app/src/main/java/app/betterview/dash/clipcache/, runs a small
 * server on the phone that copies each clip from the camera once, fetching
 * what the player needs first, and plays it from the phone; replays and
 * "Save to phone" then come from that copy.
 */
import { registerPlugin } from '@capacitor/core';
import type { ByteSource } from '../camera/clipGps';
import type { CameraMediaItem } from '../camera/virbProtocol';
import { isNativeApp } from './nativeApp';

export interface ClipProgress {
  bytes: number;
  complete: boolean;
}

export interface ClipServerInfo {
  port: number;
  token: string;
}

interface ClipCachePlugin {
  server(): Promise<ClipServerInfo>;
  prefetch(options: { url: string; length: number }): Promise<ClipProgress>;
  progress(options: { url: string; length: number }): Promise<ClipProgress>;
  forget(options: { url: string; length: number }): Promise<void>;
  cached(options: { clips: Array<{ url: string; length: number }> }): Promise<{ urls: string[] }>;
}

const ClipCache = registerPlugin<ClipCachePlugin>('ClipCache');

let server: Promise<ClipServerInfo | undefined> | undefined;

/** The local server's address and per-process token, starting it on first use. */
export function clipServerInfo(): Promise<ClipServerInfo | undefined> {
  server ??= isNativeApp() ? ClipCache.server().catch(() => undefined) : Promise.resolve(undefined);
  return server;
}

/**
 * Where the player should load `item` from: the authenticated local server
 * when there is one and we know the clip's real size, otherwise the camera.
 */
export function playbackUrl(item: CameraMediaItem, server: ClipServerInfo | undefined): string {
  if (server === undefined || item.kind !== 'video' || !item.sizeBytes) return item.url;
  return `http://127.0.0.1:${server.port}/clip?url=${encodeURIComponent(item.url)}&length=${item.sizeBytes}&token=${encodeURIComponent(server.token)}`;
}

/** Whether the app can copy `item`'s full-quality file to the phone (needs the app and the clip's real size). */
export const canCache = (item: CameraMediaItem): boolean => isNativeApp() && item.kind === 'video' && !!item.sizeBytes;

/** Start copying the full-quality clip to the phone in the background. */
export function prefetchClip(item: CameraMediaItem): Promise<ClipProgress> {
  return ClipCache.prefetch({ url: item.url, length: item.sizeBytes! });
}

export function clipProgress(item: CameraMediaItem): Promise<ClipProgress> {
  return ClipCache.progress({ url: item.url, length: item.sizeBytes! });
}

/** Which of `items` are wholly on the phone, so they play with no camera. */
export async function clipsOnPhone(items: CameraMediaItem[]): Promise<Set<string>> {
  const clips = items.filter(canCache).map((item) => ({ url: item.url, length: item.sizeBytes! }));
  if (clips.length === 0) return new Set();
  const { urls } = await ClipCache.cached({ clips }).catch(() => ({ urls: [] as string[] }));
  return new Set(urls);
}

/**
 * Read a clip that's on the phone through the local server. Uses the
 * WebView's own fetch (Capacitor replaces `fetch` with one that sends
 * everything through native code as text).
 */
export function phoneCopy(item: CameraMediaItem, server: ClipServerInfo): ByteSource {
  const url = playbackUrl(item, server);
  const webFetch = (window as unknown as { CapacitorWebFetch?: typeof fetch }).CapacitorWebFetch ?? fetch;
  return {
    length: item.sizeBytes!,
    read: async (start, end) => {
      const response = await webFetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** Drop the phone's copies (and stop their downloads), so the camera will delete the files. */
export async function forgetClips(items: CameraMediaItem[]): Promise<void> {
  if (!isNativeApp()) return;
  await Promise.all(
    items.filter(canCache).map((item) => ClipCache.forget({ url: item.url, length: item.sizeBytes! }).catch(() => undefined)),
  );
}
