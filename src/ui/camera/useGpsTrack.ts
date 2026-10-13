/**
 * The GPS track of the clip being viewed, read from the clip itself on the
 * phone: speed and position never leave the device.
 *
 * From the phone's own copy when the clip is cached (no camera needed, so it
 * works offline); otherwise from the camera's low-res preview, a few MB that
 * arrive in seconds, fetched just after playback starts so it doesn't slow
 * the start. The demo makes one up.
 */
import { useEffect, useState } from 'react';
import { bytesSource, readGpsTrack, type GpsPoint } from '../../camera/clipGps';
import { demoGpsTrack } from '../../camera/simulatedCamera';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { clipServerPort, phoneCopy } from '../../platform/clipCache';
import { fetchBytes } from '../../platform/fetchBytes';
import { isNativeApp } from '../../platform/nativeApp';

/** Let the player get going before asking the camera for anything else. */
const START_DELAY_MS = 1500;

export function useGpsTrack(item: CameraMediaItem, isDemo: boolean): GpsPoint[] | undefined {
  const [track, setTrack] = useState<GpsPoint[]>();

  useEffect(() => {
    if (item.kind !== 'video') return;
    if (isDemo) {
      setTrack(demoGpsTrack(item));
      return;
    }
    if (!isNativeApp()) return;
    let current = true;
    const load = async () => {
      if (item.onPhone) {
        const port = await clipServerPort();
        if (port !== undefined) return readGpsTrack(phoneCopy(item, port));
      }
      if (item.previewUrl) return readGpsTrack(bytesSource(await fetchBytes(item.previewUrl)));
      return undefined;
    };
    const timer = setTimeout(
      () => void load().then((points) => current && points && setTrack(points), () => undefined),
      item.onPhone ? 0 : START_DELAY_MS,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [item, isDemo]);

  return track;
}
