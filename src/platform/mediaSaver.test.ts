import { describe, expect, it } from 'vitest';
import type { CameraMediaItem } from '../camera/virbProtocol';
import { mimeTypeFor } from './mediaSaver';

const item = (name: string, kind: CameraMediaItem['kind']): CameraMediaItem => ({
  id: name,
  name,
  kind,
  url: `http://192.168.0.1/DCIM/${name}`,
  canQueryThumbnail: false,
  favorite: false,
});

describe('mimeTypeFor', () => {
  it('saves clips as MP4 video and photos as JPEG', () => {
    expect(mimeTypeFor(item('GRMN0118.MP4', 'video'))).toBe('video/mp4');
    expect(mimeTypeFor(item('GRMN0116.JPG', 'photo'))).toBe('image/jpeg');
    expect(mimeTypeFor(item('SHOT.PNG', 'photo'))).toBe('image/png');
  });
});
