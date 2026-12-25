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
const server = { port: 41234, token: 'test token/+' };

describe('playbackUrl', () => {
  it('plays through the authenticated local server with a synthetic size and encoded token', () => {
    expect(playbackUrl(clip, server)).toBe(
      'http://127.0.0.1:41234/clip?url=http%3A%2F%2F192.168.0.1%3A80%2FDCIM%2F100UNSVD%2FGRMN0001.MP4&length=58000000&token=test%20token%2F%2B',
    );
  });

  it('goes straight to the camera without a server, a size, or for photos', () => {
    expect(playbackUrl(clip, undefined)).toBe(clip.url);
    expect(playbackUrl({ ...clip, sizeBytes: undefined }, server)).toBe(clip.url);
    expect(playbackUrl({ ...clip, kind: 'photo' }, server)).toBe(clip.url);
  });
});
