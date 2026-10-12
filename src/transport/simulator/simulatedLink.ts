/**
 * Connects a `GfdiSession` to a `SimulatedDevice` in memory.
 *
 * Bytes going to the session are cut into 20-byte pieces, like BLE
 * notifications, so the session's frame reassembly gets exercised too.
 */
import { chunkBytes } from '../../protocol/bytes';
import type { GfdiLink } from '../../session/link';
import { ReceiveHub, Signal } from '../receiveHub';
import { SimulatedDevice } from './simulatedDevice';

const NOTIFICATION_SIZE = 20;

export class SimulatedLink implements GfdiLink {
  readonly description: string;
  private readonly incoming = new ReceiveHub();
  private readonly disconnected = new Signal();
  private connected = false;

  constructor(readonly device: SimulatedDevice = new SimulatedDevice()) {
    this.description = `${device.options.info.bluetoothName} (simulator)`;
  }

  /** Power on the device; it starts the handshake straight away. */
  connect(): void {
    this.connected = true;
    this.device.connect((bytes) => {
      for (const piece of chunkBytes(bytes, NOTIFICATION_SIZE)) this.incoming.deliver(piece.slice());
    });
  }

  async send(data: Uint8Array): Promise<void> {
    if (!this.connected) throw new Error('Simulated device is not connected');
    this.device.receive(data);
  }

  onReceive(listener: (chunk: Uint8Array) => void): () => void {
    return this.incoming.subscribe(listener);
  }

  onDisconnect(listener: () => void): () => void {
    return this.disconnected.subscribe(listener);
  }

  /** Simulate the device going out of range. */
  dropConnection(): void {
    this.connected = false;
    this.device.disconnect();
    this.disconnected.fire();
  }

  async close(): Promise<void> {
    this.connected = false;
    this.device.disconnect();
  }
}
