/**
 * A byte pipe that carries COBS-framed GFDI traffic.
 *
 * The session doesn't care whether the bytes travel over Web Bluetooth (with
 * or without multi-link handles) or to the in-browser simulator.
 */
export interface GfdiLink {
  /** Human-readable description, e.g. "Dash Cam 67W via Multi-link (V2)". */
  readonly description: string;
  /** Send already-framed bytes (`00 <cobs> 00`). Resolves once written. */
  send(data: Uint8Array): Promise<void>;
  /** Subscribe to raw incoming bytes. Returns an unsubscribe function. */
  onReceive(listener: (chunk: Uint8Array) => void): () => void;
  /** Subscribe to the link going away (device switched off, out of range, …). */
  onDisconnect(listener: () => void): () => void;
  close(): Promise<void>;
}
