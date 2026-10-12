/**
 * A pretend Garmin device that speaks the device side of GFDI.
 *
 * It exists so the whole app, from bytes up to the UI, can be exercised
 * without hardware: in tests, and in the "Try the simulator" demo. It is built
 * from the same protocol modules as the real session, run in reverse.
 *
 * Wi-Fi payloads are sent unencrypted here (see `features/wifiSetup.ts`).
 */
import { CobsFrameReader, frameForWire } from '../../protocol/cobs';
import { encodeCapabilities } from '../../protocol/gfdi/configuration';
import { encodeDeviceInformation, type DeviceInformation } from '../../protocol/gfdi/deviceInformation';
import { buildResponse, decodeMessage, decodeResponse, encodeMessage, type GfdiMessage } from '../../protocol/gfdi/message';
import { MessageType, ResponseStatus, type ResponseStatusCode } from '../../protocol/gfdi/messageTypes';
import {
  ChunkStatus,
  encodeChunkAck,
  encodeProtobufChunks,
  parseProtobufChunk,
  ProtobufReassembler,
} from '../../protocol/gfdi/protobufTransfer';
import { decodeProto, decodeSmart, encodeProto, encodeSmart, type SmartMessage } from '../../protocol/smartProto';
import type { SecurityType } from '../../features/wifiSetup';

export interface SimulatedNetwork {
  ssid: string;
  security: SecurityType;
  signalStrength: number;
}

export interface SimulatedDeviceOptions {
  info: DeviceInformation;
  capabilities: number[];
  networksInRange: SimulatedNetwork[];
  /** Delay before each message the device sends, to feel like real BLE. */
  latencyMs: number;
  /** Ask the phone for its location this long after the handshake (null = never). */
  requestLocationAfterMs: number | null;
}

export const DEFAULT_SIMULATED_DEVICE: SimulatedDeviceOptions = {
  info: {
    protocolVersion: 150,
    productNumber: 4050,
    unitId: 3_996_123_456,
    softwareVersion: 410,
    maxPacketSize: 375,
    bluetoothName: 'Dash Cam 67W',
    deviceName: 'Garmin Dash Cam 67W',
    modelName: '(simulated)',
  },
  capabilities: [0, 1, 3, 6, 8, 10, 52, 95],
  networksInRange: [
    { ssid: 'Home Wi-Fi', security: 'WPA2', signalStrength: -48 },
    { ssid: 'Pixel Hotspot', security: 'WPA2', signalStrength: -61 },
    { ssid: 'Coffee Shop', security: 'OPEN', signalStrength: -77 },
  ],
  latencyMs: 0,
  requestLocationAfterMs: null,
};

/** A WPA password the simulated device will accept; anything shorter "fails". */
const MIN_ACCEPTED_PASSWORD_LENGTH = 8;

interface StoredNetwork {
  ssid: string;
  security: SecurityType;
  password: Uint8Array;
  status?: 'ConnectionSuccess' | 'InvalidCredentials';
}

export class SimulatedDevice {
  readonly options: SimulatedDeviceOptions;
  private readonly frameReader = new CobsFrameReader();
  private readonly protobufRequests = new ProtobufReassembler();
  private readonly protobufResponses = new ProtobufReassembler();
  private readonly storedNetworks = new Map<string, StoredNetwork>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private sendToHost: (bytes: Uint8Array) => void = () => {};
  private nextRequestId = 0x4000;

  /** Every Smart request the phone sent, newest last. Handy in tests. */
  readonly receivedRequests: SmartMessage[] = [];
  /** Every Smart response the phone sent to the device's own requests. */
  readonly receivedResponses: SmartMessage[] = [];

  constructor(options: Partial<SimulatedDeviceOptions> = {}) {
    this.options = { ...DEFAULT_SIMULATED_DEVICE, ...options };
  }

  /** The phone connected: start the handshake like a real device would. */
  connect(sendToHost: (bytes: Uint8Array) => void): void {
    this.sendToHost = sendToHost;
    this.send({ type: MessageType.DeviceInformation, payload: encodeDeviceInformation(this.options.info) });
  }

  disconnect(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.sendToHost = () => {};
  }

  /** Bytes arriving from the phone. */
  receive(bytes: Uint8Array): void {
    for (const raw of this.frameReader.push(bytes)) {
      this.handle(decodeMessage(raw));
    }
  }

  private handle(message: GfdiMessage): void {
    switch (message.type) {
      case MessageType.Response:
        return this.handleHostResponse(message);
      case MessageType.Configuration:
        this.reply(message);
        return this.scheduleLocationRequest();
      case MessageType.SystemEvent:
        return this.reply(message);
      case MessageType.ProtobufRequest:
        return this.handleProtobufRequestChunk(message);
      case MessageType.ProtobufResponse:
        return this.handleProtobufResponseChunk(message);
      default:
        return this.reply(message, ResponseStatus.UnknownOrNotSupported);
    }
  }

  private handleHostResponse(message: GfdiMessage): void {
    const response = decodeResponse(message.payload);
    // The phone accepted our Device Information: send our capabilities next.
    if (response.requestType === MessageType.DeviceInformation) {
      this.send({ type: MessageType.Configuration, payload: encodeCapabilities(this.options.capabilities) });
    }
  }

