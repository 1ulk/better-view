import { useState, type FormEvent } from 'react';
import { STEP_LABELS, type ConnectStep } from '../../camera/connectFlow';
import { rememberedCamera } from '../../bluetooth/cameraBluetooth';
import { lastVisit } from '../../camera/lastVisit';
import { savedLists } from '../../camera/mediaListCache';
import { isNativeApp } from '../../platform/nativeApp';
import { Card, ErrorCallout, Notice } from '../shared';
import { DEFAULT_CAMERA_ADDRESS, type CameraState } from './useCamera';
import { usePhoneChecks } from './usePhoneChecks';

const STEPS: ConnectStep[] = ['finding', 'reading', 'switching-on', 'joining', 'waiting'];

const visitTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function CameraConnect({ camera }: { camera: CameraState }) {
  const native = isNativeApp();
  const connecting = camera.pending === 'bluetooth' || camera.pending === 'switch';
  const rememberedName = native ? rememberedCamera()?.name : undefined;
  const { vpnActive, bluetoothOff } = usePhoneChecks();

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
          connecting ? (
            <button className="secondary" onClick={camera.cancelConnecting}>
              Cancel
            </button>
          ) : (
            <>
              {native && rememberedCamera() && (
                <button
                  className="secondary"
                  onClick={() => camera.connectWithBluetooth(true)}
                  disabled={camera.pending !== null}
                >
                  Use a different camera
                </button>
              )}
              <button onClick={() => camera.connectWithBluetooth()} disabled={camera.pending !== null || !native}>
                {rememberedName ? `Connect to ${rememberedName}` : 'Connect'}
              </button>
            </>
          )
        }
      >
        {bluetoothOff && <Notice tone="warn" message="Bluetooth is off. Connect will ask to switch it on." />}
        {vpnActive && (
          <Notice
            tone="warn"
            message="A VPN is on. It sends the app's traffic away from the camera, so pause it before connecting."
          />
        )}
        {!camera.step && <LastVisitSummary />}
        {camera.step && <StepList current={camera.step} active={connecting} />}
        <ErrorCallout error={camera.error && !/cancel/i.test(camera.error.message) ? camera.error : null} />
      </Card>

      <OnThisPhone camera={camera} />
      {native && rememberedName && <QuickActions camera={camera} name={rememberedName} />}
      <OtherWays camera={camera} />
      <p className="muted small privacy-note">
        Works offline · No account · No tracking · Open source. The app talks only to your camera; footage and
        locations stay on this phone.
      </p>
    </div>
  );
}

/** Each camera's last list, browsable with no camera: thumbnails, and clips cached here play. */
function OnThisPhone({ camera }: { camera: CameraState }) {
  const lists = savedLists();
  if (lists.length === 0) return null;
  return (
    <Card title="On this phone" description="Look through footage without the camera. Clips cached here play offline.">
      <ul className="saved-lists">
        {lists.map((list) => (
          <li key={list.camera.deviceId ?? list.camera.model}>
            <span>
              <strong>{list.camera.model}</strong>
              <span className="muted small">
                {' '}
                · {list.items.length} items, as of {visitTime.format(list.savedAt)}
              </span>
            </span>
            <button className="secondary" onClick={() => camera.browseOffline(list)} disabled={camera.pending !== null}>
              Browse
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** "Last time: Dash Cam Mini 2, Mon 18:04 · 3 events, 412 clips". */
function LastVisitSummary() {
  const visit = lastVisit();
  if (!visit) return null;
  return (
    <p className="muted small">
      Last time: {visit.model}, {visitTime.format(visit.at)} · {visit.events} {visit.events === 1 ? 'event' : 'events'},{' '}
      {visit.clips} clips
    </p>
  );
}

/** Over Bluetooth only: quicker than joining the Wi-Fi when you just want the moment kept. */
function QuickActions({ camera, name }: { camera: CameraState; name: string }) {
  const busy = camera.pending !== null;
  return (
    <Card
      title="Without Wi-Fi"
      description={`Tell ${name} to keep the clip it's recording, or to take a photo, over Bluetooth.`}
      actions={
        <>
          <button className="secondary" onClick={() => camera.quickAction('photo')} disabled={busy}>
            Take photo
          </button>
          {camera.pending === 'quick' ? (
            <button className="secondary" onClick={camera.cancelConnecting}>
              Cancel
            </button>
          ) : (
            <button className="secondary" onClick={() => camera.quickAction('clip')} disabled={busy}>
              Save clip
            </button>
          )}
        </>
      }
    >
      <Notice message={camera.notice} />
    </Card>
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
