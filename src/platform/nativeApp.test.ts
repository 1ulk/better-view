import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraWifi, joinCameraWifi } from './nativeApp';

const plugin = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn(), status: vi.fn(), addListener: vi.fn() }));
vi.mock('@capacitor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@capacitor/core')>()),
  registerPlugin: () => plugin,
}));

const network = { ssid: 'DC Mini2-12345', password: '0123456789' };

describe('joinCameraWifi', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(CameraWifi.connect).mockReset();
    vi.mocked(CameraWifi.disconnect).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('cancels the pending join without retrying it', async () => {
    const connect = vi.mocked(CameraWifi.connect).mockImplementation(() => new Promise(() => undefined));
    const disconnect = vi.mocked(CameraWifi.disconnect).mockResolvedValue(undefined);
    const controller = new AbortController();

    const pending = joinCameraWifi(network, controller.signal);
    controller.abort();

    await expect(pending).rejects.toThrow('Cancelled');
    expect(connect).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('retries a failed join once', async () => {
    vi.useFakeTimers();
    const connect = vi.mocked(CameraWifi.connect);
    connect.mockRejectedValueOnce(new Error('not yet')).mockResolvedValueOnce({ bound: true });

    const pending = joinCameraWifi(network);
    const resolved = expect(pending).resolves.toEqual({ bound: true });
    await vi.advanceTimersByTimeAsync(3000);

    await resolved;
    expect(connect).toHaveBeenCalledTimes(2);
  });
});
