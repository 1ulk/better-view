/**
 * List a device's GATT services and characteristics with friendly names.
 *
 * Web Bluetooth only reveals services that were named in `optionalServices`
 * when the device was picked, so this shows Garmin's known services plus a few
 * standard ones — which is exactly what's needed to see how a device talks.
 */
import { DASHCAM_SERVICE, GFDI_PROFILES } from '../protocol/gattProfiles';
import { PRODUCT_FAMILIES, reverseUuidBytes } from '../protocol/productFamilies';

export interface ExploredCharacteristic {
  uuid: string;
  name?: string;
  properties: string[];
  characteristic: BluetoothRemoteGATTCharacteristic;
}

export interface ExploredService {
  uuid: string;
  name?: string;
  characteristics: ExploredCharacteristic[];
}

const STANDARD_NAMES: Record<string, string> = {
  '00001800-0000-1000-8000-00805f9b34fb': 'Generic Access',
  '0000180a-0000-1000-8000-00805f9b34fb': 'Device Information',
  '0000180f-0000-1000-8000-00805f9b34fb': 'Battery',
  '00002a00-0000-1000-8000-00805f9b34fb': 'Device Name',
  '00002a19-0000-1000-8000-00805f9b34fb': 'Battery Level',
  '00002a24-0000-1000-8000-00805f9b34fb': 'Model Number',
  '00002a25-0000-1000-8000-00805f9b34fb': 'Serial Number',
  '00002a26-0000-1000-8000-00805f9b34fb': 'Firmware Revision',
  '00002a29-0000-1000-8000-00805f9b34fb': 'Manufacturer Name',
};

function buildNameTable(): Map<string, string> {
  const names = new Map(Object.entries(STANDARD_NAMES));
  names.set(DASHCAM_SERVICE, 'Garmin dash cam service');
  for (const profile of GFDI_PROFILES) {
    names.set(profile.service, `Garmin ${profile.name} service`);
    profile.characteristicPairs.forEach((pair, index) => {
      const suffix = profile.characteristicPairs.length > 1 ? ` #${index}` : '';
      names.set(pair.receive, `Garmin ${profile.name} receive${suffix}`);
      names.set(pair.send, `Garmin ${profile.name} send${suffix}`);
    });
  }
  for (const family of PRODUCT_FAMILIES) {
    const label = `${family.description} (${family.codename})`;
    names.set(family.uuid, label);
    names.set(reverseUuidBytes(family.uuid), `${label}, reversed`);
  }
  return names;
}

const NAMES = buildNameTable();

const DASHCAM_CHARACTERISTIC = /^abd2(3[0-9a-f]{3})-81b1-4429-bc15-eb4869827151$/;

export function describeUuid(uuid: string): string | undefined {
  const lower = uuid.toLowerCase();
  const dashcam = DASHCAM_CHARACTERISTIC.exec(lower);
  if (dashcam) return `Dash cam characteristic 0x${dashcam[1]!.toUpperCase()}`;
  return NAMES.get(lower);
}

export function characteristicProperties(properties: BluetoothCharacteristicProperties): string[] {
  const flags: Array<[keyof BluetoothCharacteristicProperties, string]> = [
    ['read', 'read'],
    ['write', 'write'],
    ['writeWithoutResponse', 'write-no-response'],
    ['notify', 'notify'],
    ['indicate', 'indicate'],
  ];
  return flags.filter(([key]) => properties[key]).map(([, label]) => label);
}

export async function exploreServices(server: BluetoothRemoteGATTServer): Promise<ExploredService[]> {
  const services = await server.getPrimaryServices();
  return Promise.all(
    services.map(async (service) => {
      const characteristics = await service.getCharacteristics().catch(() => []);
      return {
        uuid: service.uuid,
        name: describeUuid(service.uuid),
        characteristics: characteristics.map((characteristic) => ({
          uuid: characteristic.uuid,
          name: describeUuid(characteristic.uuid),
          properties: characteristicProperties(characteristic.properties),
          characteristic,
        })),
      };
    }),
  );
}
