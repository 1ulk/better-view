/** Reject with `makeError()` if `promise` hasn't settled within `ms` milliseconds. */
export function withTimeout<T>(promise: Promise<T>, ms: number, makeError: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(makeError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The error a cancelled operation rejects with; the UI doesn't show it as a failure. */
export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

export const isCancelled = (error: unknown): boolean =>
  error instanceof CancelledError || (error instanceof Error && /cancel/i.test(error.message));

/**
 * Settle with `promise`, or reject with CancelledError as soon as `signal`
 * aborts, after calling `onAbort` to stop the underlying work.
 */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined, onAbort?: () => void): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    onAbort?.();
    return Promise.reject(new CancelledError());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      onAbort?.();
      reject(new CancelledError());
    };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Throw CancelledError if `signal` has aborted. */
export function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new CancelledError();
}

/** Call `attempt` until it succeeds, waiting `delayMs` between tries; rethrows the last error. */
export async function retry<T>(
  attempt: () => Promise<T>,
  { attempts, delayMs, signal }: { attempts: number; delayMs: number; signal?: AbortSignal },
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    throwIfCancelled(signal);
    try {
      return await abortable(attempt(), signal);
    } catch (error) {
      lastError = error;
      if (i < attempts - 1) await abortable(sleep(delayMs), signal);
    }
  }
  throw lastError;
}
