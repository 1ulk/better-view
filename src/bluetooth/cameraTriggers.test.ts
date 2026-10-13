import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_VIDEO_SERVICE,
  encodeVideoRecordingTrigger,
  saveCurrentClip,
  SNAPSHOT_TRIGGER_CHARACTERISTIC,
  takePhoto,
  VIDEO_RECORDING_TRIGGER_CHARACTERISTIC,
} from './cameraTriggers';

describe('camera triggers', () => {
  it('packs the recording trigger like the app does', () => {
    expect(Array.from(encodeVideoRecordingTrigger(true))).toEqual([0x01]);
    expect(Array.from(encodeVideoRecordingTrigger(true, 3))).toEqual([0x07]);
    expect(Array.from(encodeVideoRecordingTrigger(false, 0x1f))).toEqual([0x1e]);
  });

  it('writes one byte to the right characteristic', async () => {
    const write = vi.fn(async () => undefined);
    const gatt = { read: vi.fn(), write };
    await takePhoto(gatt);
    await saveCurrentClip(gatt);
    expect(write).toHaveBeenNthCalledWith(1, AUDIO_VIDEO_SERVICE, SNAPSHOT_TRIGGER_CHARACTERISTIC, Uint8Array.of(1));
    expect(write).toHaveBeenNthCalledWith(2, AUDIO_VIDEO_SERVICE, VIDEO_RECORDING_TRIGGER_CHARACTERISTIC, Uint8Array.of(1));
  });
});
