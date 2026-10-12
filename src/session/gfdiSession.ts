/**
 * A GFDI conversation with one Garmin device.
 *
 * Responsibilities:
 *   - turn link bytes into messages (COBS + envelope) and back
 *   - run the handshake: Device Information → Configuration → Handshake Complete
 *   - match Responses (5000) to the requests we sent
 *   - send and receive chunked protobuf messages
 *   - answer the routine requests a device makes (current time, system events)
 *
 * The flow mirrors the Android app's `GfdiDevice.open()` (`p54.java`) and
 * `HandshakeHandler` (`vb4.java`), minus its threads and coroutines.
 */
import { frameForWire, CobsFrameReader } from '../protocol/cobs';
import { buildCurrentTimeReply, parseCurrentTimeRequest } from '../protocol/gfdi/currentTime';
import {
  CAPABILITY_FEATURE_CAPABILITIES,
  encodeCapabilities,
  HOST_CAPABILITIES,
  parseCapabilities,
} from '../protocol/gfdi/configuration';
import {
  buildHostInformation,
  parseDeviceInformation,
  type DeviceInformation,
  type HostInformation,
} from '../protocol/gfdi/deviceInformation';
import {
  buildResponse,
  decodeMessage,
  decodeResponse,
  encodeMessage,
  type GfdiMessage,
  type GfdiResponse,
} from '../protocol/gfdi/message';
import {
  MessageType,
  messageTypeName,
  ResponseStatus,
  responseStatusName,
  type ResponseStatusCode,
} from '../protocol/gfdi/messageTypes';
import {
  ChunkStatus,
  encodeChunkAck,
  encodeProtobufChunks,
  parseChunkAck,
  parseProtobufChunk,
  ProtobufReassembler,
} from '../protocol/gfdi/protobufTransfer';
import { encodeSystemEvent, SystemEvent, type SystemEventCode } from '../protocol/gfdi/systemEvent';
import { decodeSmart, describeSmart, encodeSmart, type SmartMessage } from '../protocol/smartProto';
import { withTimeout } from '../util/async';
import { Emitter } from './emitter';
import type { GfdiLink } from './link';

export type SessionState = 'idle' | 'waiting-for-device' | 'handshaking' | 'ready' | 'closed' | 'failed';

export interface ConnectedDevice {
  info: DeviceInformation;
  capabilities: Set<number>;
}

export interface FrameLogEntry {
  id: number;
  time: Date;
  direction: 'in' | 'out';
  type: number;
  name: string;
  payload: Uint8Array;
  /** Extra decoding done for the log, e.g. the protobuf service or response status. */
  note?: string;
}

export interface IncomingProtobufRequest {
  requestId: number;
  message: SmartMessage;
  respond(reply: SmartMessage): Promise<void>;
}

export interface SessionEvents extends Record<string, unknown> {
  state: SessionState;
  frame: FrameLogEntry;
  device: ConnectedDevice;
  protobufRequest: IncomingProtobufRequest;
  error: Error;
}

export interface SessionOptions {
  host: HostInformation;
  /** How long to wait for the whole handshake. The app allows 15 s + 30 s. */
  handshakeTimeoutMs: number;
  /** How long to wait for the device to answer a single message. */
  responseTimeoutMs: number;
}

/** Version number we report to the device; Garmin Drive 4.29.28 is build 42928. */
export const HOST_APP_VERSION = 42928;

export const DEFAULT_SESSION_OPTIONS: SessionOptions = {
  host: { appVersion: HOST_APP_VERSION, bluetoothName: 'Garmin Drive Web', manufacturer: 'Web', model: 'Browser' },
  handshakeTimeoutMs: 45_000,
  responseTimeoutMs: 10_000,
};

/** Room for the GFDI envelope, chunk header and COBS growth inside one device packet. */
const PROTOBUF_CHUNK_OVERHEAD = 32;
const MIN_PROTOBUF_CHUNK = 64;

export class GfdiError extends Error {}

interface ResponseWaiter {
  requestType: number;
  resolve(response: GfdiResponse): void;
  reject(error: Error): void;
}

export class GfdiSession extends Emitter<SessionEvents> {
  private readonly options: SessionOptions;
  private readonly frameReader: CobsFrameReader;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly responseWaiters: ResponseWaiter[] = [];
  private readonly protobufWaiters = new Map<number, (data: Uint8Array) => void>();
  private readonly incomingRequests = new ProtobufReassembler();
  private readonly incomingResponses = new ProtobufReassembler();
  private nextProtobufRequestId = 0;
  private nextLogId = 0;
  private handshake?: { resolve(device: ConnectedDevice): void; reject(error: Error): void };
  private deviceInfo?: DeviceInformation;

  state: SessionState = 'idle';
  device?: ConnectedDevice;

  constructor(
    private readonly link: GfdiLink,
    options: Partial<SessionOptions> = {},
  ) {
    super();
    this.options = { ...DEFAULT_SESSION_OPTIONS, ...options };
    this.frameReader = new CobsFrameReader((error) => this.emit('error', error));
  }

