/**
 * "Read plates" for the clip in the viewer: the plates seen in it, each with
 * its picture, the car's colour and when it was clearest. Reading happens on
 * the phone; results are kept with this clip only (plateStore).
 */
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../../camera/mediaLibrary';
import { CLEAR_READING, forgetPlates, loadPlates, savePlates, type ClipPlates, type PlateFound } from '../../camera/plateStore';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import type { PlateProgress } from '../../platform/plateReader';
import { isCancelled } from '../../util/async';
import { ErrorCallout } from '../shared';

export type ReadPlates = (
  item: CameraMediaItem,
  onProgress: (progress: PlateProgress) => void,
  signal: AbortSignal,
) => Promise<PlateFound[]>;

interface PlatesPanelProps {
  item: CameraMediaItem;
  read: ReadPlates;
  /** Show the moment a plate was clearest (seek the player there). */
  onShow(seconds: number): void;
}

export function PlatesPanel({ item, read, onShow }: PlatesPanelProps) {
  const [results, setResults] = useState<ClipPlates | undefined>(() => loadPlates(item));
  const [progress, setProgress] = useState<PlateProgress | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const reading = useRef<AbortController | null>(null);

  // Stop reading if the viewer moves on.
  useEffect(() => () => reading.current?.abort(), []);

  const start = async () => {
    const controller = new AbortController();
    reading.current = controller;
    setError(null);
    setProgress({ stage: 'download', fraction: 0 });
    try {
      const plates = await read(item, setProgress, controller.signal);
      savePlates(item, plates);
      setResults(loadPlates(item) ?? { readAt: new Date(), plates });
    } catch (problem) {
      if (!isCancelled(problem)) setError(problem instanceof Error ? problem : new Error(String(problem)));
    } finally {
      reading.current = null;
      setProgress(null);
    }
  };

  const remove = () => {
    forgetPlates([item]);
    setResults(undefined);
  };

  return (
    <section className="plates" aria-label="Number plates">
      {progress ? (
        <div className="plates-progress">
          <span>
            {progress.stage === 'download' ? 'Getting full quality' : 'Reading plates'}{' '}
            {Math.round(progress.fraction * 100)}%
          </span>
          <button className="secondary small-button" onClick={() => reading.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : results ? (
        <>
          {results.plates.length === 0 ? (
            <p className="muted small">No plates found in this clip.</p>
          ) : (
            <ul className="plate-list">
              {results.plates.map((plate) => (
                <li key={`${plate.text}@${plate.firstSeen}`}>
                  <PlateRow plate={plate} onShow={onShow} />
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">
            Read on this phone and kept with this clip only.{' '}
            <button className="link" onClick={remove}>
              Remove plates
            </button>
          </p>
        </>
      ) : (
        <div className="plates-progress">
          <button className="secondary" onClick={() => void start()}>
            Read plates
          </button>
          <span className="muted small">On this phone; kept with this clip only.</span>
        </div>
      )}
      <ErrorCallout error={error} />
    </section>
  );
}

function PlateRow({ plate, onShow }: { plate: PlateFound; onShow(seconds: number): void }) {
  const clear = plate.confidence >= CLEAR_READING;
  const details = [
    plate.colour && `${plate.colour} car`,
    plate.region !== 'United Kingdom' && plate.region !== 'Unknown' && plate.region,
    `at ${formatDuration(plate.bestTime)}`,
  ].filter(Boolean);
  return (
    <button className="plate" onClick={() => onShow(plate.bestTime)} aria-label={`${plate.display}, show in the video`}>
      <img src={plate.picture} alt="" />
      <span className="plate-text">
        <strong className={clear ? undefined : 'unclear'}>{plate.display}</strong>
        {!clear && <span className="media-badge">best guess</span>}
        <span className="muted small">{details.join(' · ')}</span>
      </span>
    </button>
  );
}
