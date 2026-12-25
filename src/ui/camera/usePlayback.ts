/**
 * What the viewer's video player plays, aiming to start every clip at once.
 *
 * The camera's Wi-Fi delivers a full-quality clip at about the speed it plays
 * (~2 MB/s against ~1.9 MB/s), so streaming it straight away means waiting
 * and stalling. Instead, in the app:
 *
 *   1. play the camera's low-res preview, which starts in a fraction of a second;
 *   2. meanwhile copy the full-quality file to the phone (the clip cache);
 *   3. once it's all there, switch to it where the preview had got to.
 *
 * A clip already on the phone plays in full quality straight away, camera or
 * not. Without a preview (or if it won't play) the full file plays through
 * the cache straight away. In the browser and demo, the clip's own URL is used.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { canCache, clipProgress, clipServerInfo, playbackUrl, prefetchClip, type ClipServerInfo } from '../../platform/clipCache';
import { isNativeApp } from '../../platform/nativeApp';

export type PlaybackQuality = 'preview' | 'full';

export interface Playback {
  /** Undefined while the clip server is starting (a moment, in the app). */
  src?: string;
  quality: PlaybackQuality;
  /** How much of the full-quality file is on the phone, 0–1, while playing the preview. */
  fullFraction?: number;
  /** The player couldn't play `src`; returns false if there's nothing else to try. */
  onError(): boolean;
}

const PROGRESS_POLL_MS = 1000;

export function usePlayback(item: CameraMediaItem, isDemo: boolean, video: RefObject<HTMLVideoElement | null>): Playback {
  const cached = !isDemo && canCache(item);
  const [quality, setQuality] = useState<PlaybackQuality>(cached && item.previewUrl && !item.onPhone ? 'preview' : 'full');
  const [server, setServer] = useState<ClipServerInfo | undefined | 'starting'>(isNativeApp() ? 'starting' : undefined);
  const [fullFraction, setFullFraction] = useState<number>();
  /** Where to carry on from after switching to the full-quality file. */
  const resume = useRef<{ time: number; playing: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    void clipServerInfo().then((resolved) => current && setServer(resolved));
    return () => {
      current = false;
    };
  }, []);

  const switchToFull = useCallback(() => {
    const player = video.current;
    if (player) resume.current = { time: player.currentTime, playing: !player.paused };
    setQuality('full');
  }, [video]);

  // While the preview plays, copy the full clip and switch over once it's all here.
  useEffect(() => {
    if (!cached || quality !== 'preview') return;
    let stopped = false;
    const check = (progress: { bytes: number; complete: boolean }) => {
      if (stopped) return;
      setFullFraction(progress.bytes / item.sizeBytes!);
      if (progress.complete) switchToFull();
    };
    void prefetchClip(item).then(check, () => undefined);
    const timer = setInterval(() => void clipProgress(item).then(check, () => undefined), PROGRESS_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [cached, item, quality, switchToFull]);

  // After switching, pick up where the preview was.
  useEffect(() => {
    const player = video.current;
    const from = resume.current;
    if (!player || !from || quality !== 'full') return;
    const carryOn = () => {
      player.currentTime = from.time;
      if (from.playing) void player.play().catch(() => undefined);
      resume.current = null;
    };
    player.addEventListener('loadedmetadata', carryOn, { once: true });
    return () => player.removeEventListener('loadedmetadata', carryOn);
  }, [quality, video]);

  const onError = useCallback(() => {
    if (quality !== 'preview') return false;
    switchToFull(); // no preview for this clip after all
    return true;
  }, [quality, switchToFull]);

  if (server === 'starting') return { quality, onError };
  const src = quality === 'preview' ? item.previewUrl : cached ? playbackUrl(item, server) : item.url;
  return { src, quality, fullFraction: quality === 'preview' ? fullFraction : undefined, onError };
}
