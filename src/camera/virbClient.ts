/**
 * A typed client for the camera's VIRB JSON API, independent of how the
 * commands travel (the local proxy for a real camera, or the simulator).
 */
import { sleep, withTimeout } from '../util/async';
import {
  checkResult,
  commands,
  parseDeviceInfo,
  parseFeatures,
  parseMediaList,
  parseStatus,
  type CameraFeature,
  type CameraInfo,
  type CameraMediaItem,
  type CameraStatus,
  type VirbCommand,
  DeleteRefusedError,
  VirbCommandError,
} from './virbProtocol';

/** Sends one command and resolves with the camera's parsed JSON reply. */
export type VirbTransport = (command: VirbCommand) => Promise<unknown>;

const DELETE_BATCH_SIZE = 25;

export class VirbClient {
  constructor(private readonly transport: VirbTransport) {}

  /** A thumbnail URL for the item: the one the camera gave, or one rendered on request. */
  async thumbnail(item: CameraMediaItem): Promise<string | undefined> {
    if (item.thumbnailUrl) return item.thumbnailUrl;
    if (!item.canQueryThumbnail) return undefined;
    const reply = await this.call(commands.thumbQuery(item.url));
    return typeof reply.thumbnail === 'string' ? `data:image/jpeg;base64,${reply.thumbnail}` : undefined;
  }

  async deviceInfo(): Promise<CameraInfo> {
    return parseDeviceInfo(await this.call(commands.deviceInfo()));
  }

  async status(): Promise<CameraStatus> {
    return parseStatus(await this.call(commands.status()));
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

  /**
   * Delete items, in batches so "delete all loop recordings" doesn't send
   * hundreds of paths at once. The camera identifies files by path ("/DCIM/…").
   *
   * The camera refuses to delete a file that's open, for example one still
   * streaming to the player, and a refused batch may delete nothing. So a
   * refused batch is retried one file at a time, after a pause that lets the
   * camera let go of the file. Files that still won't go are reported in a
   * DeleteRefusedError; everything else is deleted.
   */
  async deleteMedia(items: CameraMediaItem[], { retryDelayMs = 1500 } = {}): Promise<void> {
    const refused: CameraMediaItem[] = [];
    for (let start = 0; start < items.length; start += DELETE_BATCH_SIZE) {
      const batch = items.slice(start, start + DELETE_BATCH_SIZE);
      if (await this.tryDelete(batch)) continue;
      // Some of the batch may have gone; only retry what's still there.
      const remaining = await this.stillPresent(batch);
      await sleep(retryDelayMs);
      for (const item of remaining) {
        if (!(await this.tryDelete([item]))) refused.push(item);
      }
    }
    if (refused.length > 0) throw new DeleteRefusedError(refused.map((item) => item.name));
  }

  private async tryDelete(items: CameraMediaItem[]): Promise<boolean> {
    try {
      await this.call(commands.deleteFiles(items.map((item) => new URL(item.url).pathname)));
      return true;
    } catch (error) {
      if (error instanceof VirbCommandError) return false;
      throw error;
    }
  }

  private async stillPresent(items: CameraMediaItem[]): Promise<CameraMediaItem[]> {
    const present = new Set((await this.mediaList()).map((item) => item.url));
    return items.filter((item) => present.has(item.url));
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
