/**
 * Find a Garmin dash cam over Bluetooth and talk to it.
 *
 * Uses the Capacitor Bluetooth plugin, which is native Bluetooth inside the
 * Android app and Web Bluetooth in a browser, so this one code path serves
 * both. In the app it also pairs with the camera, which Garmin cameras
 * require before they show their services.
 */
import { BleClient } from '@capacitor-community/bluetooth-le';
import { isNativeApp } from '../platform/nativeApp';
import type { GattAccess } from './cameraWifi';
import { DASHCAM_SERVICE_UUIDS, GARMIN_ADVERTISED_SERVICE } from './dashcamGatt';

export interface CameraBluetooth extends GattAccess {
  name?: string;
  disconnect(): Promise<void>;
}

export async function connectCameraBluetooth(onDisconnect?: () => void): Promise<CameraBluetooth> {
  await BleClient.initialize();
  // Garmin cameras advertise service 0xFE1F, so the picker only lists them.
  const device = await BleClient.requestDevice({
    services: [GARMIN_ADVERTISED_SERVICE],
    optionalServices: [...DASHCAM_SERVICE_UUIDS],
  });
  const { deviceId } = device;
  await BleClient.connect(deviceId, () => onDisconnect?.());

  if (isNativeApp() && !(await BleClient.isBonded(deviceId))) {
    await BleClient.createBond(deviceId);
    // The camera only reveals its services once paired, so look again.
    await BleClient.discoverServices(deviceId);
  }

  return {
    name: device.name,
    read: (service, characteristic) => BleClient.read(deviceId, service, characteristic),
    write: (service, characteristic, value) =>
      BleClient.write(deviceId, service, characteristic, new DataView(value.buffer, value.byteOffset, value.byteLength)),
    disconnect: () => BleClient.disconnect(deviceId),
  };
}
