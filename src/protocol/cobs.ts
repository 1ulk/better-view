/**
 * Consistent Overhead Byte Stuffing (COBS).
 *
 * GFDI frames on the wire look like `00 <cobs-encoded message> 00`: COBS removes
 * every zero byte from the message so a zero can mark where frames start and end.
 * See `e54.java` (incoming stream) and `i37.S()` (decoder) in the APK.
 */

export class CobsDecodeError extends Error {}

/** COBS-encode `data` (without delimiters). */
export function cobsEncode(data: Uint8Array): Uint8Array {
  const output: number[] = [0]; // placeholder for the first code byte
  let codeIndex = 0;
  let code = 1;

  const finishBlock = () => {
    output[codeIndex] = code;
    codeIndex = output.length;
    output.push(0);
    code = 1;
  };

  for (const byte of data) {
    if (byte === 0) {
      finishBlock();
      continue;
    }
    output.push(byte);
    code++;
    if (code === 0xff) finishBlock();
  }
  output[codeIndex] = code;
  return Uint8Array.from(output);
}

/** Decode a COBS block (without delimiters). */
export function cobsDecode(encoded: Uint8Array): Uint8Array {
  const output: number[] = [];
  let index = 0;
  while (index < encoded.length) {
    const code = encoded[index]!;
    if (code === 0) throw new CobsDecodeError(`Unexpected zero byte at offset ${index}`);
    const blockEnd = index + code;
    if (blockEnd > encoded.length) throw new CobsDecodeError('Block runs past the end of the frame');
    for (let i = index + 1; i < blockEnd; i++) output.push(encoded[i]!);
    index = blockEnd;
    // A block shorter than 255 stands for "data, then a zero" - except at the very end.
    if (code < 0xff && index < encoded.length) output.push(0);
  }
  return Uint8Array.from(output);
}

/** Wrap a message for the wire: `00 <cobs> 00`. */
export function frameForWire(message: Uint8Array): Uint8Array {
  const encoded = cobsEncode(message);
  const framed = new Uint8Array(encoded.length + 2);
  framed.set(encoded, 1);
  return framed;
}

/**
 * Collects bytes as they arrive (BLE delivers them in small pieces) and emits
 * each complete, decoded message.
 */
export class CobsFrameReader {
  private buffer: number[] = [];

  /** `onCorruptFrame` is told about frames that fail to decode; they are dropped. */
  constructor(private readonly onCorruptFrame: (error: CobsDecodeError) => void = () => {}) {}

  /** Feed raw bytes; returns every message completed by this chunk. */
  push(chunk: Uint8Array): Uint8Array[] {
    const messages: Uint8Array[] = [];
    for (const byte of chunk) {
      if (byte !== 0) {
        this.buffer.push(byte);
        continue;
      }
      // A zero ends the current frame. Back-to-back zeros (end of one frame,
      // start of the next) leave an empty buffer, which we simply skip.
      if (this.buffer.length > 0) {
        try {
          messages.push(cobsDecode(Uint8Array.from(this.buffer)));
        } catch (error) {
          if (!(error instanceof CobsDecodeError)) throw error;
          this.onCorruptFrame(error);
        }
        this.buffer = [];
      }
    }
    return messages;
  }

  reset(): void {
    this.buffer = [];
  }
}
