import { describe, expect, it, vi } from 'vitest';
import { createSimulatedCamera } from './simulatedCamera';
import { httpTransport, proxiedMediaUrl, VirbClient } from './virbClient';
import { humanizeFeatureName, parseDeviceInfo, parseFeatures, parseMediaList, VirbCommandError } from './virbProtocol';

describe('parsing camera replies', () => {
  it('reads device info from an array or an object', () => {
    expect(parseDeviceInfo({ deviceInfo: [{ model: 'Dash Cam 57', firmware: '3.2' }] })).toMatchObject({ model: 'Dash Cam 57', firmware: '3.2' });
    expect(parseDeviceInfo({ deviceInfo: { model: 'Mini 2' } }).model).toBe('Mini 2');
    expect(parseDeviceInfo({}).model).toBe('Garmin camera');
  });

  it('normalises media items and skips ones without a URL', () => {
    const items = parseMediaList({
      media: [
        { name: 'GRMN0001.MP4', type: 'video', url: 'http://192.168.0.1/DCIM/GRMN0001.MP4', date: 1_700_000_000, duration: '60', size: 10, favorite: 1, lowResVideoPath: '/low/1.mp4' },
        { name: 'GRMN0002.JPG', url: 'http://192.168.0.1/DCIM/GRMN0002.JPG' },
        { name: 'broken' },
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: 'video', durationSeconds: 60, favorite: true, lowResUrl: '/low/1.mp4' });
    expect(items[0]!.date?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    // Photos are their own thumbnail when the camera doesn't name one.
    expect(items[1]).toMatchObject({ kind: 'photo', thumbnailUrl: items[1]!.url, favorite: false });
  });

  it('reads features and their options', () => {
    expect(parseFeatures({ features: [{ feature: 'audioRecording', value: 'on', options: ['on', 'off'], enabled: 0 }, {}] })).toEqual([
      { id: 'audioRecording', value: 'on', options: ['on', 'off'], enabled: false },
    ]);
  });

  it('turns feature ids into labels', () => {
    expect(humanizeFeatureName('gSensorSensitivity')).toBe('G sensor sensitivity');
    expect(humanizeFeatureName('video_resolution')).toBe('Video resolution');
  });
});

describe('proxiedMediaUrl', () => {
  it('routes camera URLs through the local proxy', () => {
    expect(proxiedMediaUrl('http://192.168.0.1:80/DCIM/a.MP4', '192.168.0.1')).toBe('/camera/192.168.0.1:80/DCIM/a.MP4');
    expect(proxiedMediaUrl('/DCIM/a.MP4', '192.168.0.1')).toBe('/camera/192.168.0.1/DCIM/a.MP4');
    expect(proxiedMediaUrl('data:image/svg+xml,x', '192.168.0.1')).toBe('data:image/svg+xml,x');
  });
});

describe('httpTransport', () => {
  it('POSTs the command as JSON to /camera/<host>/virb', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ result: 1 })));
    await httpTransport('192.168.0.1', { fetch })({ command: 'status' });
    expect(fetch).toHaveBeenCalledWith('/camera/192.168.0.1/virb', expect.objectContaining({ method: 'POST', body: '{"command":"status"}' }));
  });

  it('turns HTTP errors into readable messages', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 502 }));
    await expect(httpTransport('192.168.0.1', { fetch })({ command: 'status' })).rejects.toThrow(/HTTP 502/);
  });
});

describe('VirbClient against the simulated camera', () => {
  const connect = () => {
    const camera = createSimulatedCamera();
    return { camera, client: new VirbClient(camera.transport) };
  };

  it('lists media newest first', async () => {
    const { client } = connect();
    const media = await client.mediaList();
    expect(media.length).toBeGreaterThan(5);
    const times = media.map((item) => item.date!.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('changes a setting and rejects invalid values', async () => {
    const { client } = connect();
    const features = await client.updateFeature('videoResolution', '1080p');
    expect(features.find((feature) => feature.id === 'videoResolution')?.value).toBe('1080p');
    await expect(client.updateFeature('videoResolution', '8k')).rejects.toBeInstanceOf(VirbCommandError);
  });

  it('deletes by the camera URL even when display URLs are rewritten', async () => {
    const camera = createSimulatedCamera();
    const client = new VirbClient(camera.transport, (url) => proxiedMediaUrl(url, '192.168.0.1'));
    const [first] = await client.mediaList();
    expect(first!.url.startsWith('/camera/')).toBe(true);
    await client.deleteMedia([first!]);
    expect(camera.received.at(-1)).toEqual({ command: 'deleteFile', files: [first!.id] });
    expect((await client.mediaList()).some((item) => item.id === first!.id)).toBe(false);
  });

  it('saves the current clip and snaps photos', async () => {
    const { client } = connect();
    const before = (await client.mediaList()).length;
    await client.saveVideo();
    await client.snapPicture();
    const after = await client.mediaList();
    expect(after).toHaveLength(before + 2);
    expect(new Set(after.slice(0, 2).map((item) => item.kind))).toEqual(new Set(['video', 'photo']));
  });
});
