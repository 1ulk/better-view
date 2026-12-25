import { describe, expect, it, vi } from 'vitest';
import type { CameraBluetooth } from '../bluetooth/cameraBluetooth';
import { NETWORK_INFO_CHARACTERISTIC, WIFI_ON_CHARACTERISTIC } from '../bluetooth/cameraWifi';
import { fromHex } from '../../tests/hex';
import { runConnectFlow, runJoinFlow, type ConnectStep } from './connectFlow';

const NETWORK_INFO = fromHex(
  '02 00 00 00 00 01 54 45 53 54 70 61 73 73 30 31 44 43 20 4D 69 6E 69 32 2D 30 30 30 30 31 00',
);

/** A camera reachable over Bluetooth, with its hotspot off until told otherwise. */
function fakeCamera({ wifiOn = false } = {}) {
  const state = { wifiOn, disconnected: false };
  const bluetooth: CameraBluetooth = {
    name: 'Front',
    read: async (_service, characteristic) => {
      if (characteristic === NETWORK_INFO_CHARACTERISTIC) return new DataView(NETWORK_INFO.buffer);
      if (characteristic === WIFI_ON_CHARACTERISTIC) return new DataView(Uint8Array.of(state.wifiOn ? 1 : 0).buffer);
      throw new Error('not present');
    },
    write: async (_service, characteristic, value) => {
      if (characteristic === WIFI_ON_CHARACTERISTIC) state.wifiOn = value[0] === 1;
    },
    disconnect: async () => {
      state.disconnected = true;
    },
  };
  return { bluetooth, state };
}

describe('runConnectFlow', () => {
  it('switches the hotspot on, joins it and waits for the camera to answer', async () => {
    const camera = fakeCamera();
    const steps: ConnectStep[] = [];
    const joinWifi = vi.fn(async () => undefined);
    let answers = 0;
    const openFootage = vi.fn(async () => {
      if (++answers < 3) throw new Error('not yet');
    });

    const result = await runConnectFlow({
      connectBluetooth: async () => camera.bluetooth,
      joinWifi,
      openFootage,
      onStep: (step) => steps.push(step),
      footageRetryMs: 1,
    });

    expect(steps).toEqual(['finding', 'reading', 'switching-on', 'joining', 'waiting', 'connected']);
    expect(camera.state.wifiOn).toBe(true);
    expect(joinWifi).toHaveBeenCalledWith({ ssid: 'DC Mini2-00001', password: 'TESTpass01', mac: '02:00:00:00:00:01' });
    expect(openFootage).toHaveBeenCalledTimes(3);
    expect(openFootage).toHaveBeenCalledWith(result.network);
    expect(result.network.ssid).toBe('DC Mini2-00001');
    expect(result.linkedCameras).toEqual([]);
  });

  it('leaves the hotspot alone when it is already on', async () => {
    const camera = fakeCamera({ wifiOn: true });
    const steps: ConnectStep[] = [];
    await runConnectFlow({
      connectBluetooth: async () => camera.bluetooth,
      joinWifi: async () => undefined,
      openFootage: async () => undefined,
      onStep: (step) => steps.push(step),
    });
    expect(steps).not.toContain('switching-on');
  });

  it('gives up when the camera never answers, and lets go of Bluetooth', async () => {
    const camera = fakeCamera();
    await expect(
      runConnectFlow({
        connectBluetooth: async () => camera.bluetooth,
        joinWifi: async () => undefined,
        openFootage: async () => {
          throw new Error('camera not answering');
        },
        onStep: () => undefined,
        footageAttempts: 3,
        footageRetryMs: 1,
      }),
    ).rejects.toThrow('camera not answering');
    expect(camera.state.disconnected).toBe(true);
  });
});

describe('cancelling', () => {
  it('stops before joining and lets go of Bluetooth', async () => {
    const camera = fakeCamera({ wifiOn: true });
    const controller = new AbortController();
    const joinWifi = vi.fn(async () => undefined);
    await expect(
      runConnectFlow({
        connectBluetooth: async () => camera.bluetooth,
        joinWifi,
        openFootage: async () => undefined,
        onStep: (step) => step === 'reading' && controller.abort(),
        signal: controller.signal,
      }),
    ).rejects.toThrow('Cancelled');
    expect(joinWifi).not.toHaveBeenCalled();
    expect(camera.state.disconnected).toBe(true);
  });
});

describe('runJoinFlow', () => {
  it('joins a linked camera it already knows the Wi-Fi details of', async () => {
    const linked = { ssid: 'DC67W-00002', password: 'TESTpass02', mac: '00:00:00:00:00:01' };
    const steps: ConnectStep[] = [];
    const joinWifi = vi.fn(async () => undefined);
    const openFootage = vi.fn(async () => undefined);
    await runJoinFlow(linked, { joinWifi, openFootage, onStep: (step) => steps.push(step) });
    expect(steps).toEqual(['joining', 'waiting', 'connected']);
    expect(joinWifi).toHaveBeenCalledWith(linked);
    expect(openFootage).toHaveBeenCalledWith(linked);
  });

  it("doesn't wait for footage when the hotspot can't be joined", async () => {
    const openFootage = vi.fn(async () => undefined);
    const joinWifi = async () => {
      throw new Error("Couldn't find the camera's Wi-Fi");
    };
    await expect(
      runJoinFlow({ ssid: 'DC67W-00002', password: 'TESTpass02', mac: '' }, { joinWifi, openFootage, onStep: () => undefined }),
    ).rejects.toThrow("Couldn't find");
    expect(openFootage).not.toHaveBeenCalled();
  });
});
