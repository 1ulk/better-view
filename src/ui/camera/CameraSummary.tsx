import { useState } from 'react';
import type { CameraNetwork } from '../../bluetooth/cameraWifi';
import { formatBytes, storageSummary } from '../../camera/mediaLibrary';
import { isNativeApp } from '../../platform/nativeApp';
import { Card, ErrorCallout, Notice } from '../shared';
import type { CameraState } from './useCamera';

/** The camera's name, how full its card is, and what you can ask it to do. */
export function CameraSummary({ camera, onShowLoop }: { camera: CameraState; onShowLoop(): void }) {
  const { info, address } = camera.connection!;
  const busy = camera.pending !== null;
  const storage = storageSummary(camera.status);
  /** The camera tapped in the switcher, waiting for "Switch" to be confirmed. */
  const [switchTo, setSwitchTo] = useState<CameraNetwork | null>(null);
  if (camera.connection!.offline) return <OfflineSummary camera={camera} />;
  const label = (network: CameraNetwork) => camera.cameras.find((each) => each.network.ssid === network.ssid)?.label;

  return (
    <Card
      title={info.model}
      description={[info.firmware && `Firmware ${info.firmware}`, address].filter(Boolean).join(' · ')}
      actions={
        <>
          <button onClick={camera.saveVideo} disabled={busy} title="Keep the clip the camera is recording now">
            {camera.pending === 'save' ? 'Saving…' : 'Save current clip'}
          </button>
          <button className="secondary" onClick={camera.snapPicture} disabled={busy}>
            {camera.pending === 'snap' ? 'Taking…' : 'Take photo'}
          </button>
          <button className="secondary" onClick={camera.refresh} disabled={busy}>
            {camera.pending === 'refresh' ? 'Refreshing…' : 'Refresh'}
          </button>
        </>
      }
    >
      {camera.cameras.length > 1 && (
        <div className="segmented" role="radiogroup" aria-label="Camera">
          {camera.cameras.map(({ network, label, current }) => (
            <button
              key={network.ssid}
              role="radio"
              aria-checked={current}
              disabled={busy && !current}
              onClick={() => setSwitchTo(current ? null : network)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {switchTo && (
        <div className="callout confirm">
          <span>
            Switch to {label(switchTo)}? The app leaves {info.model}'s Wi-Fi and joins {label(switchTo)}'s.
          </span>
          <div className="button-row">
            <button
              onClick={() => {
                setSwitchTo(null);
                void camera.switchCamera(switchTo);
              }}
            >
              Switch
            </button>
            <button className="secondary" onClick={() => setSwitchTo(null)}>
              Stay
            </button>
          </div>
        </div>
      )}
      {storage && (
        <div className="storage">
          <div
            className={storage.low ? 'storage-bar low' : 'storage-bar'}
            role="meter"
            aria-label="Card space used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(storage.usedFraction * 100)}
          >
            <span style={{ width: `${storage.usedFraction * 100}%` }} />
          </div>
          <span className="muted small">
            {formatBytes(storage.availableBytes)} free of {formatBytes(storage.totalBytes)}
          </span>
        </div>
      )}
      {storage?.low && (
        <Notice
          tone="warn"
          message={
            <>
              The card is nearly full, so the camera is overwriting its oldest loop recordings.{' '}
              <button className="link" onClick={onShowLoop}>
                Review loop recordings
              </button>
            </>
          }
        />
      )}
      <ErrorCallout error={camera.error} />
    </Card>
  );
}

const savedTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Browsing with no camera: what the list is, and what can be played. */
function OfflineSummary({ camera }: { camera: CameraState }) {
  const { info, offline } = camera.connection!;
  const onPhone = camera.media.filter((item) => item.onPhone).length;
  return (
    <Card
      title={info.model}
      description={`Offline · the camera's list as of ${savedTime.format(offline!.savedAt)}`}
      actions={
        isNativeApp() && (
          <button onClick={camera.reconnect} disabled={camera.pending !== null}>
            Reconnect
          </button>
        )
      }
    >
      {offline!.wifiOff && (
        <Notice tone="warn" message="The camera's Wi-Fi switched off, so this is what's on the phone. Reconnect to see everything." />
      )}
      <Notice
        message={
          onPhone > 0
            ? `${onPhone} ${onPhone === 1 ? 'clip is' : 'clips are'} on this phone and play without the camera. The rest are on the camera.`
            : 'No clips are on this phone yet. Clips you watch to the end in full quality, or save, are kept here.'
        }
      />
      <ErrorCallout error={camera.error} />
    </Card>
  );
}
