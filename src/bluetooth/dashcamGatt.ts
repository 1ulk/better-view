/**
 * The dash cam's Bluetooth GATT layout, recovered from libgecko.so.
 *
 * Each `dashcam::device::request::ble::c<Name>ServiceId` /
 * `c<Name>CharacteristicId` constant is initialised next to its UUID string
 * in one static initialiser; pairing them up gives this table. It checks out
 * against the two standard entries (GAP = 0x1800, friendly name = 0x2A00).
 *
 * Which service a characteristic belongs to follows the UUID numbering, and
 * is confirmed for several by the request builders (e.g. Volume and FormatSD
 * are requested on the Misc service, VehicleHeight on ADAS).
 *
 * Not yet known: how each value is encoded. `MultiLensResolution` and
 * `MultiExposureValue` exist but their UUIDs aren't spelled out as strings.
 */

/** ABD2xxxx-81B1-4429-BC15-EB4869827151 for a 16-bit id. */
export function garminUuid(shortId: number): string {
  return `abd2${shortId.toString(16).padStart(4, '0')}-81b1-4429-bc15-eb4869827151`;
}

export interface DashcamCharacteristic {
  uuid: string;
  name: string;
}

export interface DashcamService {
  uuid: string;
  name: string;
  characteristics: DashcamCharacteristic[];
}

const service = (shortId: number, name: string, characteristics: Array<[number, string]>): DashcamService => ({
  uuid: garminUuid(shortId),
  name,
  characteristics: characteristics.map(([id, characteristicName]) => ({ uuid: garminUuid(id), name: characteristicName })),
});

export const DASHCAM_GATT: readonly DashcamService[] = [
  service(0x3100, 'Audio & video', [
    [0x3101, 'Audio mode'],
    [0x3102, 'Snapshot trigger'],
    [0x3103, 'Video recording trigger'],
    [0x3104, 'RTC date/time'],
    [0x3105, 'Date/time UTC offset'],
    [0x3106, 'Resolution'],
    [0x3107, 'Speed overlay'],
    [0x3108, 'Location overlay'],
    [0x3109, 'Date/time overlay'],
    [0x310a, 'Speed units'],
    [0x310b, 'Date format'],
    [0x310c, 'Time format'],
    [0x310d, 'Promptly delete videos'],
    [0x310e, 'Video flip'],
    [0x310f, 'Video mirror'],
    [0x3110, 'Exposure value'],
    [0x3111, 'Video status'],
  ]),
  service(0x3120, 'Wireless', [
    [0x3121, 'Wi-Fi on'],
    [0x3122, 'BLE power'],
    [0x3123, 'BLE pairing mode'],
  ]),
  service(0x3130, 'Misc', [
    [0x3131, 'Device firmware'],
    [0x3132, 'Volume'],
    [0x3133, 'Brightness'],
    [0x3134, 'Color mode'],
    [0x3135, 'Sync camera'],
    [0x3136, 'Format SD'],
    [0x3137, 'Restore defaults'],
    [0x3138, 'Travelapse'],
    [0x3139, 'Event detection'],
    [0x313a, 'Record after power loss'],
    [0x313b, 'Parking mode valid'],
    [0x313c, 'Parking mode on'],
    [0x313d, 'Parking mode duration'],
    [0x313e, 'Incident detection sensitivity'],
    [0x313f, 'Dash cam presence (DCx5)'],
    [0x3140, 'Friendly name'],
    [0x3141, 'SD error'],
    [0x3142, 'Incident detected'],
    [0x3143, 'Voice locale'],
    [0x3144, 'Reboot camera'],
    [0x3145, 'Safety camera alerts'],
    [0x3146, 'Notify'],
    [0x3147, 'Wake word'],
    [0x3148, 'Parking mode sensitivity'],
    [0x3149, 'Theft alert mode'],
  ]),
  service(0x3150, 'Network', [
    [0x3151, 'Network info'],
    [0x3152, 'Network member info'],
  ]),
  service(0x3170, 'Driver assistance (ADAS)', [
    [0x3171, 'Horizontal placement'],
    [0x3172, 'Vehicle height'],
    [0x3173, 'Collision sensitivity'],
    [0x3174, 'Go alert'],
    [0x3175, 'Lane departure'],
    [0x3176, 'Blind spot'],
    [0x3177, 'Turn signal'],
    [0x3178, 'Proximity side'],
  ]),
  service(0x3180, 'File system', [
    [0x3181, 'File size'],
    [0x3182, 'File read'],
  ]),
  service(0x3190, 'GPS', [[0x3191, 'Position injection']]),
  service(0x31b0, 'Bluetooth', [
    [0x31b1, 'Bluetooth MAC address'],
    [0x31b2, 'Bluetooth pairing'],
    [0x31b3, 'Bluetooth status'],
  ]),
  service(0x31c0, 'Parking guard', [
    [0x31c1, 'Auto start'],
    [0x31c2, 'Detect motion'],
    [0x31c3, 'Monitor time'],
    [0x31c4, 'Record before incident'],
    [0x31c5, 'Status'],
    [0x31c6, 'Run on battery'],
  ]),
];

/** Every dash cam service UUID, for the browser's `optionalServices`. */
export const DASHCAM_SERVICE_UUIDS: readonly string[] = DASHCAM_GATT.map((entry) => entry.uuid);

/** uuid → "Service name" or "Service name: Characteristic name". */
export const DASHCAM_NAMES: ReadonlyMap<string, string> = new Map(
  DASHCAM_GATT.flatMap((entry) => [
    [entry.uuid, `Dash cam: ${entry.name}`] as const,
    ...entry.characteristics.map((characteristic) => [characteristic.uuid, characteristic.name] as const),
  ]),
);
