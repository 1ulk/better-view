/**
 * Load thumbnails for the media list in the background, newest first.
 *
 * Cached thumbnails (from earlier connections) appear immediately; the rest
 * are asked of the camera a few at a time. With no camera (`client`
 * undefined, browsing offline) only cached ones show. Loading pauses while
 * `paused` is set, so a playing video gets the camera's full Wi-Fi bandwidth.
 */
import { useEffect, useRef, useState } from 'react';
import { cachedThumbnail, cacheThumbnail } from '../../camera/thumbnailCache';
import type { VirbClient } from '../../camera/virbClient';
import type { CameraMediaItem } from '../../camera/virbProtocol';

const PARALLEL_REQUESTS = 3;

export function useThumbnails(
  client: VirbClient | undefined,
  media: CameraMediaItem[],
  paused = false,
): Record<string, string> {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const tried = useRef(new Set<string>());
  const currentClient = useRef(client);

  // A different camera means a fresh set.
  useEffect(() => {
    currentClient.current = client;
    tried.current = new Set();
    setThumbnails({});
  }, [client]);

  useEffect(() => {
    if (paused) return;
    // A newer list, or pausing, stops this round from starting more fetches; finished ones still count.
    let stopped = false;
    const queue = media.filter((item) => !item.thumbnailUrl && item.canQueryThumbnail && !tried.current.has(item.id));
    const show = (id: string, url: string) => {
      if (currentClient.current === client) setThumbnails((previous) => ({ ...previous, [id]: url }));
    };

    const worker = async () => {
      for (let item = queue.shift(); item && !stopped; item = queue.shift()) {
        const current = item;
        tried.current.add(current.id);
        const cached = await cachedThumbnail(current);
        if (cached) {
          show(current.id, cached);
          continue;
        }
        if (!client) continue; // offline: only what's cached on the phone
        const url = await client.thumbnail(current).catch(() => undefined);
        if (!url) {
          tried.current.delete(current.id); // try again next round
          continue;
        }
        show(current.id, url);
        void cacheThumbnail(current, url);
      }
    };
    for (let i = 0; i < PARALLEL_REQUESTS; i++) void worker();
    return () => {
      stopped = true;
    };
  }, [client, media, paused]);

  return thumbnails;
}
