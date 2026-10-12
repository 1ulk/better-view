/**
 * Garmin's CRC-16, processed one nibble at a time.
 *
 * This is CRC-16/ARC (reflected polynomial 0xA001, initial value 0). The nibble
 * table and the update step are copied from the app's `d55.b(int, byte)`.
 */
const NIBBLE_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
];

function updateNibble(crc: number, nibble: number): number {
  return ((crc >> 4) & 0x0fff) ^ NIBBLE_TABLE[crc & 0xf]! ^ NIBBLE_TABLE[nibble & 0xf]!;
}

export function crc16(data: Uint8Array, initial = 0): number {
  let crc = initial;
  for (const byte of data) {
    crc = updateNibble(crc, byte);
    crc = updateNibble(crc, byte >> 4);
  }
  return crc;
}
