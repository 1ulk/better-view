import { describe, expect, it } from 'vitest';
import {
  buildScanReport,
  decodeGarminManufacturerData,
  GARMIN_COMPANY_ID,
  mergeScanResult,
  servicesToRequest,
  sortScanResults,
  summarizeAdvertisement,
  type AdvertisementLike,
} from './scanner';

const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);

function advertisement(overrides: Partial<AdvertisementLike> = {}): AdvertisementLike {
  return {
    device: { id: 'dev-1', name: null },
    uuids: [],
    manufacturerData: new Map(),
    serviceData: new Map(),
    ...overrides,
  };
}

describe('summarizeAdvertisement', () => {
  it('spots Garmin devices by company id and shows the data as hex', () => {
    const result = summarizeAdvertisement(
      advertisement({ name: 'Front', rssi: -60, manufacturerData: new Map([[GARMIN_COMPANY_ID, view(0x01, 0xab)]]) }),
    );
    expect(result).toMatchObject({ name: 'Front', rssi: -60, isGarmin: true, manufacturerData: [{ companyId: 0x87, hex: '01 AB' }] });
  });

  it('recognises camera product UUIDs, lower-casing everything', () => {
    const result = summarizeAdvertisement(advertisement({ uuids: ['3421AC37-338A-434C-818C-363EE67A3767'] }));
    expect(result.product?.codename).toBe('DriveCam');
    expect(result.serviceUuids).toEqual(['3421ac37-338a-434c-818c-363ee67a3767']);
  });

  it('treats unrelated devices as non-Garmin', () => {
    expect(summarizeAdvertisement(advertisement({ manufacturerData: new Map([[0x004c, view(2)]]) })).isGarmin).toBe(false);
  });
});

describe('decodeGarminManufacturerData', () => {
  it('reads product number, flags and the device clock (Garmin time)', () => {
    // Captured from a Dash Cam Mini 2 at about 20:59:57 UTC on 2026-10-12.
    const decoded = decodeGarminManufacturerData(Uint8Array.of(0xf7, 0x0e, 0x20, 0x4a, 0xfe, 0x2f, 0x45, 0x10));
    expect(decoded).toEqual({ productNumber: 3831, flags: 0x20, clock: new Date('2026-10-12T20:59:54.000Z') });
  });

  it('ignores data too short to hold a clock', () => {
    expect(decodeGarminManufacturerData(Uint8Array.of(0x0c, 0x05))).toBeUndefined();
  });
});

describe('mergeScanResult', () => {
  it('keeps the name and UUIDs from earlier packets', () => {
    const first = summarizeAdvertisement(advertisement({ name: 'Front', uuids: ['0000fe1f-0000-1000-8000-00805f9b34fb'] }));
    const second = summarizeAdvertisement(
      advertisement({ rssi: -50, serviceData: new Map([['0000feaa-0000-1000-8000-00805f9b34fb', view(9)]]) }),
    );
    const merged = mergeScanResult(first, second);
    expect(merged).toMatchObject({ name: 'Front', rssi: -50, seenCount: 2 });
    expect(servicesToRequest(merged)).toEqual([
      '0000fe1f-0000-1000-8000-00805f9b34fb',
      '0000feaa-0000-1000-8000-00805f9b34fb',
    ]);
  });
});

describe('sortScanResults', () => {
  it('puts Garmin first, then stronger signals', () => {
    const results = [
      { ...summarizeAdvertisement(advertisement({ device: { id: 'a' }, rssi: -40 })) },
      { ...summarizeAdvertisement(advertisement({ device: { id: 'b' }, rssi: -80, manufacturerData: new Map([[0x87, view()]]) })) },
      { ...summarizeAdvertisement(advertisement({ device: { id: 'c' }, rssi: -30 })) },
    ];
    expect(sortScanResults(results).map((result) => result.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('buildScanReport', () => {
  it('lists each device with its services and data', () => {
    const report = buildScanReport([
      summarizeAdvertisement(
        advertisement({
          name: 'Front',
          rssi: -55,
          uuids: ['abd22800-81b1-4429-bc15-eb4869827151'],
          manufacturerData: new Map([[0x87, view(1, 2)]]),
        }),
      ),
    ]);
    expect(report).toContain('Front  rssi=-55  seen=1  GARMIN');
    expect(report).toContain('  service abd22800-81b1-4429-bc15-eb4869827151  Garmin automotive multi-link service');
    expect(report).toContain('  manufacturer Garmin: 01 02');
  });
});
