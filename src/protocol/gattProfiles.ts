/**
 * GATT layouts Garmin devices use to carry GFDI over BLE.
 *
 * The multi-link UUIDs (6A4E2800 / 6A4E2810…) appear in the app's native
 * library, libgecko.so. The V1 and V0 layouts come from Gadgetbridge's Garmin
 * support, which has been tested against many Garmin devices.
 */

export interface GfdiGattProfile {
  name: string;
  service: string;
  /** (device → phone notify, phone → device write) pairs to try, in order. */
  characteristicPairs: ReadonlyArray<{ receive: string; send: string }>;
  /** Whether each write is prefixed with a multi-link channel handle. */
  multiLink: boolean;
}

const garminUuid = (shortId: string) => `6a4e${shortId}-667b-11e3-949a-0800200c9a66`;

/** Multi-link: receive on 2810…2814, send on the matching 2820…2824. */
export const MULTI_LINK_PROFILE: GfdiGattProfile = {
  name: 'Multi-link (V2)',
  service: garminUuid('2800'),
  characteristicPairs: [0, 1, 2, 3, 4].map((index) => ({
    receive: garminUuid((0x2810 + index).toString(16)),
    send: garminUuid((0x2820 + index).toString(16)),
  })),
  multiLink: true,
};

export const GFDI_V1_PROFILE: GfdiGattProfile = {
  name: 'GFDI V1',
  service: garminUuid('2401'),
  characteristicPairs: [{ receive: garminUuid('cd28'), send: garminUuid('4c80') }],
  multiLink: false,
};

export const GFDI_V0_PROFILE: GfdiGattProfile = {
  name: 'GFDI V0',
  service: '9b012401-bc30-ce9a-e111-0f67e491abde',
  characteristicPairs: [
    { receive: '4acbcd28-7425-868e-f447-915c8f00d0cb', send: 'df334c80-e6a7-d082-274d-78fc66f85e16' },
  ],
  multiLink: false,
};

/** Newest first: a device that offers several is driven through the newest. */
export const GFDI_PROFILES: readonly GfdiGattProfile[] = [MULTI_LINK_PROFILE, GFDI_V1_PROFILE, GFDI_V0_PROFILE];

/**
 * The dash cam's own GATT service, found in libgecko.so. Its ~80
 * characteristics (ABD231xx) appear to carry one setting or feature each;
 * which is which is still being mapped in Ghidra.
 */
export const DASHCAM_SERVICE = 'abd22800-81b1-4429-bc15-eb4869827151';

/**
 * Other 128-bit UUIDs in libgecko.so whose purpose isn't known yet. Asking for
 * them lets the Bluetooth explorer show them if a device offers them.
 */
export const UNIDENTIFIED_NATIVE_UUIDS: readonly string[] = [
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

/**
 * BLE writes default to a 23-byte ATT MTU, i.e. 20 bytes of data. Web Bluetooth
 * doesn't expose the negotiated MTU, so we stay at the safe size.
 */
export const DEFAULT_MAX_WRITE_SIZE = 20;
