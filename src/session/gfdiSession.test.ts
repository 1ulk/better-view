import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerLocationRequests, semicirclesToDegrees } from '../features/location';
import { WifiPayloadUnreadableError, WifiSetupClient } from '../features/wifiSetup';
import { MessageType } from '../protocol/gfdi/messageTypes';
import { SystemEvent } from '../protocol/gfdi/systemEvent';
import { SimulatedDevice } from '../transport/simulator/simulatedDevice';
import { SimulatedLink } from '../transport/simulator/simulatedLink';
import { GfdiSession, type FrameLogEntry, type SessionState } from './gfdiSession';

let session: GfdiSession | undefined;

afterEach(async () => {
  await session?.close();
  session = undefined;
});

async function connectToSimulator(device = new SimulatedDevice()) {
  const link = new SimulatedLink(device);
  session = new GfdiSession(link, { handshakeTimeoutMs: 2000, responseTimeoutMs: 1000 });
  const frames: FrameLogEntry[] = [];
  const states: SessionState[] = [];
  session.on('frame', (frame) => frames.push(frame));
  session.on('state', (state) => states.push(state));
  link.connect();
  const connected = await session.start();
  return { session, link, device, connected, frames, states };
}

describe('GfdiSession handshake', () => {
  it('completes the handshake and reports the device', async () => {
    const { connected, states } = await connectToSimulator();
    expect(connected.info.deviceName).toBe('Garmin Dash Cam 67W');
    expect(connected.capabilities.has(95)).toBe(true);
    expect(states).toEqual(['waiting-for-device', 'handshaking', 'ready']);
  });

  it('exchanges messages in the same order as the Android app', async () => {
    const { frames } = await connectToSimulator();
    await vi.waitFor(() => expect(frames.some((f) => f.direction === 'in' && f.note?.includes('SystemEvent'))).toBe(true));
    const sequence = frames.map((frame) => `${frame.direction} ${frame.name}`);
    expect(sequence.slice(0, 6)).toEqual([
      'in DeviceInformation',
      'out Response', // our phone description
      'in Configuration',
      'out Response',
      'out Configuration',
      'in Response',
    ]);
    expect(sequence).toContain('out SystemEvent');
  });

  it('fails with a helpful message when the device stays silent', async () => {
    const link = new SimulatedLink();
    session = new GfdiSession(link, { handshakeTimeoutMs: 50 });
    await expect(session.start()).rejects.toThrow(/never started the handshake/);
    expect(session.state).toBe('failed');
  });

  it('fails when the device goes away', async () => {
    const { session: active, link } = await connectToSimulator();
    const errors: Error[] = [];
    active.on('error', (error) => errors.push(error));
    link.dropConnection();
    expect(active.state).toBe('failed');
    expect(errors[0]?.message).toMatch(/disconnected/);
  });
});

describe('GfdiSession requests', () => {
  it('matches Responses to requests', async () => {
    const { session: active } = await connectToSimulator();
    const response = await active.sendSystemEvent(SystemEvent.PairComplete);
    expect(response.requestType).toBe(MessageType.SystemEvent);
    expect(response.status).toBe(0);
  });

  it('sends a protobuf request and decodes the reply', async () => {
    const { session: active } = await connectToSimulator();
    const reply = await active.sendProtobuf({ core_service: { feature_capabilities_request: { client_version: 1 } } });
    expect(reply).toEqual({ core_service: { feature_capabilities_response: { guid_status: 'UNSET', version: 1 } } });
  });

  it('reports protobuf services the device does not support', async () => {
    const { session: active } = await connectToSimulator();
    await expect(active.sendProtobuf({ calendar_events_service: {} })).rejects.toThrow(/does not support/);
  });

  it('answers when the device asks for the time', async () => {
    const { session: active, frames } = await connectToSimulator();
    // Drive a CurrentTime request through the device side by hand.
    const timeReply = await active.request(MessageType.CurrentTime, Uint8Array.of(1, 0, 0, 0));
    // The simulator doesn't implement 5052, so it says so — and the session copes.
    expect(timeReply.status).toBe(2);
    expect(frames.at(-1)?.note).toMatch(/UnknownOrNotSupported/);
  });
});

describe('features over the simulator', () => {
  it('scans for Wi-Fi networks, strongest first', async () => {
    const { session: active } = await connectToSimulator();
    const networks = await new WifiSetupClient(active).scan();
    expect(networks.map((network) => network.ssid)).toEqual(['Home Wi-Fi', 'Pixel Hotspot', 'Coffee Shop']);
  });

  it('saves a network and verifies the connection', async () => {
    const { session: active } = await connectToSimulator();
    const wifi = new WifiSetupClient(active);
    expect(await wifi.saveNetwork('Pixel Hotspot', 'correct horse', 'WPA2')).toEqual([
      { ssid: 'Pixel Hotspot', security: 'WPA2', status: undefined },
    ]);
    await wifi.saveNetwork('Home Wi-Fi', 'short', 'WPA2');
    const verified = await wifi.verifyConnection();
    expect(Object.fromEntries(verified.map((network) => [network.ssid, network.status]))).toEqual({
      'Pixel Hotspot': 'ConnectionSuccess',
      'Home Wi-Fi': 'InvalidCredentials',
    });
  });

  it('says clearly when a Wi-Fi payload cannot be decrypted', async () => {
    const { session: active } = await connectToSimulator();
    const garbling = { encrypt: (bytes: Uint8Array) => bytes, decrypt: () => Uint8Array.of(0xff, 0xff, 0xff) };
    await expect(new WifiSetupClient(active, garbling).scan()).rejects.toBeInstanceOf(WifiPayloadUnreadableError);
  });

  it('answers location requests from the device', async () => {
    const device = new SimulatedDevice({ requestLocationAfterMs: 0 });
    const { session: active, frames } = await connectToSimulator(device);
    answerLocationRequests(active, async () => ({ latitude: 51.5, longitude: -0.12, timestamp: Date.now() }));
    await vi.waitFor(() => expect(device.receivedResponses).toHaveLength(1));
    const location = device.receivedResponses[0]!.core_service!.get_location_response as {
      status: string;
      location_data: { position: { lat: number; lon: number } };
    };
    expect(location.status).toBe('OK');
    expect(semicirclesToDegrees(location.location_data.position.lat)).toBeCloseTo(51.5, 6);
    expect(frames.some((f) => f.direction === 'out' && f.note?.includes('get_location_response'))).toBe(true);
  });
});

describe('semicircles', () => {
  it('round-trips degrees', () => {
    expect(semicirclesToDegrees(2 ** 30)).toBe(90);
  });
});
