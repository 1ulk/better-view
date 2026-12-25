import { beforeEach, describe, expect, it } from 'vitest';
import { cameraLabels, knownCameraModels, rememberCameraModel } from './cameraNames';

const camera = (ssid: string) => ({ ssid, password: '0123456789', mac: '00:00:00:00:00:00' });

describe('cameraLabels', () => {
  it('uses the model once known, and the Wi-Fi name until then', () => {
    const labels = cameraLabels([camera('DC Mini2-00001'), camera('DC67W-00002')], { 'DC Mini2-00001': 'Dash Cam Mini 2' });
    expect([...labels.values()]).toEqual(['Dash Cam Mini 2', 'DC67W-00002']);
  });

  it('tells cameras of the same model apart', () => {
    const models = { 'DC Mini2-11111': 'Dash Cam Mini 2', 'DC Mini2-22222': 'Dash Cam Mini 2', 'DC57-33333': 'Dash Cam 57' };
    const labels = cameraLabels([camera('DC Mini2-11111'), camera('DC Mini2-22222'), camera('DC57-33333')], models);
    expect([...labels.values()]).toEqual(['Dash Cam Mini 2 (11111)', 'Dash Cam Mini 2 (22222)', 'Dash Cam 57']);
  });
});

describe('remembered models', () => {
  beforeEach(() => localStorage.clear());

  it('round-trips through storage and survives damage', () => {
    expect(knownCameraModels()).toEqual({});
    rememberCameraModel('DC Mini2-00001', 'Dash Cam Mini 2');
    rememberCameraModel('DC67W-00002', 'Dash Cam 67W');
    expect(knownCameraModels()).toEqual({ 'DC Mini2-00001': 'Dash Cam Mini 2', 'DC67W-00002': 'Dash Cam 67W' });
    localStorage.setItem('betterviewdash.cameraModels', '{oops');
    expect(knownCameraModels()).toEqual({});
  });
});
