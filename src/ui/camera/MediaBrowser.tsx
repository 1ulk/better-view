import { useEffect, useMemo, useState } from 'react';
import { filterMedia, formatDuration, groupByDay, type MediaFilter } from '../../camera/mediaLibrary';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { CameraIcon, ImageIcon, PlayIcon, StarIcon } from '../icons';
import { Card, ErrorCallout } from '../shared';
import { MediaViewer } from './MediaViewer';
import type { CameraState } from './useCamera';

const FILTERS: Array<[MediaFilter, string]> = [
  ['all', 'All'],
  ['events', 'Events'],
  ['parking', 'Parking'],
  ['loop', 'Loop recordings'],
  ['photo', 'Photos'],
];

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export function MediaBrowser({ camera }: { camera: CameraState }) {
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const visible = useMemo(() => filterMedia(camera.media, filter), [camera.media, filter]);
  const days = useMemo(() => groupByDay(visible), [visible]);
  const busy = camera.pending !== null;
  const { info } = camera.connection!;
  const { setViewing } = camera;

  // While a clip is open, background thumbnail loading pauses so playback gets the bandwidth.
  useEffect(() => {
    setViewing(openId !== null);
    return () => setViewing(false);
  }, [openId, setViewing]);

  return (
    <div className="stack">
      <Card
        title={info.model}
        description={[info.firmware && `Firmware ${info.firmware}`, camera.connection!.address].filter(Boolean).join(' · ')}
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
        <ErrorCallout error={camera.error} />
      </Card>

      <div className="segmented" role="radiogroup" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button key={id} role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}>
            {label} <span className="tab-count">{filterMedia(camera.media, id).length}</span>
          </button>
        ))}
      </div>

      {days.length === 0 && <p className="muted empty">Nothing here yet.</p>}
      {days.map((day) => (
        <section key={day.key} className="media-day">
          <h3>{day.label}</h3>
          <ul className="media-grid">
            {day.items.map((item) => (
              <li key={item.id}>
                <MediaTile item={item} onOpen={() => setOpenId(item.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {openId && (
        <MediaViewer
          key={openId}
          items={visible}
          openId={openId}
          isDemo={camera.connection!.isDemo}
          deleting={camera.pending === 'delete'}
          onNavigate={setOpenId}
          onClose={() => setOpenId(null)}
          onDelete={async (item) => {
            await camera.deleteMedia([item]);
            setOpenId(null);
          }}
        />
      )}
    </div>
  );
}

function MediaTile({ item, onOpen }: { item: CameraMediaItem; onOpen(): void }) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const label = `${item.kind === 'video' ? 'Video' : 'Photo'} ${item.name}`;

  return (
    <button className="media-tile" onClick={onOpen} aria-label={label}>
      {item.thumbnailUrl && !thumbnailFailed ? (
        <img src={item.thumbnailUrl} alt="" loading="lazy" onError={() => setThumbnailFailed(true)} />
      ) : (
        <span className="media-placeholder">{item.kind === 'photo' ? <ImageIcon size={28} /> : <CameraIcon />}</span>
      )}
      <span className="media-overlay">
        <span className="media-time">{item.date ? timeOfDay.format(item.date) : item.name}</span>
        {item.favorite && (
          <span className="media-badge saved" title="Event (kept until deleted)">
            <StarIcon />
          </span>
        )}
        {item.kind === 'video' && (
          <span className="media-badge">
            <PlayIcon size={12} />
            {item.durationSeconds !== undefined && formatDuration(item.durationSeconds)}
          </span>
        )}
      </span>
    </button>
  );
}
