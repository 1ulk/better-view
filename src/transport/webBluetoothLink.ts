/**
 * GFDI over Web Bluetooth.
 *
 * Finds whichever Garmin GFDI GATT layout the device offers (newest first),
 * subscribes to its notify characteristic and, for multi-link devices, opens a
 * GFDI channel before handing bytes to the session.
 *
 * Only a narrow slice of the Web Bluetooth API is used, described by the
 * `*Like` types below, so tests can drive this with a fake GATT server.
 */
import { chunkBytes } from '../protocol/bytes';
import {
  DASHCAM_SERVICE,
  DEFAULT_MAX_WRITE_SIZE,
  GFDI_PROFILES,
  UNIDENTIFIED_NATIVE_UUIDS,
  type GfdiGattProfile,
} from '../protocol/gattProfiles';
import {
  DEFAULT_CLIENT_ID,
  encodeCloseAll,
  encodeRegister,
  MANAGEMENT_HANDLE,
  ManagementType,
  MultiLinkService,
  parseManagementMessage,
  splitForHandle,
  type ManagementMessage,
} from '../protocol/multilink';
import { allProductUuids } from '../protocol/productFamilies';
import type { GfdiLink } from '../session/link';
import { ReceiveHub, Signal } from './receiveHub';

export type CharacteristicLike = Pick<
  BluetoothRemoteGATTCharacteristic,
  'uuid' | 'properties' | 'value' | 'startNotifications' | 'writeValueWithResponse' | 'writeValueWithoutResponse' | 'addEventListener'
>;

export interface ServiceLike {
  uuid: string;
  getCharacteristic(uuid: string): Promise<CharacteristicLike>;
  getCharacteristics(): Promise<CharacteristicLike[]>;
}

export interface GattServerLike {
  connected: boolean;
  connect(): Promise<GattServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<ServiceLike>;
  getPrimaryServices(): Promise<ServiceLike[]>;
}

export interface DeviceLike {
  name?: string;
  gatt?: GattServerLike;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

export class NoGfdiServiceError extends Error {
  constructor(readonly servicesFound: string[]) {
    super(
      "This device doesn't offer any of Garmin's known GFDI Bluetooth services. " +
        'Use the Bluetooth explorer to see what it does offer.',
    );
  }
}

/** Standard services worth seeing in the explorer: Generic Access, Device Information, Battery. */
const STANDARD_SERVICES = [0x1800, 0x180a, 0x180f];

/** Show the browser's device picker, filtered to things that look like Garmin devices. */
export async function requestGarminDevice(options: { anyDevice?: boolean } = {}): Promise<BluetoothDevice> {
  if (!('bluetooth' in navigator)) {
    throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on desktop or Android.');
  }
  const garminServices = [...GFDI_PROFILES.map((profile) => profile.service), DASHCAM_SERVICE, ...allProductUuids()];
  const optionalServices: BluetoothServiceUUID[] = [...garminServices, ...UNIDENTIFIED_NATIVE_UUIDS, ...STANDARD_SERVICES];
  if (options.anyDevice) {
    return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices });
  }
  return navigator.bluetooth.requestDevice({
    filters: [...garminServices.map((service) => ({ services: [service] })), { namePrefix: 'Garmin' }],
    optionalServices,
  });
}

export interface WebBluetoothLinkOptions {
  maxWriteSize: number;
  clientId: bigint;
  /** How long to wait for multi-link management replies. */
  managementTimeoutMs: number;
}

const DEFAULT_OPTIONS: WebBluetoothLinkOptions = {
  maxWriteSize: DEFAULT_MAX_WRITE_SIZE,
  clientId: DEFAULT_CLIENT_ID,
  managementTimeoutMs: 3000,
};

export class WebBluetoothLink implements GfdiLink {
  private readonly incoming = new ReceiveHub();
  private readonly disconnected = new Signal();
  private readonly managementWaiters = new Set<(message: ManagementMessage) => void>();
  private writeQueue: Promise<void> = Promise.resolve();
  /** The multi-link channel GFDI was given, or null for single-channel profiles. */
  private gfdiHandle: number | null = null;

  private constructor(
    private readonly device: DeviceLike,
    private readonly server: GattServerLike,
    readonly profile: GfdiGattProfile,
    private readonly sendCharacteristic: CharacteristicLike,
    private readonly options: WebBluetoothLinkOptions,
  ) {}

  get description(): string {
    return `${this.device.name ?? 'Garmin device'} via ${this.profile.name}`;
  }

