/**
 * "Connect to camera", start to finish:
 *
 *   1. find the camera over Bluetooth (and pair, in the app)
 *   2. read its hotspot name and password
 *   3. switch the hotspot on if it's off
 *   4. join the hotspot
 *   5. wait until the camera's VIRB API answers, then show footage
 *
 * Every side effect is passed in, so the sequence is tested without a phone.
 */
import { readCameraWifi, setCameraWifi, type CameraNetwork } from '../bluetooth/cameraWifi';
import type { CameraBluetooth } from '../bluetooth/cameraBluetooth';
import { retry } from '../util/async';

export type ConnectStep = 'finding' | 'reading' | 'switching-on' | 'joining' | 'waiting' | 'connected';

export const STEP_LABELS: Record<ConnectStep, string> = {
  finding: 'Finding the camera over Bluetooth',
  reading: "Reading the camera's Wi-Fi details",
  'switching-on': "Switching on the camera's Wi-Fi",
  joining: "Joining the camera's Wi-Fi",
  waiting: 'Waiting for the camera to answer',
  connected: 'Connected',
};

export interface ConnectFlowDeps {
  connectBluetooth(): Promise<CameraBluetooth>;
  /** Join the camera's hotspot. */
  joinWifi(network: CameraNetwork): Promise<unknown>;
  /** Try to reach the camera's footage API once; throws if it doesn't answer yet. */
  openFootage(): Promise<void>;
  onStep(step: ConnectStep): void;
  /** How long to keep trying the footage API while the hotspot starts up. */
  footageAttempts?: number;
  footageRetryMs?: number;
}

export interface ConnectFlowResult {
  network: CameraNetwork;
  bluetooth: CameraBluetooth;
}

export async function runConnectFlow(deps: ConnectFlowDeps): Promise<ConnectFlowResult> {
  deps.onStep('finding');
  const bluetooth = await deps.connectBluetooth();
  try {
    deps.onStep('reading');
    const wifi = await readCameraWifi(bluetooth);
    if (!wifi.network) throw new Error("The camera didn't report its Wi-Fi details");

    if (!wifi.wifiOn) {
      deps.onStep('switching-on');
      await setCameraWifi(bluetooth, true);
    }

    deps.onStep('joining');
    await deps.joinWifi(wifi.network);

    deps.onStep('waiting');
    // A freshly switched-on hotspot takes a little while before it serves footage.
    await retry(deps.openFootage, { attempts: deps.footageAttempts ?? 15, delayMs: deps.footageRetryMs ?? 2000 });

    deps.onStep('connected');
    return { network: wifi.network, bluetooth };
  } catch (error) {
    await bluetooth.disconnect().catch(() => undefined);
    throw error;
  }
}
