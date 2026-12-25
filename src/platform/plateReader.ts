/**
 * Read the number plates in a clip, on the phone (Android app only). The
 * native side is android/.../PlateReaderPlugin.java and the :plates module;
 * see docs/PLATES.md.
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { CameraMediaItem } from '../camera/virbProtocol';
import type { PlateFound } from '../camera/plateStore';
import { canCache } from './clipCache';
import { throwIfCancelled } from '../util/async';

export type PlateProgress = { stage: 'download' | 'reading'; fraction: number };

interface PlateReaderPlugin {
  read(options: { url: string; length: number }): Promise<{ plates: PlateFound[] }>;
  cancel(): Promise<void>;
  addListener(event: 'progress', listener: (progress: PlateProgress) => void): Promise<PluginListenerHandle>;
}

const PlateReader = registerPlugin<PlateReaderPlugin>('PlateReader');

/** Plate reading needs the app and the clip's full-quality file (fetched first if it isn't on the phone). */
export const canReadPlates = (item: CameraMediaItem): boolean => canCache(item);

export async function readPlates(
  item: CameraMediaItem,
  onProgress: (progress: PlateProgress) => void,
  signal: AbortSignal,
): Promise<PlateFound[]> {
  throwIfCancelled(signal);
  const listener = await PlateReader.addListener('progress', onProgress);
  const cancel = () => void PlateReader.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    throwIfCancelled(signal);
    const { plates } = await PlateReader.read({ url: item.url, length: item.sizeBytes! });
    throwIfCancelled(signal);
    return plates;
  } finally {
    signal.removeEventListener('abort', cancel);
    await listener.remove();
  }
}