  /** Connect to the device and open a GFDI channel. */
  static async open(device: DeviceLike, options: Partial<WebBluetoothLinkOptions> = {}): Promise<WebBluetoothLink> {
    if (!device.gatt) throw new Error('This device has no GATT server');
    const server = await device.gatt.connect();
    const found = await findGfdiCharacteristics(server);

    const link = new WebBluetoothLink(device, server, found.profile, found.send, { ...DEFAULT_OPTIONS, ...options });
    device.addEventListener('gattserverdisconnected', () => link.disconnected.fire());
    found.receive.addEventListener('characteristicvaluechanged', (event) => {
      const value = (event.target as unknown as CharacteristicLike).value;
      if (value) link.handleNotification(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    });
    await found.receive.startNotifications();

    if (found.profile.multiLink) await link.openMultiLinkChannel();
    return link;
  }

  async send(data: Uint8Array): Promise<void> {
    const writes =
      this.gfdiHandle === null
        ? chunkBytes(data, this.options.maxWriteSize)
        : splitForHandle(this.gfdiHandle, data, this.options.maxWriteSize);
    for (const write of writes) await this.write(write);
  }

  onReceive(listener: (chunk: Uint8Array) => void): () => void {
    return this.incoming.subscribe(listener);
  }

  onDisconnect(listener: () => void): () => void {
    return this.disconnected.subscribe(listener);
  }

  async close(): Promise<void> {
    if (this.server.connected) this.server.disconnect();
  }

  // ─── Multi-link ────────────────────────────────────────────────────────────

  /**
   * Close any channels a previous session left open, then register GFDI.
   * Mirrors Gadgetbridge's CommunicatorV2 start-up.
   */
  private async openMultiLinkChannel(): Promise<void> {
    const closed = this.waitForManagement((message) => message.type === ManagementType.CloseAllResponse);
    await this.write(encodeCloseAll(this.options.clientId));
    await closed.catch(() => undefined); // older firmware doesn't always answer; carry on

    const registered = this.waitForManagement(
      (message) => message.type === ManagementType.RegisterResponse && 'service' in message && message.service === MultiLinkService.Gfdi,
    );
    await this.write(encodeRegister(MultiLinkService.Gfdi, this.options.clientId));
    const response = await registered;
    if (!('handle' in response) || response.handle === undefined) {
      const status = 'status' in response ? response.status : 'unknown';
      throw new Error(`The device refused to open a GFDI channel (status ${status})`);
    }
    this.gfdiHandle = response.handle;
  }

  private waitForManagement(matches: (message: ManagementMessage) => boolean): Promise<ManagementMessage> {
    return new Promise((resolve, reject) => {
      const waiter = (message: ManagementMessage) => {
        if (!matches(message)) return;
        clearTimeout(timer);
        this.managementWaiters.delete(waiter);
        resolve(message);
      };
      const timer = setTimeout(() => {
        this.managementWaiters.delete(waiter);
        reject(new Error('The device did not answer the multi-link request'));
      }, this.options.managementTimeoutMs);
      this.managementWaiters.add(waiter);
    });
  }

  // ─── Plumbing ──────────────────────────────────────────────────────────────

  private handleNotification(data: Uint8Array): void {
    if (!this.profile.multiLink) {
      this.incoming.deliver(data);
      return;
    }
    const handle = data[0];
    if (handle === MANAGEMENT_HANDLE) {
      const message = parseManagementMessage(data);
      if (message.clientId !== this.options.clientId) return; // meant for another app
      for (const waiter of [...this.managementWaiters]) waiter(message);
    } else if (handle === this.gfdiHandle) {
      this.incoming.deliver(data.slice(1));
    }
  }

  /** Writes go one at a time: Web Bluetooth rejects overlapping GATT operations. */
  private write(data: Uint8Array): Promise<void> {
    const characteristic = this.sendCharacteristic;
    const buffer = data.slice().buffer as ArrayBuffer;
    const next = this.writeQueue.then(() =>
      characteristic.properties.writeWithoutResponse
        ? characteristic.writeValueWithoutResponse(buffer)
        : characteristic.writeValueWithResponse(buffer),
    );
    this.writeQueue = next.catch(() => undefined);
    return next;
  }
}

async function findGfdiCharacteristics(server: GattServerLike) {
  for (const profile of GFDI_PROFILES) {
    const service = await server.getPrimaryService(profile.service).catch(() => undefined);
    if (!service) continue;
    for (const pair of profile.characteristicPairs) {
      const receive = await service.getCharacteristic(pair.receive).catch(() => undefined);
      const send = await service.getCharacteristic(pair.send).catch(() => undefined);
      if (receive && send) return { profile, receive, send };
    }
  }
  const services = await server.getPrimaryServices().catch(() => []);
  throw new NoGfdiServiceError(services.map((service) => service.uuid));
}
