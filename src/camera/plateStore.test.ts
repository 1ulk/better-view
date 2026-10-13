import { beforeEach, describe, expect, it } from 'vitest';
import { forgetPlates, loadPlates, savePlates, type PlateFound } from './plateStore';
import type { CameraMediaItem } from './virbProtocol';

const clip: CameraMediaItem = {
  id: 'http://192.168.0.1:80/DCIM/100EVENT/GRME0001.MP4',
  name: 'GRME0001.MP4',
  kind: 'video',
  url: 'http://192.168.0.1:80/DCIM/100EVENT/GRME0001.MP4',
  sizeBytes: 58_000_000,
  canQueryThumbnail: true,
  favorite: true,
};

// A made-up plate: tests never carry real ones.
const plate: PlateFound = {
  text: 'AB12CDE',
  display: 'AB12 CDE',
  confidence: 0.92,
  region: 'United Kingdom',
  firstSeen: 14.6,
  lastSeen: 14.9,
  bestTime: 14.7,
  sightings: 3,
  colour: 'white',
  picture: 'data:image/jpeg;base64,AAAA',
  box: [0.4, 0.5, 0.45, 0.53],
};

describe('plate store', () => {
  beforeEach(() => localStorage.clear());

  it('keeps plates with their clip', () => {
    const readAt = new Date('2026-10-14T08:00:00Z');
    savePlates(clip, [plate], readAt);
    expect(loadPlates(clip)).toEqual({ readAt, plates: [plate] });
  });

  it('keeps clips that reuse a name apart', () => {
    savePlates(clip, [plate]);
    expect(loadPlates({ ...clip, sizeBytes: 1 })).toBeUndefined();
  });

  it('forgets a clip’s plates', () => {
    savePlates(clip, [plate]);
    forgetPlates([clip]);
    expect(loadPlates(clip)).toBeUndefined();
  });
});
