import { useEffect, useMemo, useState } from 'react';
import { categoryLabel, filterMedia, formatBytes, formatDuration, groupByDay, totalBytes, type MediaFilter } from '../../camera/mediaLibrary';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { CameraIcon, CheckIcon, ImageIcon, PlayIcon } from '../icons';
import { ConfirmButton } from '../shared';
import { CameraSummary } from './CameraSummary';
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

const countOf = (items: CameraMediaItem[]) => `${items.length} ${items.length === 1 ? 'item' : 'items'}`;

export function MediaBrowser({ camera }: { camera: CameraState }) {
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  /** Ids picked for deleting; null when not in selection mode. */
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const visible = useMemo(() => filterMedia(camera.media, filter), [camera.media, filter]);
  const days = useMemo(() => groupByDay(visible), [visible]);
  const picked = useMemo(() => visible.filter((item) => selected?.has(item.id)), [visible, selected]);
  const deleting = camera.pending === 'delete';
  const { setViewing } = camera;

  // While a clip is open, background thumbnail loading pauses so playback gets the bandwidth.
  useEffect(() => {
    setViewing(openId !== null);
    return () => setViewing(false);
  }, [openId, setViewing]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const deleteItems = async (items: CameraMediaItem[]) => {
    await camera.deleteMedia(items);
    setSelected(null);
  };

  return (
    <div className="stack">
      <CameraSummary camera={camera} onShowLoop={() => setFilter('loop')} />

      <div className="segmented" role="radiogroup" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button key={id} role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}>
            {label} <span className="tab-count">{filterMedia(camera.media, id).length}</span>
          </button>
        ))}
      </div>

      {visible.length > 0 && (
        <div className="media-toolbar">
          {selected ? (
            <>
              <span className="grow">
                {picked.length} selected{picked.length > 0 && ` · ${formatBytes(totalBytes(picked))}`}
              </span>
              <button className="secondary" onClick={() => setSelected(new Set(visible.map((item) => item.id)))}>
                Select all
              </button>
              <ConfirmButton
                key={picked.length}
                confirm={`Really delete ${countOf(picked)}?`}
                busy={deleting}
                busyLabel="Deleting…"
                disabled={picked.length === 0}
                onConfirm={() => void deleteItems(picked)}
              >
                Delete {picked.length || ''}
              </ConfirmButton>
              <button className="secondary" onClick={() => setSelected(null)}>
                Done
              </button>
            </>
          ) : (
            <>
              <span className="grow" />
              {filter === 'loop' && (
                <ConfirmButton
                  confirm={`Delete ${countOf(visible)} (${formatBytes(totalBytes(visible))})?`}
                  busy={deleting}
                  busyLabel="Deleting…"
                  onConfirm={() => void deleteItems(visible)}
                >
                  Delete all loop recordings
                </ConfirmButton>
              )}
              <button className="secondary" onClick={() => setSelected(new Set())}>
                Select
              </button>
            </>
          )}
        </div>
      )}

      {days.length === 0 && <p className="muted empty">Nothing here yet.</p>}
      {days.map((day) => (
        <section key={day.key} className="media-day">
          <h3>{day.label}</h3>
          <ul className="media-grid">
            {day.items.map((item) => (
              <li key={item.id}>
                <MediaTile
                  item={item}
                  selected={selected ? selected.has(item.id) : undefined}
                  onOpen={() => (selected ? toggle(item.id) : setOpenId(item.id))}
                />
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
          deleting={deleting}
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

interface MediaTileProps {
  item: CameraMediaItem;
  /** Undefined when not selecting. */
  selected?: boolean;
  onOpen(): void;
}

function MediaTile({ item, selected, onOpen }: MediaTileProps) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const label = `${item.kind === 'video' ? 'Video' : 'Photo'} ${item.name}`;
  const category = categoryLabel(item);

  return (
    <button
      className={selected ? 'media-tile selected' : 'media-tile'}
      onClick={onOpen}
      aria-label={label}
      aria-pressed={selected}
    >
      {item.thumbnailUrl && !thumbnailFailed ? (
        <img src={item.thumbnailUrl} alt="" loading="lazy" onError={() => setThumbnailFailed(true)} />
      ) : (
        <span className="media-placeholder">{item.kind === 'photo' ? <ImageIcon size={28} /> : <CameraIcon />}</span>
      )}
      {selected !== undefined && (
        <span className="media-check" aria-hidden="true">
          {selected && <CheckIcon />}
        </span>
      )}
      <span className="media-overlay">
        <span className="media-time">{item.date ? timeOfDay.format(item.date) : item.name}</span>
        {category && <span className={`media-badge category-${item.subtype ?? 'saved'}`}>{category}</span>}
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