  /** Start listening and wait for the device to complete the handshake. */
  async start(): Promise<ConnectedDevice> {
    this.unsubscribers.push(
      this.link.onReceive((chunk) => this.receiveBytes(chunk)),
      this.link.onDisconnect(() => this.fail(new GfdiError('The device disconnected'))),
    );
    this.setState('waiting-for-device');

    const handshakeDone = new Promise<ConnectedDevice>((resolve, reject) => {
      this.handshake = { resolve, reject };
    });
    return withTimeout(
      handshakeDone,
      this.options.handshakeTimeoutMs,
      () =>
        new GfdiError(
          this.deviceInfo
            ? 'The device stopped responding during the handshake.'
            : 'The device never started the handshake. It may already be talking to another phone.',
        ),
    ).catch((error: Error) => {
      this.fail(error);
      throw error;
    });
  }

  async close(): Promise<void> {
    this.teardown();
    this.setState('closed');
    await this.link.close();
  }

  sendSystemEvent(event: SystemEventCode): Promise<GfdiResponse> {
    return this.request(MessageType.SystemEvent, encodeSystemEvent(event));
  }

  /** Send a message and wait for the device's Response to it. */
  async request(type: number, payload: Uint8Array, timeoutMs = this.options.responseTimeoutMs): Promise<GfdiResponse> {
    const response = new Promise<GfdiResponse>((resolve, reject) => {
      this.responseWaiters.push({ requestType: type, resolve, reject });
    });
    await this.send({ type, payload });
    return withTimeout(response, timeoutMs, () => {
      this.removeWaiter(type);
      return new GfdiError(`No response to ${messageTypeName(type)} within ${timeoutMs / 1000} s`);
    });
  }

  /** Send a protobuf request and wait for the device's protobuf reply. */
  async sendProtobuf(message: SmartMessage, timeoutMs = this.options.responseTimeoutMs): Promise<SmartMessage> {
    const requestId = this.allocateProtobufRequestId();
    const reply = new Promise<Uint8Array>((resolve) => this.protobufWaiters.set(requestId, resolve));
    try {
      await this.sendProtobufChunks(MessageType.ProtobufRequest, requestId, message);
      const data = await withTimeout(reply, timeoutMs, () => new GfdiError('The device did not reply to the protobuf request'));
      return decodeSmart(data);
    } finally {
      this.protobufWaiters.delete(requestId);
    }
  }

  /** Whether the device advertised a Configuration capability bit. */
  hasCapability(bit: number): boolean {
    return this.device?.capabilities.has(bit) ?? false;
  }

  // ─── Receiving ─────────────────────────────────────────────────────────────

  private receiveBytes(chunk: Uint8Array): void {
    for (const raw of this.frameReader.push(chunk)) {
      let message: GfdiMessage;
      try {
        message = decodeMessage(raw);
      } catch (error) {
        this.emit('error', error as Error);
        continue;
      }
      this.log('in', message);
      this.handleMessage(message).catch((error: Error) => this.emit('error', error));
    }
  }

  private async handleMessage(message: GfdiMessage): Promise<void> {
    switch (message.type) {
      case MessageType.Response:
        return this.handleResponse(decodeResponse(message.payload));
      case MessageType.DeviceInformation:
        return this.handleDeviceInformation(message);
      case MessageType.Configuration:
        return this.handleConfiguration(message);
      case MessageType.ProtobufRequest:
      case MessageType.ProtobufResponse:
        return this.handleProtobufChunk(message);
      case MessageType.SystemEvent:
        return this.reply(message);
      case MessageType.CurrentTime:
        return this.reply(message, ResponseStatus.Ack, buildCurrentTimeReply(parseCurrentTimeRequest(message.payload).referenceId));
      case MessageType.AuthNegotiationBegin:
        await this.reply(message, ResponseStatus.UnknownOrNotSupported);
        return this.fail(
          new GfdiError(
            'This device asked for Garmin secure pairing (messages 5101–5112), which this web app does not support yet.',
          ),
        );
      default:
        // Same as the app's "No handler for …" path: tell the device we don't support it.
        return this.reply(message, ResponseStatus.UnknownOrNotSupported);
    }
  }

  private handleResponse(response: GfdiResponse): void {
    const index = this.responseWaiters.findIndex((waiter) => waiter.requestType === response.requestType);
    if (index < 0) return; // a late reply to something that already timed out
    const [waiter] = this.responseWaiters.splice(index, 1);
    waiter!.resolve(response);
  }

  private async handleDeviceInformation(message: GfdiMessage): Promise<void> {
    this.deviceInfo = parseDeviceInformation(message.payload);
    this.setState('handshaking');
    await this.reply(
      message,
      ResponseStatus.Ack,
      buildHostInformation(this.deviceInfo.protocolVersion, this.options.host),
    );
  }

