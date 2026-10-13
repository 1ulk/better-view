/**
 * Pinch to zoom into the playing video (to read a number plate, say), drag to
 * look around, double-tap to zoom back out. Pointer events on the frame around
 * the video; the maths is in pinchZoom.ts.
 */
import { useCallback, useRef, useState, type PointerEvent } from 'react';
import { NO_ZOOM, panBy, zoomAt, type Point, type Zoom } from './pinchZoom';

const DOUBLE_TAP_MS = 300;
/** A touch that moves less than this is a tap. */
const TAP_SLOP_PX = 10;

export function usePinchZoom() {
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef({ moved: false, lastTapAt: 0 });

  const local = (event: PointerEvent): Point => {
    const box = frame.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const frameSize = () => {
    const box = frame.current!.getBoundingClientRect();
    return { width: box.width, height: box.height };
  };

  const onPointerDown = useCallback((event: PointerEvent) => {
    pointers.current.set(event.pointerId, local(event));
    if (pointers.current.size === 1) gesture.current.moved = false;
  }, []);

  const onPointerMove = useCallback((event: PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const after = local(event);
    if (Math.hypot(after.x - before.x, after.y - before.y) > TAP_SLOP_PX) gesture.current.moved = true;

    const others = [...pointers.current.entries()].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    pointers.current.set(event.pointerId, after);
    if (others.length === 1) {
      // Pinch: scale by how much the fingers spread, about the point between them.
      const other = others[0]!;
      const spreadBefore = Math.hypot(before.x - other.x, before.y - other.y);
      const spreadAfter = Math.hypot(after.x - other.x, after.y - other.y);
      if (spreadBefore > 0) {
        const focus = { x: (after.x + other.x) / 2, y: (after.y + other.y) / 2 };
        setZoom((current) => zoomAt(current, spreadAfter / spreadBefore, focus, frameSize()));
      }
    } else if (others.length === 0) {
      setZoom((current) =>
        current.scale > 1 ? panBy(current, after.x - before.x, after.y - before.y, frameSize()) : current,
      );
    }
  }, []);

  /** A double-tap while zoomed zooms back out. */
  const onPointerUp = useCallback(
    (event: PointerEvent) => {
      const wasOnlyFinger = pointers.current.size === 1;
      pointers.current.delete(event.pointerId);
      if (!wasOnlyFinger || gesture.current.moved || zoom.scale === 1) return;
      const now = Date.now();
      if (now - gesture.current.lastTapAt < DOUBLE_TAP_MS) {
        gesture.current.lastTapAt = 0;
        setZoom(NO_ZOOM);
      } else {
        gesture.current.lastTapAt = now;
      }
    },
    [zoom.scale],
  );

  const onPointerCancel = useCallback((event: PointerEvent) => {
    pointers.current.delete(event.pointerId);
  }, []);

  return { frame, zoom, zoomed: zoom.scale > 1, onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}
