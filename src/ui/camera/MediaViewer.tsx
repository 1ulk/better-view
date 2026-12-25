import { useEffect, useRef, useState } from 'react';
import { driveOf, formatBytes, formatDuration, nextInDrive } from '../../camera/mediaLibrary';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { isNativeApp } from '../../platform/nativeApp';
import { ChevronIcon, CloseIcon } from '../icons';
import { ConfirmButton, ErrorCallout } from '../shared';
import { zoomTransform } from './pinchZoom';
import { canReadPlates, readPlates } from '../../platform/plateReader';
import { RouteSketch, SpeedBadge } from './ClipGps';
import { PlatesPanel } from './PlatesPanel';
import { useGpsTrack } from './useGpsTrack';
import { usePinchZoom } from './usePinchZoom';
import { usePlayback } from './usePlayback';
import { useSaveToPhone, type SaveState } from './useSaveToPhone';

interface MediaViewerProps {
  items: CameraMediaItem[];
  openId: string;
  isDemo: boolean;
  /** Browsing with no camera: only clips on the phone can be played. */
  offline?: boolean;
  deleting: boolean;
  onNavigate(id: string): void;
  onClose(): void;
  onDelete(item: CameraMediaItem): Promise<void>;
}

const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function MediaViewer(props: MediaViewerProps) {
  const item = props.items.find((each) => each.id === props.openId);
  if (!item) return null;
  // Keep hooks in a child so removing the open item unmounts it cleanly.
  return <MediaViewerContent key={item.id} {...props} item={item} />;
}

interface MediaViewerContentProps extends MediaViewerProps {
  item: CameraMediaItem;
}

function MediaViewerContent({ items, openId, isDemo, offline, deleting, onNavigate, onClose, onDelete, item }: MediaViewerContentProps) {
  const index = items.findIndex((each) => each.id === openId);
  const previous = items[index - 1];
  const next = items[index + 1];
  // The parent keys this component by item, so this state starts fresh for every item.
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const saving = useSaveToPhone(item);
  const playback = usePlayback(item, isDemo, video);
  const track = useGpsTrack(item, isDemo);
  /** Playback position, for the speed and route that follow it. */
  const [time, setTime] = useState(0);
  const { frame, zoom, zoomed, ...zoomGestures } = usePinchZoom();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft' && previous) onNavigate(previous.id);
      if (event.key === 'ArrowRight' && next) onNavigate(next.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previous, next, onClose, onNavigate]);

  /** Offline, only what's cached on the phone can be shown. */
  const onCameraOnly = !!offline && !item.onPhone;

  // Saving downloads the clip again; playing at the same time would split the camera's slow Wi-Fi between the two.
  const save = () => {
    video.current?.pause();
    void saving.save();
  };

  // The camera won't delete a file it's still streaming, so stop the player first.
  /** Show the moment a plate was clearest: there, paused. */
  const showMoment = (seconds: number) => {
    const player = video.current;
    if (!player) return;
    player.pause();
    player.currentTime = seconds;
  };

  const deleteItem = () => {
    const player = video.current;
    if (player) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    void onDelete(item);
  };

  // A drive is recorded as one-minute clips; play straight on into the next one.
  const drive = driveOf(items, item);
  const nextClip = nextInDrive(items, item);
  const details = [
    item.date && fullDate.format(item.date),
    item.durationSeconds !== undefined && formatDuration(item.durationSeconds),
    item.sizeBytes !== undefined && formatBytes(item.sizeBytes),
    drive.length > 1 && `Clip ${drive.indexOf(item) + 1} of ${drive.length} in this drive`,
    playback.quality === 'preview' &&
      `Preview quality · HD ${playback.fullFraction === undefined ? 'loading' : `${Math.round(playback.fullFraction * 100)}%`}`,
  ].filter(Boolean);

  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div
        className="viewer"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="viewer-stage">
          {track && track.length > 0 && <SpeedBadge track={track} time={time} />}
          {onCameraOnly && (
            <div className="viewer-message">
              {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" />}
              <p>This {item.kind === 'photo' ? 'photo' : 'clip'} is on the camera. Connect to the camera to see it.</p>
            </div>
          )}
          {!onCameraOnly && item.kind === 'video' && !playbackFailed && playback.src && (
            <div className="zoom-frame" ref={frame} {...zoomGestures}>
              <video
                ref={video}
                src={playback.src}
                poster={item.thumbnailUrl}
                style={{ transform: zoomTransform(zoom) }}
                // Zoomed, the built-in controls would be magnified off screen; double-tap zooms back out to them.
                controls={!zoomed}
                autoPlay
                playsInline
                preload="auto"
                onEnded={() => nextClip && onNavigate(nextClip.id)}
                onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
                onError={() => !playback.onError() && setPlaybackFailed(true)}
              />
              {zoomed && <span className="zoom-badge">{zoom.scale.toFixed(1)}× · double-tap to zoom out</span>}
            </div>
          )}
          {item.kind === 'video' && playbackFailed && (
            <div className="viewer-message">
              {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" />}
              <p>
                {isDemo
                  ? 'Demo clips have no footage.'
                  : "This clip can't be played here. Save it to the phone instead."}
              </p>
            </div>
          )}
          {!onCameraOnly && item.kind !== 'video' && <img src={item.url} alt={item.name} />}

          {previous && (
            <button className="viewer-nav left" aria-label="Previous" onClick={() => onNavigate(previous.id)}>
              <ChevronIcon direction="left" />
            </button>
          )}
          {next && (
            <button className="viewer-nav right" aria-label="Next" onClick={() => onNavigate(next.id)}>
              <ChevronIcon direction="right" />
            </button>
          )}
        </div>

        <div className="viewer-bar">
          <div>
            <strong>{item.name}</strong>
            <div className="muted small">{details.join(' · ')}</div>
          </div>
          {track && track.length > 0 && <RouteSketch track={track} time={time} />}
          <div className="button-row">
            {onCameraOnly ? null : isNativeApp() && !isDemo ? (
              <SaveButtons state={saving.state} onSave={save} onShare={saving.share} />
            ) : (
              <a className="button secondary" href={item.url} download={item.name}>
                Download
              </a>
            )}
            {!offline && (
              <ConfirmButton
                confirm="Really delete?"
                busy={deleting}
                busyLabel="Deleting…"
                disabled={saving.state.stage === 'saving'}
                onConfirm={deleteItem}
              >
                Delete
              </ConfirmButton>
            )}
            <button className="icon-button" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </div>
        {!isDemo && !onCameraOnly && canReadPlates(item) && (
          <PlatesPanel item={item} read={readPlates} onShow={showMoment} />
        )}
      </div>
    </div>
  );
}

interface SaveButtonsProps {
  state: SaveState;
  onSave(): void;
  onShare(): void;
}

/** "Save to phone" with progress, then "Share" once it's in the gallery. */
function SaveButtons({ state, onSave, onShare }: SaveButtonsProps) {
  switch (state.stage) {
    case 'idle':
      return (
        <button className="secondary" onClick={onSave}>
          Save to phone
        </button>
      );
    case 'saving':
      return (
        <button className="secondary" disabled>
          Saving {Math.round(state.fraction * 100)}%
        </button>
      );
    case 'saved':
      return <button onClick={onShare}>Share</button>;
    case 'failed':
      return (
        <>
          <ErrorCallout error={state.error} />
          <button className="secondary" onClick={onSave}>
            Try again
          </button>
        </>
      );
  }
}
