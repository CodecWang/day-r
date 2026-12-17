import { useLayoutEffect } from 'react';

import { useAppStore } from '@/lib/store';
import { needsAcknowledgement } from '@/lib/task-state';

export function useImmersiveBrowsing(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    // The sticky header and the fixed dock live in separate layout trees.
    const root = document.documentElement;
    let anchor = Math.max(0, window.scrollY);
    let hidden = false;
    const scroll = () => {
      const bottom = root.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, bottom));
      const previous = hidden;
      if (y <= 0 || y >= bottom - 1) {
        hidden = false;
        anchor = y;
      } else {
        // Measure from the last turning point, ignoring small reversals.
        anchor = hidden ? Math.max(anchor, y) : Math.min(anchor, y);
        if (hidden ? anchor - y >= 32 : y - anchor >= 80) {
          hidden = !hidden;
          anchor = y;
        }
      }
      if (hidden !== previous) root.toggleAttribute('data-immersive', hidden);
    };

    function edge(attribute: string) {
      let active = false;
      let timer: number | undefined;
      return {
        update(inside: boolean) {
          if (active === inside) return;
          active = inside;
          window.clearTimeout(timer);
          if (inside) root.setAttribute(attribute, '');
          else timer = window.setTimeout(() => root.removeAttribute(attribute), 800);
        },
        clear() {
          window.clearTimeout(timer);
          root.removeAttribute(attribute);
        },
      };
    }
    const header = edge('data-reveal-header');
    const dock = edge('data-reveal-dock');
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !fine.matches) return;
      const target = event.target instanceof Element ? event.target : null;
      header.update(event.clientY <= 24 || !!target?.closest('[data-slot="gallery-header"]'));
      dock.update(
        event.clientY >= window.innerHeight - 40 || !!target?.closest('[data-slot="shell-dock"]'),
      );
    };
    const leave = () => {
      header.update(false);
      dock.update(false);
    };

    let issueTimer: number | undefined;
    const unsubscribe = useAppStore.subscribe(({ taskNotifications }, previous) => {
      if (!hidden || taskNotifications === previous.taskNotifications) return;
      const known = new Set(
        previous.taskNotifications.filter(needsAcknowledgement).map((task) => task.taskId),
      );
      if (!taskNotifications.some((task) => needsAcknowledgement(task) && !known.has(task.taskId)))
        return;
      window.clearTimeout(issueTimer);
      root.setAttribute('data-reveal-issue', '');
      issueTimer = window.setTimeout(() => root.removeAttribute('data-reveal-issue'), 4000);
    });
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', scroll);
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', scroll);
      window.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
      unsubscribe();
      window.clearTimeout(issueTimer);
      header.clear();
      dock.clear();
      root.removeAttribute('data-reveal-issue');
      root.removeAttribute('data-immersive');
    };
  }, [enabled]);
}
