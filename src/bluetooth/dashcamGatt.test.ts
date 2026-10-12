import { describe, expect, it } from 'vitest';
import { DASHCAM_GATT, DASHCAM_NAMES, DASHCAM_SERVICE_UUIDS, garminUuid } from './dashcamGatt';

describe('dash cam GATT table', () => {
  it('builds Garmin UUIDs from 16-bit ids', () => {
    expect(garminUuid(0x3151)).toBe('abd23151-81b1-4429-bc15-eb4869827151');
  });

  it('has the 9 services and 67 characteristics recovered from the app', () => {
    // 70 named characteristics, minus the standard GAP friendly name (0x2A00) and the
    // two multi-lens ones whose UUIDs aren't spelled out in the library.
    expect(DASHCAM_SERVICE_UUIDS).toHaveLength(9);
    expect(DASHCAM_GATT.flatMap((service) => service.characteristics)).toHaveLength(67);
  });

  it('keeps every characteristic inside its service number range', () => {
    for (const service of DASHCAM_GATT) {
      const serviceId = parseInt(service.uuid.slice(4, 8), 16);
      for (const characteristic of service.characteristics) {
        const id = parseInt(characteristic.uuid.slice(4, 8), 16);
        expect(id >> 4 === serviceId >> 4 || (id > serviceId && id < serviceId + 0x20)).toBe(true);
      }
    }
  });

  it('has no duplicate UUIDs', () => {
    const all = DASHCAM_GATT.flatMap((service) => [service.uuid, ...service.characteristics.map((c) => c.uuid)]);
    expect(new Set(all).size).toBe(all.length);
    expect(DASHCAM_NAMES.size).toBe(all.length);
  });
});
