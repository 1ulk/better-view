import { describe, expect, it } from 'vitest';
import { characteristicProperties, describeUuid } from './gattExplorer';

describe('describeUuid', () => {
  it('names Garmin, product and standard UUIDs in any case', () => {
    expect(describeUuid('6A4E2800-667B-11E3-949A-0800200C9A66')).toBe('Garmin Multi-link (V2) service');
    expect(describeUuid('6a4e2821-667b-11e3-949a-0800200c9a66')).toBe('Garmin Multi-link (V2) send #1');
    expect(describeUuid('3421ac37-338a-434c-818c-363ee67a3767')).toBe('Garmin Dash Cam (DriveCam)');
    expect(describeUuid('0000180f-0000-1000-8000-00805f9b34fb')).toBe('Battery');
    expect(describeUuid('ABD22800-81B1-4429-BC15-EB4869827151')).toBe('Garmin dash cam service');
    expect(describeUuid('abd2313f-81b1-4429-bc15-eb4869827151')).toBe('Dash cam characteristic 0x313F');
    expect(describeUuid('12345678-0000-0000-0000-000000000000')).toBeUndefined();
  });
});

describe('characteristicProperties', () => {
  it('lists the flags that are set', () => {
    const properties = { read: true, notify: true, write: false, writeWithoutResponse: true } as BluetoothCharacteristicProperties;
    expect(characteristicProperties(properties)).toEqual(['read', 'write-no-response', 'notify']);
  });
});
