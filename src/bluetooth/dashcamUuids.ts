/**
 * Bluetooth UUIDs Garmin dash cams use, recovered from the Garmin Drive app.
 *
 * - Product UUIDs: what cameras advertise so the app can tell them apart
 *   (from the `am2` enum in the Java code). The app also accepts each one with
 *   all 16 bytes reversed, because some firmware advertises it that way round.
 * - `ABD22800`: Garmin's "automotive multi-link" service, the same multi-link
 *   transport Garmin uses on watches (`6A4E2800`) under an automotive UUID.
 *   Named `multilink::cAutomotiveMultilinkBleServiceId` in libgecko.so.
 * - `ABD2xxxx` UUIDs are built at runtime from 16-bit ids
 *   ("ABD2" + id + "-81B1-4429-BC15-EB4869827151"); about 80 such ids
 *   (`ABD231xx`) are spelled out in the library.
 */

export interface CameraProduct {
  codename: string;
  description: string;
  uuid: string;
}

/** Garmin's internal codenames for camera product lines ("ROCKET" protocol family). */
export const CAMERA_PRODUCTS: readonly CameraProduct[] = [
  { codename: 'DriveCam', description: 'Garmin Dash Cam', uuid: '3421ac37-338a-434c-818c-363ee67a3767' },
  { codename: 'DezlCam', description: 'dēzl dash cam', uuid: '7506ad84-cf47-48e6-9639-219734bc0e38' },
  { codename: 'RvCam', description: 'RV camera', uuid: 'ba766698-2f34-453e-be54-e4cd28627e61' },
  { codename: 'Bison', description: 'Garmin camera', uuid: '68a5c1ff-d618-4381-bf00-99796de9e652' },
  { codename: 'Chopper', description: 'Garmin camera', uuid: 'cb9ecfe0-f196-11ec-8ea0-0242ac120002' },
  { codename: 'Moose', description: 'Garmin camera', uuid: 'c3a038ed-7c7c-44d9-8418-2c67ab32b367' },
  { codename: 'Squid', description: 'Garmin camera', uuid: 'd6ed871d-4aac-4cbf-8701-c6867e28f4a8' },
  { codename: 'Bear', description: 'Garmin camera', uuid: 'c3ff7e37-bb31-48c0-a787-cd249be84b91' },
  { codename: 'K9', description: 'Garmin camera', uuid: '6e781b34-9254-11f0-8de9-0242ac120002' },
];

/**
 * Garmin's Bluetooth SIG-assigned 16-bit service (0xFE1F). Dash cams advertise
 * it, with service data, but only offer GATT services once paired.
 */
export const GARMIN_ADVERTISED_SERVICE = '0000fe1f-0000-1000-8000-00805f9b34fb';

/** Garmin's automotive multi-link service. */
export const DASHCAM_SERVICE = 'abd22800-81b1-4429-bc15-eb4869827151';

/** Dash cam characteristics look like abd231XX-81b1-4429-bc15-eb4869827151. */
const DASHCAM_CHARACTERISTIC = /^abd2(3[0-9a-f]{3})-81b1-4429-bc15-eb4869827151$/;

/** The short id of a dash cam characteristic ("313F"), or undefined for other UUIDs. */
export function dashcamCharacteristicId(uuid: string): string | undefined {
  return DASHCAM_CHARACTERISTIC.exec(uuid.toLowerCase())?.[1]?.toUpperCase();
}

/** Garmin's multi-link service, used by navigators and watches for their general protocol. */
export const GARMIN_MULTILINK_SERVICE = '6a4e2800-667b-11e3-949a-0800200c9a66';

/** Other Garmin services in libgecko.so whose purpose isn't known yet. */
export const UNIDENTIFIED_GARMIN_SERVICES: readonly string[] = [
  GARMIN_MULTILINK_SERVICE,
  '6a4e3500-667b-11e3-949a-0800200c9a66',
  '0939b9d2-b69b-478a-a82b-02e346191bbc',
  '2c1d6405-3438-46e7-bd8d-50899cba10c0',
  '5914fb69-9252-d098-e811-49a2eef8e1e2',
  'aa745be2-9025-4bf2-a318-91f3dba2999f',
  'b959dc84-d98d-4b9f-a2de-45b56998d09e',
  'df154ada-aae2-11e8-a137-529269fb1459',
  'df155034-aae2-11e8-a137-529269fb1459',
  'df1552aa-aae2-11e8-a137-529269fb1459',
  'df1554f8-aae2-11e8-a137-529269fb1459',
];

/** Reverse all 16 bytes of a UUID string. */
export function reverseUuidBytes(uuid: string): string {
  const reversed = uuid.replace(/-/g, '').toLowerCase().match(/../g)!.reverse().join('');
  return [reversed.slice(0, 8), reversed.slice(8, 12), reversed.slice(12, 16), reversed.slice(16, 20), reversed.slice(20)].join('-');
}

/** Every camera product UUID, in both byte orders. */
export function cameraProductUuids(): string[] {
  return [...new Set(CAMERA_PRODUCTS.flatMap((product) => [product.uuid, reverseUuidBytes(product.uuid)]))];
}
