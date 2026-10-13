/**
 * Camera buttons over Bluetooth alone: no Wi-Fi join needed, so these take
 * about a second.
 *
 * Both are one-byte writes on the Audio & video service, encoded as the
 * app's converters do (libgecko.so):
 *   - Snapshot trigger (ABD23102) is a bool: 1 takes a photo.
 *   - Video recording trigger (ABD23103) packs `engage | parameter << 1`.
 *     The app's meaning of the 4-bit parameter isn't known; 0 with engage
 *     set is the plain "save the current clip". Unverified on a camera.
 */
import type { GattAccess } from './cameraWifi';
import { garminUuid } from './dashcamGatt';

export const AUDIO_VIDEO_SERVICE = garminUuid(0x3100);
export const SNAPSHOT_TRIGGER_CHARACTERISTIC = garminUuid(0x3102);
export const VIDEO_RECORDING_TRIGGER_CHARACTERISTIC = garminUuid(0x3103);

/** `engage | parameter << 1`, as the app's VideoRecordingTrigger converter builds it. */
export function encodeVideoRecordingTrigger(engage: boolean, parameter = 0): Uint8Array {
  return Uint8Array.of((engage ? 1 : 0) | ((parameter & 0x0f) << 1));
}

export function takePhoto(gatt: GattAccess): Promise<void> {
  return gatt.write(AUDIO_VIDEO_SERVICE, SNAPSHOT_TRIGGER_CHARACTERISTIC, Uint8Array.of(1));
}

export function saveCurrentClip(gatt: GattAccess): Promise<void> {
  return gatt.write(AUDIO_VIDEO_SERVICE, VIDEO_RECORDING_TRIGGER_CHARACTERISTIC, encodeVideoRecordingTrigger(true));
}
