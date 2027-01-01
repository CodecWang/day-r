'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { PAGE_SIZE } from '@/lib/api/pagination';
import { photoScrollTarget, PHOTO_SCROLL_INSET } from '@/lib/photo-timeline';

import { usePhotos, type GalleryConditions } from './use-library';

export function usePhotoNavigation(
  albumId: string | undefined,
  scope: string,
  filters: GalleryConditions = {},
) {
  const galleryRef = useRef<HTMLDivElement>(null);
  const previousRef = useRef<HTMLDivElement>(null);
  const [windowStart, setWindowStart] = useState({ scope, offset: 0 });
  const [pendingJump, setPendingJump] = useState<number>();
  const [target, setTarget] = useState<{ offset: number; y: number }>();
  const [total, setTotal] = useState<number>();
  const anchorRef = useRef<{ id: string; top: number; skip: number; scope: string } | null>(null);
  const browsingBackwardRef = useRef(false);
  const correctedScrollRef = useRef<number | null>(null);
  if (windowStart.scope !== scope) {
    setWindowStart({ scope, offset: 0 });
    setPendingJump(undefined);
    setTarget(undefined);
    setTotal(undefined);
  }
  const query = usePhotos(albumId, windowStart.scope === scope ? windowStart.offset : 0, filters);
  const nextTotal = query.data?.pages[0].total;
  if (nextTotal !== undefined && nextTotal !== total) setTotal(nextTotal);
  const firstSkip = query.data?.pages[0].skip ?? 0;
  const { hasPreviousPage, isFetching, fetchPreviousPage } = query;
  const pages = query.data?.pages;
  const offsets = useMemo(() => {
    const result = new Map<string, number>();
    for (const page of pages ?? []) {
      let offset = page.skip;
      for (const group of page.groups)
        for (const photo of group.photos) result.set(photo.photoId, offset++);
    }
    return result;
  }, [pages]);

  // Several dates can share a scroll position. Keep the chosen date until the user scrolls.
  useEffect(() => {
    if (!target) return;
    const clear = () => setTarget(undefined);
    const onScroll = () => {
      if (window.scrollY !== target.y) clear();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', clear);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', clear);
    };
  }, [target]);

  const placePhoto = useCallback((gallery: HTMLElement, offset: number) => {
    const destination = photoScrollTarget(gallery, offset);
    if (!destination) return false;
    window.scrollTo({ top: destination.top, behavior: 'instant' });
    setPendingJump(undefined);
    const { heading } = destination;
    setTarget(heading ? { offset, y: window.scrollY } : undefined);
    if (heading && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      heading
        .querySelector('button')
        ?.animate(
          [
            { backgroundColor: 'color-mix(in srgb, var(--foreground) 12%, transparent)' },
            { backgroundColor: 'transparent' },
          ],
          { duration: 900, easing: 'ease-out' },
        );
    }
    return true;
  }, []);

  const jumpTo = (offset: number) => {
    anchorRef.current = null;
    browsingBackwardRef.current = false;
    if (galleryRef.current && placePhoto(galleryRef.current, offset)) return;
    setTarget(undefined);
    setPendingJump(offset);
    setWindowStart({ scope, offset: Math.floor(offset / PAGE_SIZE) * PAGE_SIZE });
  };

  useLayoutEffect(() => {
    const element = galleryRef.current;
    if (
      !element ||
      !anchorRef.current ||
      anchorRef.current.scope !== scope ||
      anchorRef.current.skip === firstSkip
    )
      return;
    const restore = () => {
      const snapshot = anchorRef.current;
      if (!snapshot || snapshot.scope !== scope || snapshot.skip === firstSkip) return;
      const tile = element.querySelector<HTMLElement>(
        `[data-photo-id="${CSS.escape(snapshot.id)}"]`,
      );
      if (!tile) return;
      // PhotoAlbum can reflow after commit. Compensate each reflow, not user scrolling.
      const delta = tile.getBoundingClientRect().top + window.scrollY - snapshot.top;
      if (Math.abs(delta) < 0.5) return;
      const before = window.scrollY;
      window.scrollBy({ top: delta, behavior: 'instant' });
      snapshot.top += window.scrollY - before;
      correctedScrollRef.current = window.scrollY;
    };
    const resize = new ResizeObserver(restore);
    const mutations = new MutationObserver(restore);
    resize.observe(element);
    mutations.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style'],
    });
    restore();
    return () => {
      resize.disconnect();
      mutations.disconnect();
    };
  }, [firstSkip, scope]);

  useEffect(() => {
    const element = galleryRef.current;
    if (pendingJump === undefined || !element || !query.data) return;
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        placePhoto(element, pendingJump);
      });
    };
    const resize = new ResizeObserver(place);
    const mutations = new MutationObserver(place);
    resize.observe(element);
    mutations.observe(element, { childList: true, subtree: true });
    place();
    return () => {
      resize.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pendingJump, query.data, placePhoto]);

  const fetchPrevious = useCallback(() => {
    if (!hasPreviousPage || isFetching || pendingJump !== undefined) return;
    browsingBackwardRef.current = false;
    const tile = Array.from(
      galleryRef.current?.querySelectorAll<HTMLElement>('[data-photo-offset]') ?? [],
    ).find((element) => element.getBoundingClientRect().bottom > PHOTO_SCROLL_INSET);
    if (tile?.dataset.photoId) {
      anchorRef.current = {
        id: tile.dataset.photoId,
        top: tile.getBoundingClientRect().top + window.scrollY,
        skip: firstSkip,
        scope,
      };
    }
    void fetchPreviousPage({ cancelRefetch: false });
  }, [hasPreviousPage, isFetching, fetchPreviousPage, pendingJump, firstSkip, scope]);

  useEffect(() => {
    const element = previousRef.current;
    if (
      !element ||
      !query.hasPreviousPage ||
      query.isFetching ||
      query.error ||
      pendingJump !== undefined
    )
      return;
    let lastY = window.scrollY;
    const loadNearTop = () => {
      const rect = element.getBoundingClientRect();
      if (browsingBackwardRef.current && rect.bottom >= -300 && rect.top <= window.innerHeight) {
        fetchPrevious();
      }
    };
    const onScroll = () => {
      if (
        correctedScrollRef.current !== null &&
        Math.abs(correctedScrollRef.current - window.scrollY) <= 2
      ) {
        correctedScrollRef.current = null;
        lastY = window.scrollY;
        return;
      }
      if (window.scrollY < lastY - 2) browsingBackwardRef.current = true;
      lastY = window.scrollY;
      loadNearTop();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) {
        browsingBackwardRef.current = true;
        loadNearTop();
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (browsingBackwardRef.current && entries.some((entry) => entry.isIntersecting))
          fetchPrevious();
      },
      { rootMargin: '300px 0px 0px' },
    );
    observer.observe(element);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
    };
  }, [
    query.data,
    query.hasPreviousPage,
    query.isFetching,
    query.error,
    pendingJump,
    fetchPrevious,
  ]);

  return {
    gallery: galleryRef,
    previous: previousRef,
    query,
    offsets,
    pendingJump,
    jumpTo,
    targetOffset: target?.offset,
    total,
    retryPrevious: () => fetchPrevious(),
  };
}
