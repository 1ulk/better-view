/**
 * "Read plates" for the clip in the viewer: the plates seen in it, each with
 * its picture, the car's colour and when it was clearest. Reading happens on
 * the phone; results are kept with this clip only (plateStore).
 */
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../../camera/mediaLibrary';
import { CLEAR_READING, forgetPlates, loadPlates, savePlates, type ClipPlates, type PlateFound } from '../../camera/plateStore';
import type { CameraMediaItem } from '../../camera/virbProtocol';
import { copyText } from '../../platform/clipboard';
import type { PlateProgress } from '../../platform/plateReader';
import { isCancelled } from '../../util/async';
import { ErrorCallout, Notice } from '../shared';

/**
 * DVLA's official "Check if a vehicle is taxed and has an MOT" (it also shows
 * the make and colour, handy for confirming a best guess). It can't be
 * pre-filled from a link, so the plate is copied for pasting. The app sends
 * nothing: the check happens in the browser, only when tapped.
 */
export const VEHICLE_CHECK_URL = 'https://vehicleenquiry.service.gov.uk/';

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
  /** The plate just copied for the GOV.UK checker, to say so (or to say to type it if copying failed). */
  const [copied, setCopied] = useState<{ plate: string; ok: boolean } | null>(null);
  const reading = useRef<AbortController | null>(null);

  const copyForCheck = (plate: PlateFound) => void copyText(plate.text).then((ok) => setCopied({ plate: plate.text, ok }));

  // Stop reading if the viewer moves on.
  useEffect(() => () => reading.current?.abort(), []);

  const start = async () => {
    if (reading.current) return; // a double tap must not start a second native read
    const controller = new AbortController();
    reading.current = controller;
    setError(null);
    setProgress({ stage: 'download', fraction: 0 });
    try {
      const plates = await read(item, setProgress, controller.signal);
      if (controller.signal.aborted) return;
      savePlates(item, plates);
      setResults(loadPlates(item) ?? { readAt: new Date(), plates });
    } catch (problem) {
      if (!isCancelled(problem)) setError(problem instanceof Error ? problem : new Error(String(problem)));
    } finally {
      if (reading.current === controller) {
        reading.current = null;
        setProgress(null);
      }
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
                  <PlateRow plate={plate} onShow={onShow} onCheck={copyForCheck} />
                </li>
              ))}
            </ul>
          )}
          {copied && (
            <Notice
              message={
                copied.ok
                  ? `${copied.plate} copied. Paste it into the GOV.UK checker that's opening.`
                  : `Type ${copied.plate} into the GOV.UK checker that's opening.`
              }
            />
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

interface PlateRowProps {
  plate: PlateFound;
  onShow(seconds: number): void;
  onCheck(plate: PlateFound): void;
}

function PlateRow({ plate, onShow, onCheck }: PlateRowProps) {
  const clear = plate.confidence >= CLEAR_READING;
  const details = [
    plate.colour && `${plate.colour} car`,
    plate.region !== 'United Kingdom' && plate.region !== 'Unknown' && plate.region,
    `at ${formatDuration(plate.bestTime)}`,
  ].filter(Boolean);
  return (
    <div className="plate">
      <button className="plate-main" onClick={() => onShow(plate.bestTime)} aria-label={`${plate.display}, show in the video`}>
        <img src={plate.picture} alt="" />
        <span className="plate-text">
          <strong className={clear ? undefined : 'unclear'}>{plate.display}</strong>
          {!clear && <span className="media-badge">best guess</span>}
          <span className="muted small">{details.join(' · ')}</span>
        </span>
      </button>
      {plate.region === 'United Kingdom' && (
        <a
          className="button secondary small-button"
          href={VEHICLE_CHECK_URL}
          target="_blank"
          rel="noreferrer"
          title="Opens DVLA's checker in your browser, with the plate copied to paste in"
          onClick={() => onCheck(plate)}
        >
          Tax &amp; MOT
        </a>
      )}
    </div>
  );
}
