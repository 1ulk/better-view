import { beforeEach, describe, expect, it } from 'vitest';
import { loadMediaList, saveMediaList, savedLists } from './mediaListCache';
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

  it('lists every camera on the phone, most recent first, for browsing offline', () => {
    saveMediaList(camera, [clip], new Date('2023-11-13T20:00:00Z'));
    saveMediaList({ model: 'Dash Cam 67W', deviceId: '1' }, [clip, clip], new Date('2023-11-14T08:00:00Z'));
    expect(savedLists().map((list) => [list.camera.model, list.items.length])).toEqual([
      ['Dash Cam 67W', 2],
      ['Dash Cam Mini 2', 1],
    ]);
  });

  it('still reads lists saved by the previous version', () => {
    localStorage.setItem('betterviewdash.mediaList.0000000001', JSON.stringify([{ ...clip, date: clip.date!.toISOString() }]));
    expect(loadMediaList(camera)).toHaveLength(1);
    expect(savedLists()[0]!.camera.deviceId).toBe('0000000001');
  });

  it('keeps cameras apart and returns nothing for an unknown one', () => {
    saveMediaList(camera, [clip]);
    expect(loadMediaList({ model: 'Dash Cam 67W', deviceId: '1' })).toBeUndefined();
  });
});
