import { describe, expect, it } from 'vitest';
import type { CameraMediaItem } from '../camera/virbProtocol';
import { playbackUrl } from './clipCache';

const clip: CameraMediaItem = {
  id: 'GRMN0001.MP4',
  name: 'GRMN0001.MP4',
  kind: 'video',
  url: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
  canQueryThumbnail: true,
  favorite: false,
  sizeBytes: 58_000_000,
};

describe('playbackUrl', () => {
  it('plays through the local server with the clip’s real size', () => {
    expect(playbackUrl(clip, 41234)).toBe(
      'http://127.0.0.1:41234/clip?url=http%3A%2F%2F192.168.0.1%3A80%2FDCIM%2F100UNSVD%2FGRMN0001.MP4&length=58000000',
    );
  });

  it('goes straight to the camera without a server, a size, or for photos', () => {
    expect(playbackUrl(clip, undefined)).toBe(clip.url);
    expect(playbackUrl({ ...clip, sizeBytes: undefined }, 41234)).toBe(clip.url);
    expect(playbackUrl({ ...clip, kind: 'photo' }, 41234)).toBe(clip.url);
  });
});
