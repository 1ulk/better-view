/**
 * Names for the cameras in a multi-camera set-up. Bluetooth only gives us
 * each camera's Wi-Fi name ("DC Mini2-00001"); once we've connected to a
 * camera we know its model, so remember that per Wi-Fi name.
 */
import type { CameraNetwork } from '../bluetooth/cameraWifi';

const KEY = 'betterviewdash.cameraModels';

/** Wi-Fi name → model, e.g. { "DC Mini2-00001": "Dash Cam Mini 2" }. */
export type CameraModels = Record<string, string>;

export function knownCameraModels(): CameraModels {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as CameraModels;
  } catch {
    return {};
  }
}

export function rememberCameraModel(ssid: string, model: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...knownCameraModels(), [ssid]: model }));
  } catch {
    // Labels just fall back to Wi-Fi names.
  }
}

/**
 * A label per camera: its model when known, otherwise its Wi-Fi name. Two
 * cameras of the same model (a front and rear Mini 2, say) get the number
 * from their Wi-Fi name added, so they can be told apart.
 */
export function cameraLabels(cameras: CameraNetwork[], models: CameraModels): Map<string, string> {
  const base = (camera: CameraNetwork) => models[camera.ssid] ?? camera.ssid;
  const labels = new Map<string, string>();
  for (const camera of cameras) {
    const label = base(camera);
    const shared = cameras.some((other) => other.ssid !== camera.ssid && base(other) === label);
    const number = camera.ssid.match(/(\d+)$/)?.[1];
    labels.set(camera.ssid, shared ? `${label} (${number ?? camera.ssid})` : label);
  }
  return labels;
}
