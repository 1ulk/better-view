/**
 * Fans incoming bytes out to listeners. Bytes that arrive before anyone is
 * listening are held back and replayed to the first listener, because a
 * device may start talking the moment its channel opens.
 */
export class ReceiveHub {
  private readonly listeners = new Set<(chunk: Uint8Array) => void>();
  private readonly backlog: Uint8Array[] = [];

  deliver(chunk: Uint8Array): void {
    if (this.listeners.size === 0) {
      this.backlog.push(chunk);
      return;
    }
    for (const listener of this.listeners) listener(chunk);
  }

  subscribe(listener: (chunk: Uint8Array) => void): () => void {
    this.listeners.add(listener);
    for (const chunk of this.backlog.splice(0)) listener(chunk);
    return () => this.listeners.delete(listener);
  }
}

/** A set of no-argument callbacks, e.g. for disconnect notifications. */
export class Signal {
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  fire(): void {
    for (const listener of this.listeners) listener();
  }
}
