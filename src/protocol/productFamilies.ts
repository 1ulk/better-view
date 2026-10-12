/**
 * Which kind of Garmin device are we looking at?
 *
 * Garmin Drive recognises products by a 128-bit UUID in the device's
 * advertisement / SDP record. This table is copied from the app's `am2` enum;
 * the protocol family names come from the `wl2` enum.
 *
 * The app also matches each UUID with all 16 bytes reversed, because some
 * firmware advertises it in little-endian order (`am2` constructor).
 */

export type ProtocolFamily =
  | 'gecko' // Request/response navigators (Garmin DriveSmart, Tread, dēzl)
  | 'spl' // Smartphone Link, the older navigator protocol
  | 'legacy'
  | 'drive'
  | 'tread-audio'
  | 'rocket' // Cameras: dash cams, RV / backup cams
  | 'slick'
  | 'unknown';

export interface ProductFamily {
  codename: string;
  /** What the product line most likely is. Codenames without an obvious product are left as-is. */
  description: string;
  protocol: ProtocolFamily;
  uuid: string;
}

export const PRODUCT_FAMILIES: readonly ProductFamily[] = [
  { codename: 'GeckoRequestResponse', description: 'Garmin navigator', protocol: 'gecko', uuid: 'b074e11b-2dc1-4202-8b7d-13e17f78f0d1' },
  { codename: 'GeckoNotification', description: 'Garmin navigator', protocol: 'gecko', uuid: '1c1edfa7-0657-451f-bae0-187bfbb969b6' },
  { codename: 'TreadRequestResponse', description: 'Garmin Tread', protocol: 'gecko', uuid: 'ec596de5-8c84-478b-9f04-a7186c4ddb61' },
  { codename: 'TreadNotification', description: 'Garmin Tread', protocol: 'gecko', uuid: '600198ab-5120-46d8-b267-a6f476566034' },
  { codename: 'DezlRequest', description: 'Garmin dēzl', protocol: 'gecko', uuid: '82cf7111-04af-4944-84f0-fc29aa7ab5e5' },
  { codename: 'DezlNotify', description: 'Garmin dēzl', protocol: 'gecko', uuid: '99ef47d5-889d-4478-b128-f5e408f084a9' },
  { codename: 'SplServer', description: 'Smartphone Link navigator', protocol: 'spl', uuid: 'e2e1f664-a249-11e8-98d0-529269fb1459' },
  { codename: 'SplClient', description: 'Smartphone Link navigator', protocol: 'spl', uuid: 'e2e1f0d8-a249-11e8-98d0-529269fb1459' },
  { codename: 'GarminDrive', description: 'Garmin Drive navigator', protocol: 'drive', uuid: '199d5f55-a72d-4892-9d9c-e789eb059be5' },
  { codename: 'FusionLink', description: 'Fusion audio', protocol: 'tread-audio', uuid: 'cc6a108c-7ad7-11ec-90d6-0242ac120003' },
  { codename: 'Bison', description: 'Garmin camera', protocol: 'rocket', uuid: '68a5c1ff-d618-4381-bf00-99796de9e652' },
  { codename: 'DezlCam', description: 'dēzl dash cam', protocol: 'rocket', uuid: '7506ad84-cf47-48e6-9639-219734bc0e38' },
  { codename: 'RvCam', description: 'RV camera', protocol: 'rocket', uuid: 'ba766698-2f34-453e-be54-e4cd28627e61' },
  { codename: 'DriveCam', description: 'Garmin Dash Cam', protocol: 'rocket', uuid: '3421ac37-338a-434c-818c-363ee67a3767' },
  { codename: 'Chopper', description: 'Garmin camera', protocol: 'rocket', uuid: 'cb9ecfe0-f196-11ec-8ea0-0242ac120002' },
  { codename: 'Moose', description: 'Garmin camera', protocol: 'rocket', uuid: 'c3a038ed-7c7c-44d9-8418-2c67ab32b367' },
  { codename: 'Glacier', description: 'Garmin camera', protocol: 'rocket', uuid: 'c3a038ed-7c7c-44d9-8418-2c67ab32b367' },
  { codename: 'Squid', description: 'Garmin camera', protocol: 'rocket', uuid: 'd6ed871d-4aac-4cbf-8701-c6867e28f4a8' },
  { codename: 'Slick', description: 'Garmin device', protocol: 'slick', uuid: '20e3c7ae-d1d1-11ef-9cd2-0242ac120002' },
  { codename: 'Bear', description: 'Garmin camera', protocol: 'rocket', uuid: 'c3ff7e37-bb31-48c0-a787-cd249be84b91' },
  { codename: 'K9', description: 'Garmin camera', protocol: 'rocket', uuid: '6e781b34-9254-11f0-8de9-0242ac120002' },
  { codename: 'LegacySplServer', description: 'Older Smartphone Link navigator', protocol: 'legacy', uuid: '59845525-f612-4fde-83d9-1c6c914c4272' },
];

/** Reverse all 16 bytes of a UUID string. */
export function reverseUuidBytes(uuid: string): string {
  const hex = uuid.replace(/-/g, '').toLowerCase();
  const reversed = hex.match(/../g)!.reverse().join('');
  return [
    reversed.slice(0, 8),
    reversed.slice(8, 12),
    reversed.slice(12, 16),
    reversed.slice(16, 20),
    reversed.slice(20),
  ].join('-');
}

/** Every UUID (in both byte orders) that identifies a known product family. */
export function allProductUuids(): string[] {
  const uuids = PRODUCT_FAMILIES.flatMap((family) => [family.uuid, reverseUuidBytes(family.uuid)]);
  return [...new Set(uuids)];
}

/** Match a device's advertised UUIDs against the table. */
export function identifyProductFamily(advertisedUuids: Iterable<string>): ProductFamily | undefined {
  const advertised = new Set([...advertisedUuids].map((uuid) => uuid.toLowerCase()));
  return PRODUCT_FAMILIES.find(
    (family) => advertised.has(family.uuid) || advertised.has(reverseUuidBytes(family.uuid)),
  );
}
