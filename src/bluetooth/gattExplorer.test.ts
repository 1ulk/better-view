import { describe, expect, it } from 'vitest';
import { cameraProductUuids, dashcamCharacteristicId, reverseUuidBytes } from './dashcamUuids';
import { characteristicProperties, describeUuid, fromHex, queueGattOperation, toHex, toPrintable } from './gattExplorer';

describe('describeUuid', () => {
  it('names dash cam, product and standard UUIDs in any case', () => {
    expect(describeUuid('ABD22800-81B1-4429-BC15-EB4869827151')).toBe('Garmin automotive multi-link service');
    expect(describeUuid('abd2313f-81b1-4429-bc15-eb4869827151')).toBe('Dash cam presence (DCx5)');
    expect(describeUuid('ABD23120-81B1-4429-BC15-EB4869827151')).toBe('Dash cam: Wireless');
    expect(describeUuid('abd23121-81b1-4429-bc15-eb4869827151')).toBe('Wi-Fi on');
    expect(describeUuid('abd231ff-81b1-4429-bc15-eb4869827151')).toBe('Dash cam characteristic 0x31FF');
    expect(describeUuid('3421AC37-338A-434C-818C-363EE67A3767')).toBe('Garmin Dash Cam (DriveCam)');
    expect(describeUuid(reverseUuidBytes('3421ac37-338a-434c-818c-363ee67a3767'))).toBe('Garmin Dash Cam (DriveCam), reversed');
    expect(describeUuid('0000180f-0000-1000-8000-00805f9b34fb')).toBe('Battery');
    expect(describeUuid('0000FE1F-0000-1000-8000-00805F9B34FB')).toBe('Garmin (0xFE1F)');
    expect(describeUuid('6a4e3500-667b-11e3-949a-0800200c9a66')).toBe('Garmin service (purpose unknown)');
    expect(describeUuid('12345678-0000-0000-0000-000000000000')).toBeUndefined();
  });
});

describe('dash cam UUIDs', () => {
  it('reverses UUID bytes', () => {
    expect(reverseUuidBytes('00112233-4455-6677-8899-aabbccddeeff')).toBe('ffeeddcc-bbaa-9988-7766-554433221100');
  });

  it('lists every product in both byte orders', () => {
    const uuids = cameraProductUuids();
    expect(uuids).toContain('3421ac37-338a-434c-818c-363ee67a3767');
    expect(uuids).toContain(reverseUuidBytes('3421ac37-338a-434c-818c-363ee67a3767'));
  });

  it('extracts the short id of dash cam characteristics only', () => {
    expect(dashcamCharacteristicId('abd231c6-81b1-4429-bc15-eb4869827151')).toBe('31C6');
    expect(dashcamCharacteristicId('abd22800-81b1-4429-bc15-eb4869827151')).toBeUndefined();
  });
});

describe('queueGattOperation', () => {
  it('runs operations one at a time, even when one fails', async () => {
    const events: string[] = [];
    const operation = (name: string, fail = false) => () =>
      new Promise<string>((resolve, reject) => {
        events.push(`start ${name}`);
        setTimeout(() => {
          events.push(`end ${name}`);
          fail ? reject(new Error(name)) : resolve(name);
        }, 5);
      });
    const results = await Promise.allSettled([
      queueGattOperation(operation('a')),
      queueGattOperation(operation('b', true)),
      queueGattOperation(operation('c')),
    ]);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});

describe('characteristicProperties', () => {
  it('lists the flags that are set', () => {
    const properties = { read: true, notify: true, write: false, writeWithoutResponse: true } as BluetoothCharacteristicProperties;
    expect(characteristicProperties(properties)).toEqual(['read', 'write-no-response', 'notify']);
  });
});

describe('hex', () => {
  it('round-trips and accepts loose formatting', () => {
    expect(toHex(Uint8Array.of(0, 10, 255))).toBe('00 0A FF');
    expect(Array.from(fromHex('0x00, 0a ff'))).toEqual([0, 10, 255]);
    expect(() => fromHex('abc')).toThrow(/even/);
    expect(toPrintable(Uint8Array.of(0x48, 0x69, 0x00, 0x7f))).toBe('Hi··');
  });
});
