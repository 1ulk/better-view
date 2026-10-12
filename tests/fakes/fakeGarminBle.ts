/**
 * A fake Web Bluetooth device: Garmin's GATT layout (multi-link or V1) in
 * front of a `SimulatedDevice`. Lets tests run `WebBluetoothLink` for real.
 */
import { ByteReader, ByteWriter, chunkBytes } from '../../src/protocol/bytes';
import { GFDI_V1_PROFILE, MULTI_LINK_PROFILE } from '../../src/protocol/gattProfiles';
import { ManagementType } from '../../src/protocol/multilink';
import { SimulatedDevice } from '../../src/transport/simulator/simulatedDevice';
import type {
  CharacteristicLike,
  DeviceLike,
  GattServerLike,
  ServiceLike,
} from '../../src/transport/webBluetoothLink';

const NOTIFICATION_SIZE = 20;

class FakeCharacteristic {
  value?: DataView;
  readonly writes: Uint8Array[] = [];
  private readonly listeners: Array<(event: Event) => void> = [];

  constructor(
    readonly uuid: string,
    readonly properties: BluetoothCharacteristicProperties,
    private readonly onWrite: (data: Uint8Array) => void = () => {},
    private readonly onSubscribe: () => void = () => {},
  ) {}

  async startNotifications() {
    this.onSubscribe();
    return this as unknown as BluetoothRemoteGATTCharacteristic;
  }

  async writeValueWithResponse(buffer: BufferSource) {
    const data = new Uint8Array(buffer as ArrayBuffer);
    this.writes.push(data);
    this.onWrite(data);
  }

  async writeValueWithoutResponse(buffer: BufferSource) {
    return this.writeValueWithResponse(buffer);
  }

  addEventListener(_type: string, listener: (event: Event) => void) {
    this.listeners.push(listener);
  }

  notify(data: Uint8Array) {
    this.value = new DataView(data.slice().buffer);
    for (const listener of this.listeners) listener({ target: this } as unknown as Event);
  }
}

const properties = (overrides: Partial<BluetoothCharacteristicProperties>) =>
  ({ notify: false, write: false, writeWithoutResponse: false, read: false, ...overrides }) as BluetoothCharacteristicProperties;

export interface FakeGarminBleOptions {
  layout: 'multi-link' | 'v1' | 'none';
  simulated?: SimulatedDevice;
  /** Multi-link status to answer registration with (0 = success). */
  registrationStatus?: number;
  /** Send a management message addressed to a different app first. */
  chatterForOtherClients?: boolean;
}

export class FakeGarminBle implements DeviceLike {
  readonly name = 'Fake Garmin';
  readonly simulated: SimulatedDevice;
  readonly send: FakeCharacteristic;
  readonly receive: FakeCharacteristic;
  readonly gatt: GattServerLike;
  private disconnectListener?: () => void;
  private gfdiHandle = 5;

  constructor(private readonly options: FakeGarminBleOptions) {
    this.simulated = options.simulated ?? new SimulatedDevice();
    const profile = options.layout === 'v1' ? GFDI_V1_PROFILE : MULTI_LINK_PROFILE;
    const pair = profile.characteristicPairs[0]!;
    const multiLink = options.layout === 'multi-link';

    this.receive = new FakeCharacteristic(pair.receive, properties({ notify: true }), undefined, () => {
      if (!multiLink) this.powerOnSimulator();
    });
    this.send = new FakeCharacteristic(pair.send, properties({ write: true }), (data) =>
      multiLink ? this.handleMultiLinkWrite(data) : this.simulated.receive(data),
    );

    const services: ServiceLike[] =
      options.layout === 'none'
        ? [fakeService('0000180f-0000-1000-8000-00805f9b34fb', [])]
        : [fakeService(profile.service, [this.receive, this.send])];
    this.gatt = fakeServer(services, () => this.disconnectListener?.());
  }

  addEventListener(_type: 'gattserverdisconnected', listener: () => void) {
    this.disconnectListener = listener;
  }

  private handleMultiLinkWrite(data: Uint8Array) {
    if (data[0] !== 0) {
      if (data[0] === this.gfdiHandle) this.simulated.receive(data.slice(1));
      return;
    }
    const reader = new ByteReader(data.subarray(1));
    const type = reader.u8();
    const clientId = reader.u64();
    if (this.options.chatterForOtherClients) {
      this.receive.notify(new ByteWriter().u8(0).u8(ManagementType.CloseAllResponse).u64(999n).u16(0).toBytes());
    }
    if (type === ManagementType.CloseAllRequest) {
      this.receive.notify(new ByteWriter().u8(0).u8(ManagementType.CloseAllResponse).u64(clientId).u16(0).toBytes());
    }
    if (type === ManagementType.RegisterRequest) {
      const service = reader.u16();
      const status = this.options.registrationStatus ?? 0;
      const response = new ByteWriter().u8(0).u8(ManagementType.RegisterResponse).u64(clientId).u16(service).u8(status);
      if (status === 0) response.u8(this.gfdiHandle).u8(0);
      this.receive.notify(response.toBytes());
      if (status === 0) this.powerOnSimulator();
    }
  }

  private powerOnSimulator() {
    const multiLink = this.options.layout === 'multi-link';
    this.simulated.connect((bytes) => {
      const room = multiLink ? NOTIFICATION_SIZE - 1 : NOTIFICATION_SIZE;
      for (const piece of chunkBytes(bytes, room)) {
        this.receive.notify(multiLink ? Uint8Array.of(this.gfdiHandle, ...piece) : piece);
      }
    });
  }
}

function fakeService(uuid: string, characteristics: FakeCharacteristic[]): ServiceLike {
  return {
    uuid,
    async getCharacteristic(wanted: string) {
      const found = characteristics.find((characteristic) => characteristic.uuid === wanted);
      if (!found) throw new Error(`No characteristic ${wanted}`);
      return found as unknown as CharacteristicLike;
    },
    async getCharacteristics() {
      return characteristics as unknown as CharacteristicLike[];
    },
  };
}

function fakeServer(services: ServiceLike[], onDisconnect: () => void): GattServerLike {
  const server: GattServerLike = {
    connected: false,
    async connect() {
      server.connected = true;
      return server;
    },
    disconnect() {
      server.connected = false;
      onDisconnect();
    },
    async getPrimaryService(uuid: string) {
      const found = services.find((service) => service.uuid === uuid);
      if (!found) throw new Error(`No service ${uuid}`);
      return found;
    },
    async getPrimaryServices() {
      return services;
    },
  };
  return server;
}
