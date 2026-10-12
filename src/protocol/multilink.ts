/**
 * Garmin BLE "multi-link" (ML) transport.
 *
 * Modern Garmin devices expose one GATT service with pairs of characteristics.
 * Every write/notification starts with a one-byte *handle*. Handle 0 is a
 * management channel used to open logical channels; GFDI is opened as
 * service 1 and then gets its own handle.
 *
 * The Garmin Drive app does this in its native library (libgecko.so). That
 * library contains the multi-link service and characteristic UUIDs, but the
 * message layout below comes from Gadgetbridge's open-source Garmin support
 * (`CommunicatorV2`) and has not yet been checked against the disassembly.
 */
import { ByteReader, ByteWriter, chunkBytes, concatBytes } from './bytes';

export const ManagementType = {
  RegisterRequest: 0,
  RegisterResponse: 1,
  CloseHandleRequest: 2,
  CloseHandleResponse: 3,
  UnknownHandle: 4,
  CloseAllRequest: 5,
  CloseAllResponse: 6,
  UnknownRequest: 7,
  UnknownResponse: 8,
} as const;

/** Logical services that can be opened over multi-link. */
export const MultiLinkService = {
  Gfdi: 1,
  Registration: 4,
} as const;

export const MANAGEMENT_HANDLE = 0;

/** Identifies this app to the device. Any 64-bit value works; the device echoes it back. */
export const DEFAULT_CLIENT_ID = 0x7765_6264_7276n; // "wbdrv"

export function encodeCloseAll(clientId: bigint = DEFAULT_CLIENT_ID): Uint8Array {
  return new ByteWriter()
    .u8(MANAGEMENT_HANDLE)
    .u8(ManagementType.CloseAllRequest)
    .u64(clientId)
    .u16(0)
    .toBytes();
}

export function encodeRegister(
  service: number,
  clientId: bigint = DEFAULT_CLIENT_ID,
  reliable = false,
): Uint8Array {
  return new ByteWriter()
    .u8(MANAGEMENT_HANDLE)
    .u8(ManagementType.RegisterRequest)
    .u64(clientId)
    .u16(service)
    .u8(reliable ? 2 : 0)
    .toBytes();
}

export type ManagementMessage =
  | { type: typeof ManagementType.RegisterResponse; clientId: bigint; service: number; status: number; handle?: number }
  | { type: typeof ManagementType.CloseAllResponse; clientId: bigint }
  | { type: number; clientId: bigint };

/** Parse a notification that arrived on handle 0. */
export function parseManagementMessage(data: Uint8Array): ManagementMessage {
  const reader = new ByteReader(data);
  if (reader.u8() !== MANAGEMENT_HANDLE) throw new Error('Not a management message');
  const type = reader.u8();
  const clientId = reader.u64();

  if (type === ManagementType.RegisterResponse) {
    const service = reader.u16();
    const status = reader.u8();
    const handle = status === 0 && reader.remaining > 0 ? reader.u8() : undefined;
    return { type, clientId, service, status, handle };
  }
  return { type, clientId };
}

/** Prefix a chunk of GFDI bytes with its channel handle, splitting to fit the write size. */
export function splitForHandle(handle: number, data: Uint8Array, maxWriteSize: number): Uint8Array[] {
  // One byte of every write goes to the handle.
  return chunkBytes(data, maxWriteSize - 1).map((piece) => concatBytes(Uint8Array.of(handle), piece));
}
