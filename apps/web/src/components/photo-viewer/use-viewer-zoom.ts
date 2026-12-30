import { useIsPresent } from 'motion/react';
import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';

import { useShortcut } from '@/hooks/use-shortcut';

import type { ImageBounds } from './photo-viewer-image';

export type ZoomMode = 'fit' | 'actual' | 'pinch';

function clampOffset(value: number, size: number, viewport: number) {
  const limit = Math.max(0, (size - viewport) / 2);
  return Math.min(limit, Math.max(-limit, value));
}

export function useViewerZoom(
  panRef: RefObject<HTMLDivElement | null>,
  touchesRef: RefObject<Map<number, { x: number; y: number }>>,
  bounds: ImageBounds,
  image: { width: number; height: number },
  mode: ZoomMode,
  enabled: boolean,
  onZoom: (zoomed: boolean) => void,
) {
  const present = useIsPresent();
  const poseRef = useRef({ scale: 1, x: 0, y: 0 });
  const { width, height } = bounds;
  const ratio = image.width / image.height;
  const fitWidth = Math.min(width, height * ratio);
  function paint() {
    const pose = poseRef.current;
    pose.x = clampOffset(pose.x, fitWidth * pose.scale, width);
    pose.y = clampOffset(pose.y, (fitWidth / ratio) * pose.scale, height);
    panRef.current?.style.setProperty(
      '--pinch-transform',
      `translate3d(${pose.x}px, ${pose.y}px, 0) scale(${pose.scale})`,
    );
  }
  const paintFrame = useEffectEvent(paint);

  useLayoutEffect(() => {
    if (enabled && mode === 'pinch') paintFrame();
    else {
      poseRef.current = { scale: 1, x: 0, y: 0 };
      panRef.current?.style.removeProperty('--pinch-transform');
    }
  }, [enabled, mode, width, height, ratio, panRef]);

  function zoom(
    factor: number,
    clientX = bounds.x + width / 2,
    clientY = bounds.y + height / 2,
    dx = 0,
    dy = 0,
  ) {
    const pan = panRef.current;
    if (!pan || !fitWidth) return;
    const pose = poseRef.current;
    const wasZoomed = pose.scale > 1 || mode === 'actual';
    if (mode === 'actual' && pose.scale === 1) {
      pose.scale = image.width / fitWidth;
      pose.x = (pan.scrollWidth - width) / 2 - pan.scrollLeft;
      pose.y = (pan.scrollHeight - height) / 2 - pan.scrollTop;
    }
    const scale = Math.min(5, Math.max(1, pose.scale * factor));
    // Keep the image point under the pointer fixed until a pan boundary is reached.
    const change = scale / pose.scale;
    const x = clientX - bounds.x - width / 2;
    const y = clientY - bounds.y - height / 2;
    pose.x = x + (pose.x - x) * change + dx;
    pose.y = y + (pose.y - y) * change + dy;
    pose.scale = scale;
    if (scale === 1) {
      pose.x = pose.y = 0;
      if (wasZoomed) onZoom(false);
    } else if (!wasZoomed || mode === 'actual') onZoom(true);
  }
  const zoomAt = useEffectEvent(zoom);
  const shortcut = useShortcut(
    'viewer',
    'Plus -',
    (key) => {
      const step = 1.25;
      if (mode === 'actual' && key === 'Plus' && image.width >= fitWidth * 5) return true;
      zoom(key === 'Plus' ? step : 1 / step);
      paint();
      return true;
    },
    () => enabled && present && fitWidth > 0 && !touchesRef.current.size,
  );

  useLayoutEffect(() => {
    const pan = panRef.current;
    const canvas = pan?.closest<HTMLElement>('[data-slot="viewer-canvas"]');
    if (!enabled || !present || !pan || !canvas) return;
    let frame = 0;
    let gestureScale = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (poseRef.current.scale > 1) paintFrame();
      });
    };
    const inPreview = (event: Event) =>
      event.target instanceof Element &&
      !!event.target.closest('[data-slot="viewer-stage"], [data-slot="viewer-navigation"]');
    const wheel = (event: WheelEvent) => {
      if (!inPreview(event)) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pan.clientHeight : 1;
      if (event.ctrlKey) {
        event.preventDefault();
        if (gestureScale) return;
        zoomAt(Math.exp(-event.deltaY * unit * 0.01), event.clientX, event.clientY);
      } else {
        const pose = poseRef.current;
        if (pose.scale === 1) return;
        event.preventDefault();
        pose.x -= event.deltaX * unit;
        pose.y -= event.deltaY * unit;
      }
      schedule();
    };
    // Safari reports a cumulative scale rather than Ctrl+wheel deltas.
    const gesture = (event: Event) => {
      if (touchesRef.current.size) {
        event.preventDefault();
        gestureScale = 0;
        return;
      }
      if (event.type === 'gesturestart') {
        if (!inPreview(event)) return;
        gestureScale = 1;
      }
      if (!gestureScale) return;
      event.preventDefault();
      if (event.type === 'gestureend') {
        gestureScale = 0;
      } else if (
        event.type === 'gesturechange' &&
        'scale' in event &&
        typeof event.scale === 'number' &&
        event.scale > 0
      ) {
        const x =
          'clientX' in event && typeof event.clientX === 'number' ? event.clientX : undefined;
        const y =
          'clientY' in event && typeof event.clientY === 'number' ? event.clientY : undefined;
        zoomAt(event.scale / gestureScale, x, y);
        gestureScale = event.scale;
        schedule();
      }
    };
    const drag = (event: PointerEvent) => {
      if (
        event.pointerType === 'touch' ||
        poseRef.current.scale === 1 ||
        !pan.hasPointerCapture(event.pointerId)
      )
        return;
      poseRef.current.x += event.movementX;
      poseRef.current.y += event.movementY;
      schedule();
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    for (const type of gestures) canvas.addEventListener(type, gesture, { passive: false });
    pan.addEventListener('pointermove', drag);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('wheel', wheel);
      for (const type of gestures) canvas.removeEventListener(type, gesture);
      pan.removeEventListener('pointermove', drag);
    };
  }, [enabled, present, panRef, touchesRef]);

  function touchZoom(factor: number, x: number, y: number, dx = 0, dy = 0) {
    if (mode === 'actual' && factor === 1) {
      panRef.current?.scrollBy(-dx, -dy);
      return;
    }
    zoom(factor, x, y, dx, dy);
    paint();
  }
  return { zoom: touchZoom, shortcut };
}
