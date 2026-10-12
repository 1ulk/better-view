import { afterEach, describe, expect, it } from 'vitest';
import { FakeGarminBle } from '../../tests/fakes/fakeGarminBle';
import { GfdiSession } from '../session/gfdiSession';
import { NoGfdiServiceError, WebBluetoothLink } from './webBluetoothLink';

let session: GfdiSession | undefined;

afterEach(async () => {
  await session?.close();
  session = undefined;
});

async function handshakeOver(device: FakeGarminBle) {
  const link = await WebBluetoothLink.open(device, { managementTimeoutMs: 200 });
  session = new GfdiSession(link, { handshakeTimeoutMs: 2000, responseTimeoutMs: 1000 });
  const connected = await session.start();
  return { link, connected };
}

describe('WebBluetoothLink', () => {
  it('opens a multi-link GFDI channel and completes the handshake', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link' });
    const { link, connected } = await handshakeOver(device);
    expect(link.description).toBe('Fake Garmin via Multi-link (V2)');
    expect(connected.info.bluetoothName).toBe('Dash Cam 67W');
  });

  it('prefixes GFDI writes with the channel handle and respects the write size', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link' });
    await handshakeOver(device);
    const gfdiWrites = device.send.writes.filter((write) => write[0] !== 0);
    expect(gfdiWrites.length).toBeGreaterThan(0);
    expect(gfdiWrites.every((write) => write[0] === 5 && write.length <= 20)).toBe(true);
  });

  it('closes stale channels before registering, like Gadgetbridge', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link' });
    await handshakeOver(device);
    const managementTypes = device.send.writes.filter((write) => write[0] === 0).map((write) => write[1]);
    expect(managementTypes).toEqual([5, 0]); // CloseAll, then Register
  });

  it('ignores management messages addressed to other apps', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link', chatterForOtherClients: true });
    const { connected } = await handshakeOver(device);
    expect(connected.info.deviceName).toContain('Dash Cam');
  });

  it('reports a refused channel', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link', registrationStatus: 1 });
    await expect(WebBluetoothLink.open(device, { managementTimeoutMs: 200 })).rejects.toThrow(/refused.*status 1/);
  });

  it('talks plain GFDI on the older V1 layout', async () => {
    const device = new FakeGarminBle({ layout: 'v1' });
    const { link } = await handshakeOver(device);
    expect(link.profile.multiLink).toBe(false);
    expect(device.send.writes.every((write) => write.length <= 20)).toBe(true);
  });

  it('lists what the device offers when it has no GFDI service', async () => {
    const device = new FakeGarminBle({ layout: 'none' });
    const error = await WebBluetoothLink.open(device).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NoGfdiServiceError);
    expect((error as NoGfdiServiceError).servicesFound).toEqual(['0000180f-0000-1000-8000-00805f9b34fb']);
  });

  it('tells the session when the device disconnects', async () => {
    const device = new FakeGarminBle({ layout: 'multi-link' });
    await handshakeOver(device);
    device.gatt.disconnect();
    expect(session!.state).toBe('failed');
  });
});
