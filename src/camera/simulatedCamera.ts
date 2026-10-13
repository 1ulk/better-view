/**
 * An in-browser dash cam that answers VIRB commands, for the demo and tests.
 * Thumbnails are drawn as SVGs; the clips themselves have no footage.
 */
import type { CameraNetwork } from '../bluetooth/cameraWifi';
import type { GpsPoint } from './clipGps';
import type { VirbTransport } from './virbClient';
import type { CameraMediaItem } from './virbProtocol';
import type { VirbCommand } from './virbProtocol';

interface SimulatedMedia {
  name: string;
  type: 'video' | 'photo';
  date: number;
  duration?: number;
  size: number;
  favorite: number;
  /** "unsaved" (loop recording), "saved", "incident" or "parking", like a real dash cam. */
  subtype?: string;
  groupId?: number;
  index?: number;
}

interface SimulatedFeature {
  feature: string;
  value: string;
  options: string[];
}

const HOUR = 3600;

/** A few days of driving: drives of loop recordings, a saved clip, an incident and a couple of photos. */
function sampleMedia(now: number): SimulatedMedia[] {
  const day = 24 * HOUR;
  const clip = (
    index: number,
    secondsAgo: number,
    subtype = 'unsaved',
    drive?: { groupId: number; index: number },
  ): SimulatedMedia => ({
    name: `GRMN${String(index).padStart(4, '0')}.MP4`,
    type: 'video',
    date: now - secondsAgo,
    duration: 60,
    size: 112_000_000,
    favorite: subtype === 'unsaved' ? 0 : 1,
    subtype,
    ...drive,
  });
  const photo = (index: number, secondsAgo: number): SimulatedMedia => ({
    name: `GRMN${String(index).padStart(4, '0')}.JPG`,
    type: 'photo',
    date: now - secondsAgo,
    size: 1_800_000,
    favorite: 0,
  });
  return [
    clip(118, 0.4 * HOUR),
    clip(117, 0.42 * HOUR, 'incident'),
    photo(116, 0.5 * HOUR),
    clip(115, 3 * HOUR, 'unsaved', { groupId: 7, index: 1 }),
    clip(114, 3.02 * HOUR, 'unsaved', { groupId: 7, index: 0 }),
    clip(113, day + 2 * HOUR),
    photo(112, day + 2.1 * HOUR),
    clip(111, day + 5 * HOUR, 'saved'),
    clip(110, 2 * day + HOUR, 'unsaved', { groupId: 5, index: 1 }),
    clip(109, 2 * day + 1.02 * HOUR, 'unsaved', { groupId: 5, index: 0 }),
  ];
}

const HUES = [200, 28, 160, 260, 340];

