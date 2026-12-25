import { describe, expect, it, vi } from 'vitest';
import { createSimulatedCamera } from './simulatedCamera';
import { httpTransport, VirbClient } from './virbClient';
import { humanizeFeatureName, parseDeviceInfo, parseFeatures, parseMediaList, parseStatus, VirbCommandError } from './virbProtocol';

describe('parsing camera replies', () => {
  it('reads device info from an array or an object', () => {
    expect(parseDeviceInfo({ deviceInfo: [{ model: 'Dash Cam 57', firmware: '3.2' }] })).toMatchObject({ model: 'Dash Cam 57', firmware: '3.2' });
    expect(parseDeviceInfo({ deviceInfo: { model: 'Mini 2' } }).model).toBe('Mini 2');
    expect(parseDeviceInfo({}).model).toBe('Garmin camera');
  });

  it('normalises media items and skips ones without a URL', () => {
    const items = parseMediaList({
      media: [
        { name: 'GRMN0001.MP4', type: 'video', url: 'http://192.168.0.1/DCIM/GRMN0001.MP4', date: 1_700_000_000, duration: '60', size: 10, favorite: 1, groupId: 160, index: 2 },
        { name: 'GRMN0002.JPG', url: 'http://192.168.0.1/DCIM/GRMN0002.JPG' },
        { name: 'broken' },
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ kind: 'video', durationSeconds: 60, favorite: true, driveId: 160, clipIndex: 2 });
    expect(items[0]!.date?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    // Photos are their own thumbnail when the camera doesn't name one.
    expect(items[1]).toMatchObject({ kind: 'photo', thumbnailUrl: items[1]!.url, favorite: false });
  });

  it('rejects active content and cross-origin derived URLs', () => {
    expect(
      parseMediaList({
        media: [{ url: 'javascript:alert(1)' }, { url: 'file:///etc/passwd' }, { url: 'https://tracker.example/clip.mp4' }],
      }),
    ).toEqual([]);

    const [clip] = parseMediaList({
      media: [
        {
          type: 'video',
          url: 'http://192.168.0.1/DCIM/GRMN0001.MP4',
          lowResVideoPath: 'https://tracker.example/pixel',
          thumbnailUrl: 'https://tracker.example/pixel',
        },
      ],
    });
    expect(clip).toBeDefined();
    expect(clip!.previewUrl).toBeUndefined();
    expect(clip!.thumbnailUrl).toBeUndefined();

    const [active] = parseMediaList({
      media: [{ type: 'video', url: 'http://192.168.0.1/DCIM/GRMN0001.MP4', thumbnailUrl: 'javascript:alert(1)' }],
    });
    expect(active!.thumbnailUrl).toBeUndefined();

    const [photo] = parseMediaList({
      media: [{ type: 'photo', url: 'http://192.168.0.1/DCIM/GRMN0002.JPG', thumbnailUrl: 'data:image/png;base64,AAAA' }],
    });
    expect(photo!.thumbnailUrl).toBe('data:image/png;base64,AAAA');
  });

  it('reads features as choices, toggles or read-only values, skipping capability flags', () => {
    // Synthetic feature replies in the Mini 2 format.
    const features = parseFeatures({
      features: [
        { type: 0, feature: 'previewWhileRecording' },
        { type: 1, feature: 'units', enabled: 1, value: 'Metric', options: ['Statute', 'Metric'] },
        { type: 2, feature: 'tones', enabled: 1, value: '1' },
        { type: 2, feature: 'recordingLED', enabled: 0, value: '1' },
        {},
      ],
    });
    expect(features.map((feature) => [feature.id, feature.kind])).toEqual([
      ['units', 'choice'],
      ['tones', 'toggle'],
      ['recordingLED', 'readonly'],
    ]);
  });

  it('turns feature ids into labels', () => {
    expect(humanizeFeatureName('gSensorSensitivity')).toBe('G sensor sensitivity');
    expect(humanizeFeatureName('video_resolution')).toBe('Video resolution');
  });
});

describe('synthetic replies in the Mini 2 format', () => {
  const deviceInfo = {
    deviceInfo: [{ model: 'Dash Cam Mini 2', firmware: 380, type: 'primary', partNumber: '006-B3831-00', deviceId: '0000000001' }],
    result: 1,
  };
  const loopClip = {
    type: 'video',
    subtype: 'unsaved',
    url: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4',
    thumbInfo: { type: 'JPEG' },
    lowResVideoPath: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.GLV',
    name: 'GRMN0001.MP4',
    fileSize: 58000000,
    date: 1_700_000_000,
    duration: 60,
    lensMode: 'frontLensOnly',
  };

  it('reads storage from status', () => {
    expect(
      parseStatus({ apiMin: 3, batteryLevel: 100, totalSpace: 16000000000, availableSpace: 1000000000, wifiMode: 'AP', state: 'idle', result: 1 }),
    ).toEqual({ totalBytes: 16000000000, availableBytes: 1000000000, state: 'idle', batteryLevel: 100 });
  });

  it('formats numeric firmware', () => {
    expect(parseDeviceInfo(deviceInfo)).toMatchObject({ model: 'Dash Cam Mini 2', firmware: '3.80', partNumber: '006-B3831-00' });
  });

  it('reads size, date, thumbnail support and loop vs kept footage', () => {
    const [clip, saved] = parseMediaList({ media: [loopClip, { ...loopClip, subtype: 'saved', url: loopClip.url + '2' }] });
    expect(clip).toMatchObject({ kind: 'video', sizeBytes: 58000000, canQueryThumbnail: true, favorite: false });
    expect(clip!.previewUrl).toBe('http://192.168.0.1/DCIM/100UNSVD/GRMN0001.GLV');
    expect(clip!.date?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(saved!.favorite).toBe(true);
  });

  it('asks for thumbnails by full URL and turns the base64 reply into an image URL', async () => {
    const transport = vi.fn(async () => ({ thumbnail: '/9j/4AAQ' }));
    const client = new VirbClient(transport);
    const [clip] = parseMediaList({ media: [loopClip] });
    expect(await client.thumbnail(clip!)).toBe('data:image/jpeg;base64,/9j/4AAQ');
    expect(transport).toHaveBeenCalledWith({ command: 'thumbQuery', file: 'http://192.168.0.1:80/DCIM/100UNSVD/GRMN0001.MP4' });
  });
});

describe('httpTransport', () => {
  it('POSTs the command as JSON to http://<camera>/virb', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ result: 1 })));
    await httpTransport('192.168.0.1', { fetch })({ command: 'status' });
    expect(fetch).toHaveBeenCalledWith('http://192.168.0.1/virb', expect.objectContaining({ method: 'POST', body: '{"command":"status"}' }));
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

  it('deletes by file path, as the real camera requires', async () => {
    const camera = createSimulatedCamera();
    const client = new VirbClient(camera.transport);
    const [first] = await client.mediaList();
    await client.deleteMedia([first!]);
    expect(camera.received.at(-1)).toEqual({ command: 'deleteFile', files: [new URL(first!.url).pathname] });
    expect((await client.mediaList()).some((item) => item.id === first!.id)).toBe(false);
  });

  it('deletes many files in batches', async () => {
    const camera = createSimulatedCamera();
    const client = new VirbClient(camera.transport);
    for (let i = 0; i < 30; i++) await client.saveVideo();
    const clips = (await client.mediaList()).filter((item) => item.kind === 'video');
    await client.deleteMedia(clips);
    const deletes = camera.received.filter((command) => command.command === 'deleteFile');
    expect(deletes.map((command) => (command.files as string[]).length)).toEqual([25, clips.length - 25]);
    expect((await client.mediaList()).filter((item) => item.kind === 'video')).toHaveLength(0);
  });

  it('deletes everything it can when a file is in use, and names the one it could not', async () => {
    const camera = createSimulatedCamera();
    const client = new VirbClient(camera.transport);
    const [first, second, third] = await client.mediaList();
    camera.openFiles.add(new URL(second!.url).pathname);

    await expect(client.deleteMedia([first!, second!, third!], { retryDelayMs: 0 })).rejects.toThrow(
      `The camera wouldn't delete ${second!.name}`,
    );
    const left = (await client.mediaList()).map((item) => item.id);
    expect(left).toContain(second!.id);
    expect(left).not.toContain(first!.id);
    expect(left).not.toContain(third!.id);
  });

  it('deletes a file once the camera has let go of it', async () => {
    const camera = createSimulatedCamera();
    const client = new VirbClient(camera.transport);
    const [first] = await client.mediaList();
    const path = new URL(first!.url).pathname;
    camera.openFiles.add(path);
    // The player closes the file while the client waits to retry.
    setTimeout(() => camera.openFiles.delete(path), 50);
    await client.deleteMedia([first!], { retryDelayMs: 200 });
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
