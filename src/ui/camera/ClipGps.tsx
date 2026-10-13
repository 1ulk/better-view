import type { GpsPoint } from '../../camera/clipGps';
import { formatSpeed, mapLink, positionAt, sketchRoute } from '../../camera/clipGps';
import { isNativeApp } from '../../platform/nativeApp';

/** Speed shown over the playing video. */
export function SpeedBadge({ track, time }: { track: GpsPoint[]; time: number }) {
  const here = positionAt(track, time);
  if (!here) return null;
  return (
    <span className="speed-badge" aria-label="Speed">
      {formatSpeed(here.speedKmh)}
    </span>
  );
}

const SKETCH_WIDTH = 120;
const SKETCH_HEIGHT = 72;

/**
 * The route drawn from the clip's own GPS, with a dot that follows playback.
 * No map tiles, so it works without internet and shares nothing.
 */
export function RouteSketch({ track, time }: { track: GpsPoint[]; time: number }) {
  const here = positionAt(track, time);
  if (!here || track.length < 2) return null;
  const { points, project } = sketchRoute(track, SKETCH_WIDTH, SKETCH_HEIGHT);
  const dot = project(here);
  return (
    <div className="route">
      <svg
        className="route-sketch"
        viewBox={`0 0 ${SKETCH_WIDTH} ${SKETCH_HEIGHT}`}
        width={SKETCH_WIDTH}
        height={SKETCH_HEIGHT}
        role="img"
        aria-label="Route"
      >
        <polyline points={points} />
        <circle cx={dot.x} cy={dot.y} r={4} />
      </svg>
      <a className="button secondary small-button" href={mapLink(here, isNativeApp())} target="_blank" rel="noreferrer">
        Open in maps
      </a>
    </div>
  );
}