/** A little road scene so the grid looks like dash cam footage, not grey boxes. */
function thumbnail(media: SimulatedMedia): string {
  const hue = HUES[parseInt(media.name.replace(/\D/g, ''), 10) % HUES.length];
  const time = new Date(media.date * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 60% 62%)"/><stop offset="1" stop-color="hsl(${hue} 45% 28%)"/></linearGradient></defs>
<rect width="320" height="180" fill="url(#s)"/>
<path d="M0 120 L320 108 L320 180 L0 180Z" fill="hsl(${hue} 10% 18%)"/>
<path d="M150 180 L170 116 L176 116 L176 180Z" fill="#f4e7a1" opacity=".8"/>
<rect x="8" y="152" width="120" height="20" rx="4" fill="rgba(0,0,0,.45)"/>
<text x="16" y="166" font-family="monospace" font-size="12" fill="#fff">${media.name} ${time}</text>
</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * A made-up GPS track for a demo clip: a gentle bend through a town, with the
 * speed drifting between about 30 and 50 km/h. Different for each clip.
 */
export function demoGpsTrack(item: CameraMediaItem): GpsPoint[] {
  const seed = parseInt(item.name.replace(/\D/g, ''), 10) || 1;
  const seconds = Math.round(item.durationSeconds ?? 60);
  const heading = (seed * 37) % 360;
  return Array.from({ length: seconds }, (_, time) => {
    const bend = ((heading + time * 1.5) * Math.PI) / 180;
    const metres = time * 11;
    return {
      time,
      latitude: 51.5 + (metres * Math.cos(bend)) / 111_320,
      longitude: -0.12 + (metres * Math.sin(bend)) / (111_320 * Math.cos((51.5 * Math.PI) / 180)),
      speedKmh: Math.round(40 + 10 * Math.sin((time + seed) / 6)),
    };
  });
}

export interface SimulatedCamera {
  transport: VirbTransport;
  /** Commands received, newest last. */
  readonly received: VirbCommand[];
  /** Paths of files "in use" (being played or downloaded), which the camera won't delete. */
  readonly openFiles: Set<string>;
}

interface SimulatedDevice {
  model: string;
  deviceId: string;
  partNumber: string;
}

/** The demo is a two-camera set-up, front and rear, each with its own hotspot, like a real multi-camera install. */
export const DEMO_CAMERAS: Array<{ network: CameraNetwork; device: SimulatedDevice }> = [
  {
    network: { ssid: 'DC67W-10001', password: 'demo-front', mac: '02:00:00:00:00:01' },
    device: { model: 'Dash Cam 67W', deviceId: '0000000001', partNumber: '006-B3196-00' },
  },
  {
    network: { ssid: 'DC Mini2-10002', password: 'demo-rear!', mac: '02:00:00:00:00:02' },
    device: { model: 'Dash Cam Mini 2', deviceId: '0000000002', partNumber: '006-B3831-00' },
  },
];

export function createSimulatedCamera(
  options: { now?: () => number; device?: SimulatedDevice } = {},
): SimulatedCamera {
  const device = options.device ?? DEMO_CAMERAS[0]!.device;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const media = sampleMedia(now());
  const features: SimulatedFeature[] = [
    { feature: 'videoResolution', value: '1440p', options: ['1440p', '1080p', '720p'] },
    { feature: 'audioRecording', value: 'on', options: ['on', 'off'] },
    { feature: 'gSensorSensitivity', value: 'medium', options: ['off', 'low', 'medium', 'high'] },
    { feature: 'parkingGuard', value: 'off', options: ['on', 'off'] },
    { feature: 'dateTimeStamp', value: 'on', options: ['on', 'off'] },
  ];
  const received: VirbCommand[] = [];
  const openFiles = new Set<string>();
  let nextIndex = 119;
  let availableSpace = 1_200_000_000;

  const urlFor = (item: SimulatedMedia) => `http://192.168.0.1:80/DCIM/100EVENT/${item.name}`;
  const ok = (body: Record<string, unknown> = {}) => ({ result: 1, ...body });
  const capture = (type: 'video' | 'photo') => {
    const extension = type === 'video' ? 'MP4' : 'JPG';
    media.unshift({
      name: `GRMN${String(nextIndex++).padStart(4, '0')}.${extension}`,
      type,
      date: now(),
      duration: type === 'video' ? 60 : undefined,
      size: type === 'video' ? 112_000_000 : 1_800_000,
      favorite: type === 'video' ? 1 : 0,
      subtype: type === 'video' ? 'saved' : undefined,
    });
  };

  const handle = (command: VirbCommand): unknown => {
    switch (command.command) {
      case 'deviceInfo':
        return ok({
          deviceInfo: [
            { ...device, firmware: '4.10', serialNumber: device.deviceId },
          ],
        });
      case 'status':
        return ok({ state: 'recording', batteryLevel: 100, availableSpace, totalSpace: 16_000_000_000 });
      case 'mediaList':
        return ok({
          media: media.map((item) => ({ ...item, url: urlFor(item), thumbnailUrl: thumbnail(item), fileSize: item.size })),
        });
      case 'features':
        return ok({ features: features.map((feature) => ({ ...feature, type: 1, enabled: 1 })) });
      case 'updateFeature': {
        const feature = features.find((candidate) => candidate.feature === command.feature);
        if (!feature || !feature.options.includes(String(command.value))) return { result: 0 };
        feature.value = String(command.value);
        return ok();
      }
      case 'deleteFile': {
        // Like the real camera: paths only; a full URL matches nothing and is refused.
        const doomed = new Set(command.files as string[]);
        // A file in use is refused. Whether a real camera deletes the rest of the batch isn't known; assume not.
        if ([...doomed].some((path) => openFiles.has(path))) return { result: 0 };
        const before = media.length;
        for (let i = media.length - 1; i >= 0; i--) {
          if (!doomed.has(new URL(urlFor(media[i]!)).pathname)) continue;
          availableSpace += media[i]!.size;
          media.splice(i, 1);
        }
        return media.length < before ? ok() : { result: 0 };
      }
      case 'snapPicture':
        capture('photo');
        return ok();
      case 'saveVideo':
        capture('video');
        return ok();
      default:
        return { result: 0 };
    }
  };

  return {
    received,
    openFiles,
    transport: async (command) => {
      received.push(command);
      // A short pause so the UI's loading states are visible, like a real camera.
      await new Promise((resolve) => setTimeout(resolve, 60));
      return handle(command);
    },
  };
}
