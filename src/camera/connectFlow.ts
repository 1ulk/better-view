/**
 * "Connect to camera", start to finish:
 *
 *   1. find the camera over Bluetooth (and pair, in the app)
 *   2. read its hotspot name and password
 *   3. switch the hotspot on if it's off
 *   4. join the hotspot
 *   5. wait until the camera's VIRB API answers, then show footage
 *
 * Steps 4–5 on their own (`runJoinFlow`) switch to a linked camera whose
 * Wi-Fi details we already have. Every side effect is passed in, so the sequence is tested without a phone.
 */
import { readCameraWifi, setCameraWifi, type CameraNetwork } from '../bluetooth/cameraWifi';
import type { CameraBluetooth } from '../bluetooth/cameraBluetooth';
import { retry, throwIfCancelled } from '../util/async';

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
  /** Try to reach the footage API of the camera on `network` once; throws if it doesn't answer yet. */
  openFootage(network: CameraNetwork): Promise<void>;
  onStep(step: ConnectStep): void;
  /** How long to keep trying the footage API while the hotspot starts up. */
  footageAttempts?: number;
  footageRetryMs?: number;
  /** Aborting stops the flow at the next step (the Cancel button). */
  signal?: AbortSignal;
}

export interface ConnectFlowResult {
  network: CameraNetwork;
  /** The other cameras in the same multi-camera set-up (rear, interior…); empty for a single camera. */
  linkedCameras: CameraNetwork[];
  bluetooth: CameraBluetooth;
}

export type JoinFlowDeps = Pick<
  ConnectFlowDeps,
  'joinWifi' | 'openFootage' | 'onStep' | 'footageAttempts' | 'footageRetryMs' | 'signal'
>;

/** Move to `step`, unless the user has cancelled. */
function enter(step: ConnectStep, deps: JoinFlowDeps): void {
  throwIfCancelled(deps.signal);
  deps.onStep(step);
}

export async function runConnectFlow(deps: ConnectFlowDeps): Promise<ConnectFlowResult> {
  enter('finding', deps);
  const bluetooth = await deps.connectBluetooth();
  try {
    enter('reading', deps);
    const wifi = await readCameraWifi(bluetooth);
    if (!wifi.network) throw new Error("The camera didn't report its Wi-Fi details");

    if (!wifi.wifiOn) {
      enter('switching-on', deps);
      await setCameraWifi(bluetooth, true);
    }

    await runJoinFlow(wifi.network, deps);
    return { network: wifi.network, linkedCameras: wifi.linkedCameras, bluetooth };
  } catch (error) {
    await bluetooth.disconnect().catch(() => undefined);
    throw error;
  }
}

/** Join a camera's hotspot and wait until it serves footage. */
export async function runJoinFlow(network: CameraNetwork, deps: JoinFlowDeps): Promise<void> {
  enter('joining', deps);
  await deps.joinWifi(network);

  enter('waiting', deps);
  // A freshly switched-on hotspot takes a little while before it serves footage.
  await retry(() => deps.openFootage(network), {
    attempts: deps.footageAttempts ?? 15,
    delayMs: deps.footageRetryMs ?? 2000,
    signal: deps.signal,
  });

  enter('connected', deps);
}
