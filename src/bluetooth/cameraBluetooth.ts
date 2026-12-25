/**
 * Find a Garmin dash cam over Bluetooth and talk to it.
 *
 * Uses the Capacitor Bluetooth plugin (native Bluetooth inside the Android
 * app). It pairs with the camera, which Garmin cameras require before they
 * show their services, and remembers it: a camera stops advertising while
 * anything is connected to it, so next time we connect to it directly
 * instead of relying on a scan.
 */
import { BleClient, type BleDevice } from '@capacitor-community/bluetooth-le';
import { isNativeApp } from '../platform/nativeApp';
import { abortable, isCancelled, throwIfCancelled } from '../util/async';
import type { GattAccess } from './cameraWifi';
import { DASHCAM_SERVICE_UUIDS, GARMIN_ADVERTISED_SERVICE } from './dashcamGatt';

export interface CameraBluetooth extends GattAccess {
  name?: string;
  disconnect(): Promise<void>;
}

const REMEMBERED_CAMERA_KEY = 'betterviewdash.bluetoothCamera';
const DIRECT_CONNECT_TIMEOUT_MS = 10_000;

export function rememberedCamera(): BleDevice | null {
  try {
    const stored = localStorage.getItem(REMEMBERED_CAMERA_KEY);
    return stored ? (JSON.parse(stored) as BleDevice) : null;
  } catch {
    return null;
  }
}

function rememberCamera(device: BleDevice): void {
  try {
    localStorage.setItem(REMEMBERED_CAMERA_KEY, JSON.stringify({ deviceId: device.deviceId, name: device.name }));
  } catch {
    // Storage unavailable: we'll just scan again next time.
  }
}

export function forgetCamera(): void {
  try {
    localStorage.removeItem(REMEMBERED_CAMERA_KEY);
  } catch {
    // Nothing stored, nothing to forget.
  }
}

/**
 * Bluetooth must be on before scanning or connecting. If it's off, Android
 * asks the user to switch it on; declining ends here with a clear message.
 */
async function ensureBluetoothOn(): Promise<void> {
  // We never use scans for location, so Android 12+ doesn't need to ask for it (see AndroidManifest.xml).
  await BleClient.initialize({ androidNeverForLocation: true });
  if (await BleClient.isEnabled()) return;
  try {
    await BleClient.requestEnable();
  } catch {
    // Declined below.
  }
  if (!(await BleClient.isEnabled())) throw new Error('Bluetooth is off. Switch it on to connect to the camera.');
}

/**
 * Report whether Bluetooth is on now and whenever it changes. Returns a
 * function that stops watching. Does nothing if Bluetooth can't be checked
 * (no permission given yet).
 */
export async function watchBluetooth(onChange: (enabled: boolean) => void): Promise<() => void> {
  try {
    await BleClient.initialize({ androidNeverForLocation: true });
    onChange(await BleClient.isEnabled());
    await BleClient.startEnabledNotifications(onChange);
    return () => void BleClient.stopEnabledNotifications().catch(() => undefined);
  } catch {
    return () => undefined;
  }
}

/** Show the picker; Garmin cameras advertise service 0xFE1F, so only they are listed. */
function pickCamera(): Promise<BleDevice> {
  return BleClient.requestDevice({
    services: [GARMIN_ADVERTISED_SERVICE],
    optionalServices: [...DASHCAM_SERVICE_UUIDS],
  });
}

/**
 * Connect to the remembered camera, or let the user pick one. Set `choose`
 * to skip the remembered camera and always show the picker.
 */
export async function connectCameraBluetooth(
  options: { choose?: boolean; onDisconnect?: () => void; signal?: AbortSignal } = {},
): Promise<CameraBluetooth> {
  const { signal } = options;
  await ensureBluetoothOn();
  const onDisconnect = () => options.onDisconnect?.();
  // Disconnecting is how a connection attempt in progress is called off.
  const connect = (deviceId: string, timeout?: number) =>
    abortable(BleClient.connect(deviceId, onDisconnect, timeout ? { timeout } : undefined), signal, () =>
      void BleClient.disconnect(deviceId).catch(() => undefined),
    );

  let device = options.choose ? null : rememberedCamera();
  if (device) {
    try {
      await connect(device.deviceId, DIRECT_CONNECT_TIMEOUT_MS);
    } catch (error) {
      if (isCancelled(error)) throw error;
      device = null; // out of range or forgotten by the phone; fall back to the picker
    }
  }
  if (!device) {
    throwIfCancelled(signal);
    device = await pickCamera();
    await connect(device.deviceId);
  }

  const { deviceId } = device;
  if (isNativeApp() && !(await BleClient.isBonded(deviceId))) {
    await BleClient.createBond(deviceId);
    // The camera only reveals its services once paired, so look again.
    await BleClient.discoverServices(deviceId);
  }
  rememberCamera(device);

  return {
    name: device.name,
    read: (service, characteristic) => BleClient.read(deviceId, service, characteristic),
    write: (service, characteristic, value) =>
      BleClient.write(deviceId, service, characteristic, new DataView(value.buffer, value.byteOffset, value.byteLength)),
    disconnect: () => BleClient.disconnect(deviceId),
  };
}
