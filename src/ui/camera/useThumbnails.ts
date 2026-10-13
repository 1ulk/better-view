/**
 * Load thumbnails for the media list in the background, two at a time,
 * newest first. Results are cached per camera, so refreshing the list
 * doesn't fetch them again.
 */
import { useEffect, useRef, useState } from 'react';
import type { VirbClient } from '../../camera/virbClient';
import type { CameraMediaItem } from '../../camera/virbProtocol';

const PARALLEL_REQUESTS = 2;

export function useThumbnails(client: VirbClient | undefined, media: CameraMediaItem[]): Record<string, string> {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const tried = useRef(new Set<string>());
  const currentClient = useRef(client);

  // A different camera means a fresh cache.
  useEffect(() => {
    currentClient.current = client;
    tried.current = new Set();
    setThumbnails({});
  }, [client]);

  useEffect(() => {
    if (!client) return;
    // A newer media list stops this round from starting more fetches; finished ones still count.
    let stopped = false;
    const queue = media.filter((item) => !item.thumbnailUrl && item.canQueryThumbnail && !tried.current.has(item.id));

    const worker = async () => {
      for (let item = queue.shift(); item && !stopped; item = queue.shift()) {
        const { id } = item;
        tried.current.add(id);
        const url = await client.thumbnail(item).catch(() => undefined);
        if (url && currentClient.current === client) setThumbnails((previous) => ({ ...previous, [id]: url }));
      }
    };
    for (let i = 0; i < PARALLEL_REQUESTS; i++) void worker();
    return () => {
      stopped = true;
    };
  }, [client, media]);

  return thumbnails;
}