  private async handleConfiguration(message: GfdiMessage): Promise<void> {
    const capabilities = parseCapabilities(message.payload);
    await this.reply(message);
    if (!this.deviceInfo) return; // the app ignores Configuration before Device Information

    try {
      const configurationReply = await this.request(MessageType.Configuration, encodeCapabilities(HOST_CAPABILITIES));
      if (configurationReply.status !== ResponseStatus.Ack) {
        throw new GfdiError(`Device rejected our configuration: ${responseStatusName(configurationReply.status)}`);
      }
    } catch (error) {
      return this.fail(error as Error);
    }
    this.device = { info: this.deviceInfo, capabilities };
    this.setState('ready');
    this.emit('device', this.device);
    this.handshake?.resolve(this.device);

    // Let the device know we're done. Older firmware may not care, so failures are only logged.
    await this.sendSystemEvent(SystemEvent.HandshakeComplete).catch((error: Error) => this.emit('error', error));
  }

  private async handleProtobufChunk(message: GfdiMessage): Promise<void> {
    const chunk = parseProtobufChunk(message.payload);
    const isRequest = message.type === MessageType.ProtobufRequest;
    const reassembler = isRequest ? this.incomingRequests : this.incomingResponses;

    let result = reassembler.accept(chunk);
    if (!isRequest && !this.protobufWaiters.has(chunk.requestId)) {
      result = { status: ChunkStatus.UnknownRequestId };
    }
    await this.reply(
      message,
      ResponseStatus.Ack,
      encodeChunkAck({ requestId: chunk.requestId, dataOffset: chunk.dataOffset, status: result.status }),
    );
    if (!result.complete) return;

    if (!isRequest) {
      this.protobufWaiters.get(chunk.requestId)?.(result.complete);
      return;
    }
    const request = decodeSmart(result.complete);
    this.emit('protobufRequest', {
      requestId: chunk.requestId,
      message: request,
      respond: (reply) => this.sendProtobufChunks(MessageType.ProtobufResponse, chunk.requestId, reply),
    });
  }

  // ─── Sending ───────────────────────────────────────────────────────────────

  private async sendProtobufChunks(type: number, requestId: number, message: SmartMessage): Promise<void> {
    const maxPacket = this.device?.info.maxPacketSize ?? 0;
    const chunkSize = Math.max(MIN_PROTOBUF_CHUNK, maxPacket - PROTOBUF_CHUNK_OVERHEAD);
    for (const chunk of encodeProtobufChunks(requestId, encodeSmart(message), chunkSize)) {
      const response = await this.request(type, chunk);
      if (response.status !== ResponseStatus.Ack) {
        throw new GfdiError(`Device does not support this protobuf message (${responseStatusName(response.status)})`);
      }
      const ack = parseChunkAck(response.body);
      if (ack.status !== ChunkStatus.NoError && ack.status !== ChunkStatus.DuplicatePacket) {
        throw new GfdiError(`Device rejected protobuf chunk (status ${ack.status})`);
      }
    }
  }

  private reply(request: GfdiMessage, status: ResponseStatusCode = ResponseStatus.Ack, body?: Uint8Array): Promise<void> {
    return this.send(buildResponse(request, status, body));
  }

  private async send(message: GfdiMessage): Promise<void> {
    this.log('out', message);
    await this.link.send(frameForWire(encodeMessage(message)));
  }

  // ─── Housekeeping ──────────────────────────────────────────────────────────

  private allocateProtobufRequestId(): number {
    const id = this.nextProtobufRequestId;
    this.nextProtobufRequestId = (id + 1) & 0xffff;
    return id;
  }

  private removeWaiter(type: number): void {
    const index = this.responseWaiters.findIndex((waiter) => waiter.requestType === type);
    if (index >= 0) this.responseWaiters.splice(index, 1);
  }

  private log(direction: 'in' | 'out', message: GfdiMessage): void {
    this.emit('frame', {
      id: this.nextLogId++,
      time: new Date(),
      direction,
      type: message.type,
      name: messageTypeName(message.type),
      payload: message.payload,
      note: describeFrame(message),
    });
  }

  private setState(state: SessionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }

  private fail(error: Error): void {
    if (this.state === 'failed' || this.state === 'closed') return;
    this.teardown();
    this.handshake?.reject(error);
    for (const waiter of this.responseWaiters.splice(0)) waiter.reject(error);
    this.emit('error', error);
    this.setState('failed');
  }

  private teardown(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}

/** Best-effort decoding of a frame for the packet log. Never throws. */
function describeFrame(message: GfdiMessage): string | undefined {
  try {
    if (message.type === MessageType.Response) {
      const response = decodeResponse(message.payload);
      return `${responseStatusName(response.status)} for ${messageTypeName(response.requestType)}`;
    }
    if (message.type === MessageType.ProtobufRequest || message.type === MessageType.ProtobufResponse) {
      const chunk = parseProtobufChunk(message.payload);
      const isWhole = chunk.dataOffset === 0 && chunk.data.length === chunk.totalLength;
      const what = isWhole ? describeSmart(decodeSmart(chunk.data)) : `${chunk.data.length} of ${chunk.totalLength} bytes`;
      return `#${chunk.requestId} ${what}`;
    }
    if (message.type === MessageType.Configuration) {
      const capabilities = parseCapabilities(message.payload);
      const featureCapabilities = capabilities.has(CAPABILITY_FEATURE_CAPABILITIES) ? ', protobuf capabilities' : '';
      return `${capabilities.size} capability bits${featureCapabilities}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
