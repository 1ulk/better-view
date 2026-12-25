import { describe, expect, it, vi } from 'vitest';
import { abortable, CancelledError, isCancelled, retry } from './async';

describe('abortable', () => {
  it('passes the result through when nothing is cancelled', async () => {
    await expect(abortable(Promise.resolve(3), new AbortController().signal)).resolves.toBe(3);
  });

  it('rejects straight away on cancel and stops the work', async () => {
    const controller = new AbortController();
    const stop = vi.fn();
    const pending = abortable(new Promise(() => undefined), controller.signal, stop);
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(CancelledError);
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('retry', () => {
  it('stops waiting for an in-flight attempt once cancelled', async () => {
    const controller = new AbortController();
    const attempt = vi.fn(() => new Promise(() => undefined));
    const pending = retry(attempt, { attempts: 1, delayMs: 0, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(CancelledError);
    expect(attempt).toHaveBeenCalledOnce();
  });

  it('stops retrying once cancelled', async () => {
    const controller = new AbortController();
    const attempt = vi.fn(async () => {
      controller.abort();
      throw new Error('not yet');
    });
    await expect(retry(attempt, { attempts: 5, delayMs: 1000, signal: controller.signal })).rejects.toBeInstanceOf(
      CancelledError,
    );
    expect(attempt).toHaveBeenCalledOnce();
  });
});

describe('isCancelled', () => {
  it("recognises our own and the native plugins' cancellations", () => {
    expect(isCancelled(new CancelledError())).toBe(true);
    expect(isCancelled(new Error('Cancelled'))).toBe(true);
    expect(isCancelled(new Error('camera not answering'))).toBe(false);
  });
});
