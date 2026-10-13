import { describe, expect, it } from 'vitest';
import { clampZoom, MAX_SCALE, NO_ZOOM, panBy, zoomAt } from './pinchZoom';

const frame = { width: 400, height: 200 };

describe('pinch zoom', () => {
  it('zooms about the centre without moving it', () => {
    expect(zoomAt(NO_ZOOM, 2, { x: 200, y: 100 }, frame)).toEqual({ scale: 2, x: 0, y: 0 });
  });

  it('keeps the pinched point under the fingers', () => {
    // Pinching at the right-hand edge's middle: that edge stays put, so the video shifts left.
    expect(zoomAt(NO_ZOOM, 2, { x: 400, y: 100 }, frame)).toEqual({ scale: 2, x: -200, y: 0 });
  });

  it('never zooms out past the whole picture or in past the limit', () => {
    expect(zoomAt(NO_ZOOM, 0.5, { x: 0, y: 0 }, frame).scale).toBe(1);
    expect(zoomAt({ scale: 4, x: 0, y: 0 }, 3, { x: 200, y: 100 }, frame).scale).toBe(MAX_SCALE);
  });

  it("won't pan past the video's edges", () => {
    expect(clampZoom({ scale: 2, x: 999, y: -999 }, frame)).toEqual({ scale: 2, x: 200, y: -100 });
    expect(clampZoom({ scale: 1, x: 50, y: 50 }, frame)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('pans a zoomed video with a drag, up to its edges', () => {
    const zoomed = { scale: 2, x: 0, y: 0 };
    expect(panBy(zoomed, 50, -30, frame)).toEqual({ scale: 2, x: 50, y: -30 });
    expect(panBy(zoomed, 500, 0, frame).x).toBe(200);
    expect(panBy(NO_ZOOM, 50, 50, frame)).toEqual(NO_ZOOM);
  });
});
