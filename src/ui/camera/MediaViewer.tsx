import { useEffect, useRef, useState } from 'react';
import { driveOf, formatBytes, formatDuration, nextInDrive } from '../../camera/mediaLibrary';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { isNativeApp } from '../../platform/nativeApp';
import { ChevronIcon, CloseIcon } from '../icons';
import { ConfirmButton, ErrorCallout } from '../shared';
import { useSaveToPhone, type SaveState } from './useSaveToPhone';

interface MediaViewerProps {
  items: CameraMediaItem[];
  openId: string;
  isDemo: boolean;
  deleting: boolean;
  onNavigate(id: string): void;
  onClose(): void;
  onDelete(item: CameraMediaItem): Promise<void>;
}

const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function MediaViewer({ items, openId, isDemo, deleting, onNavigate, onClose, onDelete }: MediaViewerProps) {
  const index = items.findIndex((item) => item.id === openId);
  const item = items[index];
  const previous = items[index - 1];
  const next = items[index + 1];
  // The parent keys this component by item, so this state starts fresh for every item.
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const saving = useSaveToPhone(item);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft' && previous) onNavigate(previous.id);
      if (event.key === 'ArrowRight' && next) onNavigate(next.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previous, next, onClose, onNavigate]);

  if (!item) return null;

  // Saving downloads the clip again; playing at the same time would split the camera's slow Wi-Fi between the two.
  const save = () => {
    video.current?.pause();
    void saving.save();
  };

  // The camera won't delete a file it's still streaming, so stop the player first.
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
  ].filter(Boolean);

  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer" role="dialog" aria-modal="true" aria-label={item.name} onClick={(event) => event.stopPropagation()}>
        <div className="viewer-stage">
          {item.kind === 'video' && !playbackFailed && (
            <video
              ref={video}
              src={item.url}
              poster={item.thumbnailUrl}
              controls
              autoPlay
              playsInline
              preload="auto"
              onEnded={() => nextClip && onNavigate(nextClip.id)}
              onError={() => setPlaybackFailed(true)}
            />
          )}
          {item.kind === 'video' && playbackFailed && (
            <div className="viewer-message">
              {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" />}
              <p>{isDemo ? 'Demo clips have no footage.' : "This clip can't be played here. Save it to the phone instead."}</p>
            </div>
          )}
          {item.kind !== 'video' && <img src={item.url} alt={item.name} />}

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
          <div className="button-row">
            {isNativeApp() && !isDemo ? (
              <SaveButtons state={saving.state} onSave={save} onShare={saving.share} />
            ) : (
              <a className="button secondary" href={item.url} download={item.name}>
                Download
              </a>
            )}
            <ConfirmButton
              confirm="Really delete?"
              busy={deleting}
              busyLabel="Deleting…"
              disabled={saving.state.stage === 'saving'}
              onConfirm={deleteItem}
            >
              Delete
            </ConfirmButton>
            <button className="icon-button" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </div>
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
