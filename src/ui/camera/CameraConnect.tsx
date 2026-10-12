import { useState, type FormEvent } from 'react';
import { STEP_LABELS, type ConnectStep } from '../../camera/connectFlow';
import { rememberedCamera } from '../../bluetooth/cameraBluetooth';
import { isNativeApp } from '../../platform/nativeApp';
import { Card, ErrorCallout } from '../shared';
import { DEFAULT_CAMERA_ADDRESS, type CameraState } from './useCamera';

const STEPS: ConnectStep[] = ['finding', 'reading', 'switching-on', 'joining', 'waiting'];

export function CameraConnect({ camera }: { camera: CameraState }) {
  const native = isNativeApp();
  const connecting = camera.pending === 'bluetooth';
  const rememberedName = native ? rememberedCamera()?.name : undefined;

  return (
    <div className="stack">
      <Card
        title="Connect to your camera"
        description={
          native
            ? "Finds your camera over Bluetooth, turns on its Wi-Fi and joins it. Android asks you to approve joining the camera's network once."
            : 'Connecting to a real camera needs the Android app. In the browser you can try the demo camera below.'
        }
        actions={
          <>
            {native && rememberedCamera() && (
              <button className="secondary" onClick={() => camera.connectWithBluetooth(true)} disabled={camera.pending !== null}>
                Use a different camera
              </button>
            )}
            <button onClick={() => camera.connectWithBluetooth()} disabled={camera.pending !== null || !native}>
              {connecting ? 'Connecting…' : rememberedName ? `Connect to ${rememberedName}` : 'Connect'}
            </button>
          </>
        }
      >
        {camera.step && <StepList current={camera.step} active={connecting} />}
        <ErrorCallout error={camera.error && !/cancel/i.test(camera.error.message) ? camera.error : null} />
      </Card>

      <OtherWays camera={camera} />
    </div>
  );
}

function StepList({ current, active }: { current: ConnectStep; active: boolean }) {
  const currentIndex = current === 'connected' ? STEPS.length : STEPS.indexOf(current);
  return (
    <ol className="step-list">
      {STEPS.map((step, index) => {
        const state = index < currentIndex ? 'done' : index === currentIndex && active ? 'active' : 'todo';
        return (
          <li key={step} className={`step-${state}`}>
            <span className="step-marker" aria-hidden="true" />
            {STEP_LABELS[step]}
          </li>
        );
      })}
    </ol>
  );
}

/** For a phone that's already on the camera's Wi-Fi, or to look around with the demo. */
function OtherWays({ camera }: { camera: CameraState }) {
  const [address, setAddress] = useState(DEFAULT_CAMERA_ADDRESS);
  const busy = camera.pending !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void camera.connect(address);
  };

  return (
    <Card title="Other ways to connect" description="Already on the camera's Wi-Fi, or want to look around first?">
      <form className="inline-form" onSubmit={submit}>
        <label className="grow">
          Camera address
          <input value={address} onChange={(event) => setAddress(event.target.value)} spellCheck={false} required />
        </label>
        <button type="submit" className="secondary" disabled={busy}>
          {camera.pending === 'connect' ? 'Connecting…' : 'Connect by address'}
        </button>
        <button type="button" className="secondary" onClick={camera.connectDemo} disabled={busy}>
          Demo camera
        </button>
      </form>
    </Card>
  );
}
