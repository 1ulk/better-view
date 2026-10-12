import { useEffect, useMemo, useRef, useState } from 'react';
import { toHex } from '../protocol/bytes';
import type { FrameLogEntry } from '../session/gfdiSession';
import { ArrowIcon } from './icons';
import { Card } from './shared';

interface PacketLogProps {
  frames: FrameLogEntry[];
  onClear(): void;
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
} as Intl.DateTimeFormatOptions);

export function matchesFilter(frame: FrameLogEntry, filter: string): boolean {
  if (!filter) return true;
  const needle = filter.toLowerCase();
  return [frame.name, String(frame.type), frame.note ?? '', frame.direction].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

/** Download the log as JSON, with payloads as hex, for sharing or offline analysis. */
function exportFrames(frames: FrameLogEntry[]) {
  const rows = frames.map((frame) => ({ ...frame, time: frame.time.toISOString(), payload: toHex(frame.payload, '') }));
  const url = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: `garmin-packets-${Date.now()}.json` });
  anchor.click();
  URL.revokeObjectURL(url);
}

export function PacketLog({ frames, onClear }: PacketLogProps) {
  const [filter, setFilter] = useState('');
  const [followLatest, setFollowLatest] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);
  const visible = useMemo(() => frames.filter((frame) => matchesFilter(frame, filter)), [frames, filter]);

  useEffect(() => {
    if (followLatest) bottom.current?.scrollIntoView?.({ block: 'nearest' });
  }, [visible.length, followLatest]);

  return (
    <Card
      className="packet-log"
      title={
        <>
          Packets <span className="muted small">{frames.length}</span>
        </>
      }
      actions={
        <>
          <input
            className="filter"
            placeholder="Filter: name, id, note…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="Filter packets"
          />
          <label className="inline-toggle">
            <input type="checkbox" checked={followLatest} onChange={(event) => setFollowLatest(event.target.checked)} />
            Follow
          </label>
          <button className="secondary" onClick={() => exportFrames(frames)} disabled={frames.length === 0}>
            Export
          </button>
          <button className="secondary" onClick={onClear} disabled={frames.length === 0}>
            Clear
          </button>
        </>
      }
    >
      <div className="log-scroll" role="log">
        {visible.length === 0 && <p className="muted empty">No packets yet.</p>}
        {visible.map((frame) => (
          <details key={frame.id} className={`log-row log-${frame.direction}`}>
            <summary>
              <span className="log-time mono">{timeFormat.format(frame.time)}</span>
              <span className="log-direction" title={frame.direction === 'in' ? 'From device' : 'To device'}>
                <ArrowIcon direction={frame.direction} />
              </span>
              <span className="log-name">{frame.name}</span>
              <span className="log-type mono muted">{frame.type}</span>
              <span className="log-note">{frame.note}</span>
            </summary>
            <pre className="mono hex">{toHex(frame.payload) || '(empty payload)'}</pre>
          </details>
        ))}
        <div ref={bottom} />
      </div>
    </Card>
  );
}
