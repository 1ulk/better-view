import { beforeEach, describe, expect, it } from 'vitest';
import { lastVisit, rememberVisit } from './lastVisit';
import type { CameraMediaItem } from './virbProtocol';

const clip = (id: string, subtype: string): CameraMediaItem => ({
  id,
  name: id,
  kind: 'video',
  url: `http://192.168.0.1/DCIM/${id}`,
  canQueryThumbnail: true,
  favorite: subtype !== 'unsaved',
  subtype,
});

describe('lastVisit', () => {
  beforeEach(() => localStorage.clear());

  it('is empty before the first connection', () => {
    expect(lastVisit()).toBeUndefined();
  });

  it('remembers the camera and how many events and clips it had', () => {
    const at = new Date('2023-11-14T22:13:20Z');
    rememberVisit({ model: 'Dash Cam Mini 2' }, [clip('a', 'unsaved'), clip('b', 'incident'), clip('c', 'unsaved')], at);
    expect(lastVisit()).toEqual({ model: 'Dash Cam Mini 2', at, events: 1, clips: 3 });
  });

  it('ignores a damaged entry', () => {
    localStorage.setItem('betterviewdash.lastVisit', '{not json');
    expect(lastVisit()).toBeUndefined();
  });
});
