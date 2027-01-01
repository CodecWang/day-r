import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { useAppStore } from '@/lib/store';

export function useViewerControls(
  viewer: HTMLDivElement | null,
  present: boolean,
  showSelection: boolean,
  trash: boolean,
  displayedId: string,
) {
  const detailsDesktop = useExpandedLayout();
  const [showDetails, setShowDetails] = useState(
    () => !trash && detailsDesktop && useAppStore.getState().showPhotoDetails,
  );
  const changeDetails = (open: boolean) => {
    setShowDetails(open);
    if (detailsDesktop) useAppStore.getState().setPreferences({ showPhotoDetails: open });
  };
  const detailsId = useId();
  const [fullscreenError, setFullscreenError] = useState<Error | null>(null);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [idle, setIdle] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleHeaderHide = useCallback(() => {
    clearTimeout(idleTimerRef.current);
    if (!showSelection) idleTimerRef.current = setTimeout(() => setIdle(true), 3000);
  }, [showSelection]);
  const wakeHeader = useCallback(() => {
    setControlsHidden(false);
    setIdle(false);
    scheduleHeaderHide();
  }, [scheduleHeaderHide]);
  const { ref: detailsTriggerRef, ...detailsShortcut } = useButtonShortcut(
    'viewer',
    'i',
    wakeHeader,
  );
  const [tagTrigger, setTagTrigger] = useState<HTMLButtonElement | null>(null);
  const pendingTagsRef = useRef<string | null>(null);
  useEffect(() => {
    if (!present || !viewer) return;
    scheduleHeaderHide();
    const events = ['pointermove', 'pointerdown'] as const;
    const wakePointer = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') wakeHeader();
    };
    for (const event of events) viewer.addEventListener(event, wakePointer);
    return () => {
      clearTimeout(idleTimerRef.current);
      for (const event of events) viewer.removeEventListener(event, wakePointer);
    };
  }, [present, viewer, scheduleHeaderHide, wakeHeader]);
  // Fullscreen the portal root so nested dialogs stay visible and unmount releases fullscreen.
  const fullscreenRoot = viewer?.closest<HTMLElement>('[data-viewer-root]');
  const toggleFullscreen = () => {
    if (!fullscreenRoot) return false;
    setFullscreenError(null);
    const change =
      document.fullscreenElement === fullscreenRoot
        ? document.exitFullscreen()
        : fullscreenRoot.requestFullscreen();
    change.catch((error: Error) => setFullscreenError(error));
    return true;
  };
  const fullscreenShortcut = useShortcut(
    'viewer',
    'f',
    toggleFullscreen,
    () =>
      present &&
      !!fullscreenRoot &&
      document.fullscreenEnabled &&
      (!document.fullscreenElement || document.fullscreenElement === fullscreenRoot),
  );
  function openTags() {
    wakeHeader();
    if (showDetails && tagTrigger) tagTrigger.click();
    else {
      pendingTagsRef.current = displayedId;
      setShowDetails(true);
    }
    return true;
  }
  useEffect(() => {
    if (!showDetails || pendingTagsRef.current !== displayedId) pendingTagsRef.current = null;
    if (!pendingTagsRef.current || !tagTrigger) return;
    pendingTagsRef.current = null;
    tagTrigger.click();
  }, [showDetails, displayedId, tagTrigger]);
  return {
    idle,
    controlsHidden,
    wakeHeader,
    toggleControls: () => setControlsHidden((hidden) => !hidden),
    fullscreenError,
    toggleFullscreen,
    fullscreenRoot,
    fullscreenShortcut,
    detailsDesktop,
    showDetails,
    changeDetails,
    detailsId,
    detailsTriggerRef,
    detailsShortcut,
    tagTrigger,
    setTagTrigger,
    openTags,
  };
}
