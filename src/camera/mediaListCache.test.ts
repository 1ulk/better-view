import { beforeEach, describe, expect, it } from 'vitest';
import { loadMediaList, saveMediaList } from './mediaListCache';
import type { CameraInfo, CameraMediaItem } from './virbProtocol';

const camera: CameraInfo = { model: 'Dash Cam Mini 2', deviceId: '0000000001' };
const clip: CameraMediaItem = {
  id: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
  name: 'GRMN0001.MP4',
  kind: 'video',
  url: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
  thumbnailUrl: 'data:image/jpeg;base64,AAAA',
  date: new Date('2023-11-14T22:13:20Z'),
  favorite: false,
  subtype: 'unsaved',
  canQueryThumbnail: true,
};

describe('media list cache', () => {
  beforeEach(() => localStorage.clear());

  it('round-trips a camera’s list, dates included, without thumbnails', () => {
    saveMediaList(camera, [clip]);
    const [loaded] = loadMediaList(camera)!;
    expect(loaded!.date).toEqual(clip.date);
    expect(loaded!.thumbnailUrl).toBeUndefined();
    expect(loaded).toMatchObject({ name: 'GRMN0001.MP4', subtype: 'unsaved' });
  });

  it('keeps cameras apart and returns nothing for an unknown one', () => {
    saveMediaList(camera, [clip]);
    expect(loadMediaList({ model: 'Dash Cam 67W', deviceId: '1' })).toBeUndefined();
  });
});
