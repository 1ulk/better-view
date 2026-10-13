import { useEffect, useState } from 'react';
import { formatBytes, formatDuration } from '../../camera/mediaLibrary';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { isNativeApp } from '../../platform/nativeApp';
import { ChevronIcon, CloseIcon } from '../icons';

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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [lowRes, setLowRes] = useState(false);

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
  const videoUrl = lowRes && item.lowResUrl ? item.lowResUrl : item.url;
  const details = [
    item.date && fullDate.format(item.date),
    item.durationSeconds !== undefined && formatDuration(item.durationSeconds),
    item.sizeBytes !== undefined && formatBytes(item.sizeBytes),
    item.favorite && 'Event',
  ].filter(Boolean);

  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer" role="dialog" aria-modal="true" aria-label={item.name} onClick={(event) => event.stopPropagation()}>
        <div className="viewer-stage">
          {item.kind === 'video' && !playbackFailed && (
            <video
              src={videoUrl}
              poster={item.thumbnailUrl}
              controls
              autoPlay
              playsInline
              preload="auto"
              onError={() => setPlaybackFailed(true)}
            />
          )}
          {item.kind === 'video' && playbackFailed && (
            <div className="viewer-message">
              {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" />}
              <p>{isDemo ? 'Demo clips have no footage.' : "This clip can't be played in the browser. Download it instead."}</p>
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
            {item.kind === 'video' && item.lowResUrl && (
              <label className="inline-toggle">
                <input type="checkbox" checked={lowRes} onChange={(event) => setLowRes(event.target.checked)} />
                Low-res
              </label>
            )}
            {/* The app's WebView can't save links; downloading is browser-only for now. */}
            {!isNativeApp() && (
              <a className="button secondary" href={item.url} download={item.name}>
                Download
              </a>
            )}
            {confirmingDelete ? (
              <button className="danger" onClick={() => onDelete(item)} disabled={deleting}>
                {deleting ? 'Deleting…' : 'Really delete?'}
              </button>
            ) : (
              <button className="secondary" onClick={() => setConfirmingDelete(true)}>
                Delete
              </button>
            )}
            <button className="icon-button" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
