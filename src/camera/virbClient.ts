/**
 * A typed client for the camera's VIRB JSON API, independent of how the
 * commands travel (the local proxy for a real camera, or the simulator).
 */
import { withTimeout } from '../util/async';
import {
  checkResult,
  commands,
  parseDeviceInfo,
  parseFeatures,
  parseMediaList,
  type CameraFeature,
  type CameraInfo,
  type CameraMediaItem,
  type VirbCommand,
} from './virbProtocol';

/** Sends one command and resolves with the camera's parsed JSON reply. */
export type VirbTransport = (command: VirbCommand) => Promise<unknown>;

export class VirbClient {
  constructor(
    private readonly transport: VirbTransport,
    /** Rewrites the URLs the camera hands out so the browser can load them. */
    private readonly resolveMediaUrl: (url: string) => string = (url) => url,
  ) {}

  async deviceInfo(): Promise<CameraInfo> {
    return parseDeviceInfo(await this.call(commands.deviceInfo()));
  }

  async status(): Promise<Record<string, unknown>> {
    const { result: _result, ...status } = await this.call(commands.status());
    return status;
  }

  /** Every photo and video on the card, newest first. */
  async mediaList(): Promise<CameraMediaItem[]> {
    const items = parseMediaList(await this.call(commands.mediaList()));
    return items
      .map((item) => ({
        ...item,
        url: this.resolveMediaUrl(item.url),
        thumbnailUrl: item.thumbnailUrl && this.resolveMediaUrl(item.thumbnailUrl),
        lowResUrl: item.lowResUrl && this.resolveMediaUrl(item.lowResUrl),
      }))
      .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  }

  async features(): Promise<CameraFeature[]> {
    return parseFeatures(await this.call(commands.features()));
  }

  /** Change a setting and return the camera's updated settings. */
  async updateFeature(feature: string, value: string): Promise<CameraFeature[]> {
    await this.call(commands.updateFeature(feature, value));
    return this.features();
  }

  /** Delete items by the camera's own URLs (`id`), not the proxied ones. */
  async deleteMedia(items: CameraMediaItem[]): Promise<void> {
    await this.call(commands.deleteFiles(items.map((item) => item.id)));
  }

  async snapPicture(): Promise<void> {
    await this.call(commands.snapPicture());
  }

  async saveVideo(): Promise<void> {
    await this.call(commands.saveVideo());
  }

  private async call(command: VirbCommand): Promise<Record<string, unknown>> {
    return checkResult(command, await this.transport(command));
  }
}

export interface HttpTransportOptions {
  /** Where the dev server mounts the camera proxy (see server/cameraProxy.ts). */
  proxyBase?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Talk to a real camera through the local proxy: POST /camera/<host>/virb. */
export function httpTransport(host: string, options: HttpTransportOptions = {}): VirbTransport {
  const { proxyBase = '/camera', timeoutMs = 10_000, fetch: fetchImpl = fetch } = options;
  return async (command) => {
    const request = fetchImpl(`${proxyBase}/${host}/virb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    const response = await withTimeout(request, timeoutMs, () => new Error(`The camera at ${host} didn't answer`));
    if (!response.ok) throw new Error(`The camera at ${host} answered with HTTP ${response.status}`);
    return response.json();
  };
}

/**
 * Route a camera media URL through the proxy so it loads from our own origin
 * (needed for downloads, and for cameras that don't send CORS headers).
 * `http://192.168.0.1:80/DCIM/a.mp4` → `/camera/192.168.0.1:80/DCIM/a.mp4`.
 */
export function proxiedMediaUrl(url: string, cameraHost: string, proxyBase = '/camera'): string {
  if (url.startsWith('/')) return `${proxyBase}/${cameraHost}${url}`;
  const match = /^https?:\/\/([^/]+)(\/.*)?$/i.exec(url);
  if (!match) return url; // data:, blob:, demo URLs: leave alone
  return `${proxyBase}/${match[1]}${match[2] ?? '/'}`;
}