  private handleProtobufRequestChunk(message: GfdiMessage): void {
    const chunk = parseProtobufChunk(message.payload);
    const result = this.protobufRequests.accept(chunk);
    if (!result.complete) {
      this.reply(message, ResponseStatus.Ack, encodeChunkAck({ ...chunk, status: result.status }));
      return;
    }
    const request = decodeSmart(result.complete);
    this.receivedRequests.push(request);
    const reply = this.answer(request);
    if (!reply) {
      // Real devices NAK the whole request when they don't know the service.
      this.reply(message, ResponseStatus.UnknownOrNotSupported);
      return;
    }
    this.reply(message, ResponseStatus.Ack, encodeChunkAck({ ...chunk, status: ChunkStatus.NoError }));
    this.sendProtobuf(MessageType.ProtobufResponse, chunk.requestId, reply);
  }

  /** The phone answering a request we made (e.g. our location request). */
  private handleProtobufResponseChunk(message: GfdiMessage): void {
    const chunk = parseProtobufChunk(message.payload);
    const result = this.protobufResponses.accept(chunk);
    if (result.complete) this.receivedResponses.push(decodeSmart(result.complete));
    this.reply(message, ResponseStatus.Ack, encodeChunkAck({ ...chunk, status: result.status }));
  }

  /** The device's answer to a Smart request, or undefined if it doesn't support it. */
  private answer(request: SmartMessage): SmartMessage | undefined {
    const core = request.core_service;
    if (core?.feature_capabilities_request) {
      return { core_service: { feature_capabilities_response: { guid_status: 'UNSET', version: 1 } } };
    }
    const wifi = request.wifi_setup_service;
    if (wifi?.access_point_scan_request) {
      return this.wifiReply('access_point_scan_response', {
        scanned_aps: this.options.networksInRange.map((network, index) => ({
          ssid: network.ssid,
          security_type: network.security,
          mac_address: Uint8Array.of(0x00, 0x11, 0x22, 0x33, 0x44, index),
          signal_strength: network.signalStrength,
        })),
      });
    }
    if (wifi?.access_point_request) {
      return this.wifiReply('access_point_response', this.storedNetworksMessage());
    }
    if (wifi?.update_access_point_request) {
      const { encrypted_wifi_protobuf } = wifi.update_access_point_request as { encrypted_wifi_protobuf: Uint8Array };
      const agent = decodeProto<{ stored_aps?: Array<{ ssid: string; security_type: SecurityType; password?: Uint8Array }> }>(
        'fitness.WifiSetupAgent',
        encrypted_wifi_protobuf,
      );
      for (const ap of agent.stored_aps ?? []) {
        this.storedNetworks.set(ap.ssid, { ssid: ap.ssid, security: ap.security_type, password: ap.password ?? new Uint8Array() });
      }
      return this.wifiReply('update_access_point_response', this.storedNetworksMessage());
    }
    if (wifi?.verify_connection_request) {
      for (const network of this.storedNetworks.values()) {
        const ok = network.security === 'OPEN' || network.password.length >= MIN_ACCEPTED_PASSWORD_LENGTH;
        network.status = ok ? 'ConnectionSuccess' : 'InvalidCredentials';
      }
      return this.wifiReply('verify_connection_response', this.storedNetworksMessage());
    }
    return undefined;
  }

  private storedNetworksMessage(): Record<string, unknown> {
    return {
      stored_aps: [...this.storedNetworks.values()].map((network) => ({
        ssid: network.ssid,
        security_type: network.security,
        password_len: network.password.length,
        password_is_hex: false,
        ...(network.status ? { status_type: network.status } : {}),
      })),
      limits: { max_access_points: 7, max_favorites: 3 },
    };
  }

  private wifiReply(field: string, deviceMessage: Record<string, unknown>): SmartMessage {
    const payload = encodeProto('fitness.WifiSetupDevice', deviceMessage);
    return { wifi_setup_service: { [field]: { encrypted_wifi_protobuf: payload } } };
  }

  private scheduleLocationRequest(): void {
    const delay = this.options.requestLocationAfterMs;
    if (delay === null) return;
    this.later(delay, () => {
      const requestId = this.nextRequestId++;
      this.sendProtobuf(MessageType.ProtobufRequest, requestId, {
        core_service: { get_location_request: {} },
      });
    });
  }

  private sendProtobuf(type: number, requestId: number, message: SmartMessage): void {
    const chunkSize = this.options.info.maxPacketSize - 32;
    for (const chunk of encodeProtobufChunks(requestId, encodeSmart(message), chunkSize)) {
      this.send({ type, payload: chunk });
    }
  }

  private reply(request: GfdiMessage, status: ResponseStatusCode = ResponseStatus.Ack, body?: Uint8Array): void {
    this.send(buildResponse(request, status, body));
  }

  private send(message: GfdiMessage): void {
    const bytes = frameForWire(encodeMessage(message));
    this.later(this.options.latencyMs, () => this.sendToHost(bytes));
  }

  private later(ms: number, action: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      action();
    }, ms);
    this.timers.add(timer);
  }
}
