import { animate, useMotionValue, type MotionValue } from 'motion/react';
import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

type Point = { x: number; y: number };
type TouchEvent = PointerEvent<HTMLDivElement>;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function useViewerTouch({
  enabled,
  reduced,
  zoomed,
  zoom,
  touchesRef,
  backdrop,
  canPrevious,
  canNext,
  onSwipe,
  onTap,
  onClose,
}: {
  enabled: boolean;
  reduced: boolean;
  zoomed: boolean;
  zoom: (factor: number, x: number, y: number, dx?: number, dy?: number) => void;
  touchesRef: RefObject<Map<number, Point>>;
  backdrop: MotionValue<number>;
  canPrevious: boolean;
  canNext: boolean;
  onSwipe: (direction: number, offset: number) => boolean;
  onTap: () => void;
  onClose: () => void;
}) {
  const startRef = useRef<(Point & { axis?: 'x' | 'y' }) | null>(null);
  const tapRef = useRef<(Point & { timer: number }) | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const [peek, setPeek] = useState(0);

  function cancelTap() {
    window.clearTimeout(tapRef.current?.timer);
    tapRef.current = null;
  }

  function resetDrag() {
    startRef.current = null;
    const transition = { duration: reduced ? 0 : 0.2, ease: 'easeOut' } as const;
    if (x.get()) animate(x, 0, { ...transition, onComplete: () => setPeek(0) });
    else setPeek(0);
    if (y.get()) {
      animate(y, 0, transition);
      animate(backdrop, 1, transition);
    }
  }

  useLayoutEffect(() => {
    const touches = touchesRef.current;
    return () => {
      cancelTap();
      touches.clear();
      if (startRef.current && y.get()) {
        y.jump(0);
        backdrop.jump(1);
      }
      startRef.current = null;
    };
  }, [enabled, backdrop, y, touchesRef]);

  function down(event: TouchEvent) {
    if (!enabled || (event.target instanceof Element && event.target.closest('button'))) return;
    const point = { x: event.clientX, y: event.clientY };
    const touches = touchesRef.current;
    touches.set(event.pointerId, point);
    if (touches.size === 1 && event.isPrimary) startRef.current = point;
    else {
      cancelTap();
      resetDrag();
    }
  }

  function move(event: TouchEvent) {
    const touches = touchesRef.current;
    const previous = touches.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    touches.set(event.pointerId, point);
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    if (touches.size > 1) {
      if (touches.size !== 2) return;
      const [a, b] = touches.values();
      const other = a === point ? b : a;
      const before = distance(previous, other);
      if (before > 0) {
        // Scale around the previous midpoint, then follow its translation.
        zoom(
          distance(point, other) / before,
          (previous.x + other.x) / 2,
          (previous.y + other.y) / 2,
          dx / 2,
          dy / 2,
        );
      }
      return;
    }
    const start = startRef.current;
    if (start && !start.axis && distance(start, point) > 8) {
      start.axis = Math.abs(point.x - start.x) > Math.abs(point.y - start.y) ? 'x' : 'y';
      cancelTap();
    }
    if (zoomed) {
      zoom(1, previous.x, previous.y, dx, dy);
    } else if (start?.axis && !reduced) {
      if (start.axis === 'x') {
        const drag = point.x - start.x;
        const direction = -Math.sign(drag);
        if (direction !== peek) setPeek(direction);
        x.jump((direction < 0 ? canPrevious : canNext) ? drag : drag * 0.2);
      } else {
        const drag = Math.max(0, point.y - start.y);
        y.jump(drag);
        backdrop.jump(Math.max(0.15, 1 - drag / event.currentTarget.clientHeight));
      }
    }
  }

  function end(event: TouchEvent) {
    if (!touchesRef.current.delete(event.pointerId)) return;
    const start = startRef.current;
    if (!start || event.type !== 'pointerup') {
      resetDrag();
      return;
    }
    const point = { x: event.clientX, y: event.clientY };
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (
      !zoomed &&
      dy > 2 * Math.abs(dx) &&
      start.axis !== 'x' &&
      dy >= Math.min(120, event.currentTarget.clientHeight * 0.2)
    ) {
      startRef.current = null;
      if (!reduced) animate(y, 0, { duration: 0.36, ease: [0.22, 1, 0.36, 1] });
      onClose();
      return;
    }
    if (!zoomed && horizontal && start.axis !== 'y' && Math.abs(dx) >= 36) {
      if ((dx < 0 ? canNext : canPrevious) && onSwipe(dx < 0 ? 1 : -1, x.get())) {
        startRef.current = null;
        return;
      }
    } else if (!start.axis && distance(start, point) <= 8) {
      const last = tapRef.current;
      cancelTap();
      if (last && distance(last, point) < 32) {
        zoom(zoomed ? 0 : 2, point.x, point.y);
      } else {
        const timer = window.setTimeout(() => {
          tapRef.current = null;
          onTap();
        }, 280);
        tapRef.current = { ...point, timer };
      }
    }
    resetDrag();
  }

  return { x, y, down, move, end, peek };
}
