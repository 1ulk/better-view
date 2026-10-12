/**
 * The dash cam's Wi-Fi API: Garmin's VIRB JSON protocol.
 *
 * Every call is an HTTP POST of `{"command": "<name>", …arguments}` to
 * `http://<camera>/virb`; the reply is a JSON object with `"result": 1` on
 * success. Garmin documented this API for its VIRB action cameras, and the
 * dash cams reuse it.
 *
 * Evidence from libgecko.so: the `/virb` path, the `_garmin-virb._tcp` mDNS
 * service, a `camera::<Name>Command()` builder for every command below, and
 * the JSON keys used here (`media`, `url`, `thumbnailUrl`, `lowResVideoPath`,
 * `features`, `options`, …). Argument keys marked "unconfirmed" still need
 * checking against the disassembly.
 */

export type VirbCommand = { command: string } & Record<string, unknown>;

/** Builders for the commands the app sends, named after `camera::*Command` in libgecko.so. */
export const commands = {
  deviceInfo: (): VirbCommand => ({ command: 'deviceInfo' }),
  status: (): VirbCommand => ({ command: 'status' }),
  commandList: (): VirbCommand => ({ command: 'commandList' }),
  features: (): VirbCommand => ({ command: 'features' }),
  updateFeature: (feature: string, value: string): VirbCommand => ({ command: 'updateFeature', feature, value }),
  mediaDirList: (): VirbCommand => ({ command: 'mediaDirList' }),
  mediaList: (path?: string): VirbCommand => (path ? { command: 'mediaList', path } : { command: 'mediaList' }),
  /** Unconfirmed: the app's builder takes a list, and libgecko.so has a `files` key. */
  deleteFiles: (urls: string[]): VirbCommand => ({ command: 'deleteFile', files: urls }),
  snapPicture: (): VirbCommand => ({ command: 'snapPicture' }),
  /** Keep the current recording, like pressing the camera's save button. */
  saveVideo: (): VirbCommand => ({ command: 'saveVideo' }),
  locate: (): VirbCommand => ({ command: 'locate' }),
  getApSsid: (): VirbCommand => ({ command: 'getApSSID' }),
  getScannedNetworks: (): VirbCommand => ({ command: 'getScannedNetworks' }),
  getConfiguredNetworks: (): VirbCommand => ({ command: 'getConfiguredNetworks' }),
  getCurrentNetworkInfo: (): VirbCommand => ({ command: 'getCurrentNetworkInfo' }),
  wifiOff: (): VirbCommand => ({ command: 'wifiOff' }),
};

export class VirbCommandError extends Error {
  constructor(
    readonly command: string,
    readonly response: unknown,
  ) {
    super(`The camera refused "${command}"`);
  }
}

export interface CameraInfo {
  model: string;
  firmware?: string;
  serialNumber?: string;
  deviceId?: string;
  partNumber?: string;
}

export type MediaKind = 'video' | 'photo' | 'other';

export interface CameraMediaItem {
  /** Stable id: the full-size URL. */
  id: string;
  name: string;
  kind: MediaKind;
  url: string;
  thumbnailUrl?: string;
  /** A smaller copy of the video, when the camera made one. */
  lowResUrl?: string;
  date?: Date;
  durationSeconds?: number;
  sizeBytes?: number;
  favorite: boolean;
}

export interface CameraFeature {
  id: string;
  value: string;
  options: string[];
  enabled: boolean;
}

type Json = Record<string, unknown>;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : typeof value === 'number' ? String(value) : undefined;

const asNumber = (value: unknown): number | undefined => {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

/** VIRB uses 1/0 for booleans; be lenient about strings and real booleans too. */
const asBoolean = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true';

/** Throw unless the reply says `"result": 1` (a missing result counts as success). */
export function checkResult(command: VirbCommand, response: unknown): Json {
  if (typeof response !== 'object' || response === null) throw new VirbCommandError(command.command, response);
  const result = (response as Json).result;
  if (result !== undefined && !asBoolean(result)) throw new VirbCommandError(command.command, response);
  return response as Json;
}

export function parseDeviceInfo(response: Json): CameraInfo {
  // VIRB cameras answer with a one-element array; accept a bare object too.
  const raw = response.deviceInfo;
  const info = (Array.isArray(raw) ? raw[0] : raw) as Json | undefined;
  return {
    model: asString(info?.model) ?? 'Garmin camera',
    firmware: asString(info?.firmware),
    serialNumber: asString(info?.serialNumber),
    deviceId: asString(info?.deviceId),
    partNumber: asString(info?.partNumber),
  };
}

function mediaKind(item: Json, url: string): MediaKind {
  const type = asString(item.type)?.toLowerCase() ?? '';
  if (type.includes('video') || /\.(mp4|mov)$/i.test(url)) return 'video';
  if (type.includes('photo') || type.includes('picture') || /\.(jpe?g|png)$/i.test(url)) return 'photo';
  return 'other';
}

/** Camera dates are Unix seconds; tolerate milliseconds and ISO strings. */
function parseDate(value: unknown): Date | undefined {
  const number = asNumber(value);
  if (number !== undefined) return new Date(number > 1e12 ? number : number * 1000);
  const text = asString(value);
  const parsed = text ? new Date(text) : undefined;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined;
}

export function parseMediaList(response: Json): CameraMediaItem[] {
  const media = Array.isArray(response.media) ? (response.media as Json[]) : [];
  return media.flatMap((item): CameraMediaItem[] => {
    const url = asString(item.url);
    if (!url) return [];
    const kind = mediaKind(item, url);
    return [
      {
        id: url,
        name: asString(item.name) ?? url.split('/').pop() ?? url,
        kind,
        url,
        thumbnailUrl: asString(item.thumbnailUrl) ?? asString(item.thumbnail) ?? (kind === 'photo' ? url : undefined),
        lowResUrl: asString(item.lowResVideoPath),
        date: parseDate(item.date),
        durationSeconds: asNumber(item.duration),
        sizeBytes: asNumber(item.size),
        favorite: asBoolean(item.favorite),
      },
    ];
  });
}

export function parseFeatures(response: Json): CameraFeature[] {
  const features = Array.isArray(response.features) ? (response.features as Json[]) : [];
  return features.flatMap((feature): CameraFeature[] => {
    const id = asString(feature.feature);
    if (!id) return [];
    const options = Array.isArray(feature.options) ? feature.options.map(String) : [];
    return [{ id, value: asString(feature.value) ?? '', options, enabled: feature.enabled === undefined || asBoolean(feature.enabled) }];
  });
}

/** "videoParkingMode" → "Video parking mode". */
export function humanizeFeatureName(id: string): string {
  const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
