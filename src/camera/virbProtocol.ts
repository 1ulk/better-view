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
  /** Paths, not URLs: `files: ["/DCIM/101PHOTO/GRMN0009.JPG"]` (tested on a Mini 2; a URL is refused). */
  deleteFiles: (paths: string[]): VirbCommand => ({ command: 'deleteFile', files: paths }),
  snapPicture: (): VirbCommand => ({ command: 'snapPicture' }),
  /** Keep the current recording, like pressing the camera's save button. */
  saveVideo: (): VirbCommand => ({ command: 'saveVideo' }),
  locate: (): VirbCommand => ({ command: 'locate' }),
  /** The item's full URL; replies `{ thumbnail: <base64 JPEG> }` (tested on a Mini 2; a path is refused). */
  thumbQuery: (url: string): VirbCommand => ({ command: 'thumbQuery', file: url }),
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

/** Some files couldn't be deleted. The camera refuses files that are open (playing or being saved). */
export class DeleteRefusedError extends Error {
  constructor(readonly names: string[]) {
    const list = names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
    super(
      `The camera wouldn't delete ${list}. It refuses files that are in use, so close the clip or let its save finish, then try again.`,
    );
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
  /**
   * The camera's low-res copy of a clip (`lowResVideoPath`, a 640×368 ".GLV"
   * MP4 about 14× smaller). It starts playing almost at once, while the full
   * file needs about real time to come over the camera's Wi-Fi. Not every
   * clip has one.
   */
  previewUrl?: string;
  thumbnailUrl?: string;
  /** The camera can render a thumbnail on request (`thumbQuery`). */
  canQueryThumbnail: boolean;
  date?: Date;
  durationSeconds?: number;
  sizeBytes?: number;
  /** Kept footage (saved, incident or parking clips), as opposed to loop recording that gets overwritten. */
  favorite: boolean;
  /** The camera's own category: "unsaved" (loop), "saved", "incident", "parking". */
  subtype?: string;
  /** The whole clip is cached on the phone, so it plays without the camera (set by the app, not the camera). */
  onPhone?: boolean;
  /** Clips recorded in one go share a drive id (`groupId`) and are numbered by `index`. */
  driveId?: number;
  clipIndex?: number;
}

/** What `status` reports. Sizes in bytes. */
export interface CameraStatus {
  totalBytes?: number;
  availableBytes?: number;
  state?: string;
  batteryLevel?: number;
}

export interface CameraFeature {
  id: string;
  /** "choice" picks from `options`, "toggle" is "1"/"0", "readonly" just shows `value`. */
  kind: 'choice' | 'toggle' | 'readonly';
  value: string;
  options: string[];
  enabled: boolean;
}

/** The camera's feature `type`: 0 = capability flag (no value), 1 = choice, 2 = on/off. */
const FeatureType = { Flag: 0, Choice: 1, Toggle: 2 } as const;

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
    firmware: formatFirmware(info?.firmware),
    serialNumber: asString(info?.serialNumber),
    deviceId: asString(info?.deviceId),
    partNumber: asString(info?.partNumber),
  };
}

/** Dash cams report firmware as an integer in hundredths: 380 → "3.80". */
function formatFirmware(value: unknown): string | undefined {
  if (typeof value === 'number') return (value / 100).toFixed(2);
  return asString(value);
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

/** Local/private camera addresses only, so a reply cannot make the app contact a public tracker. */
function isLocalHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) return true;
  if (host.includes(':') && (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80'))) return true;
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some((octet) => octet > 255)) return false;
  const a = octets[0]!;
  const b = octets[1]!;
  return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Only local HTTP(S) media is safe to load; preserve the camera's original spelling. */
function httpUrl(value: unknown): string | undefined {
  const text = asString(value);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLocalHostname(url.hostname) ? text : undefined;
  } catch {
    return undefined;
  }
}

/** `path` as an HTTP(S) URL on the same camera as `base`. */
function absoluteUrl(path: string | undefined, base: string): string | undefined {
  if (!path) return undefined;
  try {
    const url = new URL(path, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function sameOrigin(a: string, b: string): boolean {
  return new URL(a).origin === new URL(b).origin;
}

/** Data images are generated locally; remote thumbnails must stay on the clip's origin. */
function safeThumbnailUrl(value: unknown, base: string): string | undefined {
  const text = asString(value);
  if (!text) return undefined;
  if (/^data:image\//i.test(text)) return text;
  const url = absoluteUrl(text, base);
  return url && sameOrigin(url, base) ? url : undefined;
}

export function parseMediaList(response: Json): CameraMediaItem[] {
  const media = Array.isArray(response.media) ? (response.media as Json[]) : [];
  return media.flatMap((item): CameraMediaItem[] => {
    const url = httpUrl(item.url);
    if (!url) return [];
    const kind = mediaKind(item, url);
    const preview = kind === 'video' ? absoluteUrl(asString(item.lowResVideoPath), url) : undefined;
    return [
      {
        id: url,
        name: asString(item.name) ?? url.split('/').pop() ?? url,
        kind,
        url,
        previewUrl: preview && sameOrigin(preview, url) ? preview : undefined,
        thumbnailUrl: safeThumbnailUrl(asString(item.thumbnailUrl) ?? asString(item.thumbnail), url) ?? (kind === 'photo' ? url : undefined),
        canQueryThumbnail: typeof item.thumbInfo === 'object' && item.thumbInfo !== null,
        date: parseDate(item.date),
        durationSeconds: asNumber(item.duration),
        sizeBytes: asNumber(item.fileSize) ?? asNumber(item.size),
        favorite: asBoolean(item.favorite) || isKeptSubtype(item.subtype),
        subtype: asString(item.subtype),
        driveId: asNumber(item.groupId),
        clipIndex: asNumber(item.index),
      },
    ];
  });
}

export function parseStatus(response: Json): CameraStatus {
  return {
    totalBytes: asNumber(response.totalSpace),
    availableBytes: asNumber(response.availableSpace),
    state: asString(response.state),
    batteryLevel: asNumber(response.batteryLevel),
  };
}

/** Dash cams mark loop recordings "unsaved"; any other subtype is footage the camera keeps. */
function isKeptSubtype(subtype: unknown): boolean {
  return typeof subtype === 'string' && subtype !== '' && subtype !== 'unsaved';
}

export function parseFeatures(response: Json): CameraFeature[] {
  const features = Array.isArray(response.features) ? (response.features as Json[]) : [];
  return features.flatMap((feature): CameraFeature[] => {
    const id = asString(feature.feature);
    // Flags only say the camera *can* do something; there's nothing to show or change.
    if (!id || feature.type === FeatureType.Flag) return [];
    const options = Array.isArray(feature.options) ? feature.options.map(String) : [];
    const enabled = feature.enabled === undefined || asBoolean(feature.enabled);
    const kind = !enabled ? 'readonly' : feature.type === FeatureType.Toggle ? 'toggle' : options.length ? 'choice' : 'readonly';
    return [{ id, kind, value: asString(feature.value) ?? '', options, enabled }];
  });
}

/** "videoParkingMode" → "Video parking mode". */
export function humanizeFeatureName(id: string): string {
  const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
