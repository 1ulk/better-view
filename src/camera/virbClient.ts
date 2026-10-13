/**
 * A typed client for the camera's VIRB JSON API, independent of how the
 * commands travel (the local proxy for a real camera, or the simulator).
 */
import { CapacitorHttp } from '@capacitor/core';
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

/** Sends a command whose reply is an image, and resolves with a URL an <img> can show. */
export type VirbImageFetcher = (command: VirbCommand) => Promise<string>;

export class VirbClient {
  constructor(
    private readonly transport: VirbTransport,
    private readonly fetchImage?: VirbImageFetcher,
  ) {}

  /** A thumbnail URL for the item: the one the camera gave, or one rendered on request. */
  async thumbnail(item: CameraMediaItem): Promise<string | undefined> {
    if (item.thumbnailUrl) return item.thumbnailUrl;
    if (!item.canQueryThumbnail || !this.fetchImage) return undefined;
    return this.fetchImage(commands.thumbQuery(new URL(item.url).pathname));
  }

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
    return items.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  }

  async features(): Promise<CameraFeature[]> {
    return parseFeatures(await this.call(commands.features()));
  }

  /** Change a setting and return the camera's updated settings. */
  async updateFeature(feature: string, value: string): Promise<CameraFeature[]> {
    await this.call(commands.updateFeature(feature, value));
    return this.features();
  }

  /** Delete items by the camera's own URLs (`id`). */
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
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/**
 * Talk to a real camera: POST http://<host>/virb. In the Android app this goes
 * through Capacitor's native HTTP, which a browser page couldn't do (CORS).
 */
export function httpTransport(host: string, options: HttpTransportOptions = {}): VirbTransport {
  // Look `fetch` up per call: Capacitor swaps in its native version at startup.
  const { timeoutMs = 10_000, fetch: fetchImpl = (...args) => fetch(...args) } = options;
  const endpoint = `http://${host}/virb`;
  return async (command) => {
    const request = fetchImpl(endpoint, {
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
 * Fetch an image reply from a real camera (thumbQuery) through Capacitor's
 * native HTTP, which hands binary bodies back as base64.
 */
export function nativeImageFetcher(host: string): VirbImageFetcher {
  return async (command) => {
    const response = await CapacitorHttp.request({
      url: `http://${host}/virb`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: command,
      responseType: 'blob',
    });
    const type = Object.entries(response.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
    if (response.status !== 200 || !type.startsWith('image/')) {
      throw new Error(`The camera didn't send an image for ${command.command}`);
    }
    return `data:${type};base64,${response.data as string}`;
  };
}
