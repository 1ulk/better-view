/**
 * The maths for pinch-to-zoom on the video: a scale plus a pan offset (in
 * pixels, applied after scaling about the centre), kept so the zoomed video
 * always fills the frame.
 */
export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 5;

/** Move a zoomed video by a finger drag of (dx, dy). */
export function panBy(zoom: Zoom, dx: number, dy: number, frame: Size): Zoom {
  return clampZoom({ ...zoom, x: zoom.x + dx, y: zoom.y + dy }, frame);
}

/** Keep the pan within what the zoomed video covers, so no empty edge shows. */
export function clampZoom(zoom: Zoom, frame: Size): Zoom {
  const scale = Math.min(MAX_SCALE, Math.max(1, zoom.scale));
  const maxX = ((scale - 1) * frame.width) / 2;
  const maxY = ((scale - 1) * frame.height) / 2;
  return {
    scale,
    x: Math.min(maxX, Math.max(-maxX, zoom.x)),
    y: Math.min(maxY, Math.max(-maxY, zoom.y)),
  };
}

/**
 * Zoom by `factor` keeping the point under `focus` (relative to the frame's
 * top-left) where it is, the way a pinch should feel.
 */
export function zoomAt(zoom: Zoom, factor: number, focus: Point, frame: Size): Zoom {
  const scale = Math.min(MAX_SCALE, Math.max(1, zoom.scale * factor));
  const applied = scale / zoom.scale;
  // Focus point relative to the frame's centre, where the scaling happens.
  const fx = focus.x - frame.width / 2;
  const fy = focus.y - frame.height / 2;
  return clampZoom({ scale, x: fx - (fx - zoom.x) * applied, y: fy - (fy - zoom.y) * applied }, frame);
}

export const zoomTransform = (zoom: Zoom): string => `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
