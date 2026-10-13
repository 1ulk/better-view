import { describe, expect, it } from 'vitest';
import { featureName, featureValueLabel } from './featureLabels';

describe('feature labels', () => {
  it('names known settings plainly and falls back for unknown ones', () => {
    expect(featureName('powerSave')).toBe('Wi-Fi sleeps when idle');
    expect(featureName('someNewThing')).toBe('Some new thing');
  });

  it('translates known values and language codes', () => {
    expect(featureValueLabel('powerSave', '1m')).toBe('After 1 minute');
    expect(featureValueLabel('units', 'Statute')).toBe('Miles');
    expect(featureValueLabel('language', 'en_GB')).toMatch(/English/);
    expect(featureValueLabel('units', 'Furlongs')).toBe('Furlongs');
  });
});
