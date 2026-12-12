'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { PAGE_SIZE } from '@/lib/api';
import { photoScrollTop, PHOTO_SCROLL_INSET } from '@/lib/photo-timeline';
import type { PhotoFilters } from '@day-r/dto';

import { usePhotos } from './use-library';

export function usePhotoNavigation(
  albumId: string | undefined,
  scope: string,
  filters: PhotoFilters = {},
) {
  const gallery = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLDivElement>(null);
  const [windowStart, setWindowStart] = useState({ scope, offset: 0 });
  const [pendingJump, setPendingJump] = useState<number>();
  const [total, setTotal] = useState<number>();
  const anchor = useRef<{ id: string; top: number; skip: number; scope: string } | null>(null);
  const browsingBackward = useRef(false);
  const correctedScroll = useRef<number | null>(null);
  if (windowStart.scope !== scope) {
    setWindowStart({ scope, offset: 0 });
    setPendingJump(undefined);
    setTotal(undefined);
  }
  const query = usePhotos(albumId, windowStart.scope === scope ? windowStart.offset : 0, filters);
  const nextTotal = query.data?.pages[0].total;
  if (nextTotal !== undefined && nextTotal !== total) setTotal(nextTotal);
  const firstSkip = query.data?.pages[0].skip ?? 0;
  const { hasPreviousPage, isFetching, fetchPreviousPage } = query;
  const offsets = new Map(
    query.data?.pages.flatMap((page) =>
      page.groups
        .flatMap((group) => group.photos)
        .map((photo, index) => [photo.photoId, page.skip + index] as const),
    ),
  );

  const jumpTo = (offset: number) => {
    anchor.current = null;
    browsingBackward.current = false;
    const top = gallery.current && photoScrollTop(gallery.current, offset);
    if (top !== null && top !== undefined) {
      setPendingJump(undefined);
      window.scrollTo({ top, behavior: 'instant' });
      return;
    }
    setPendingJump(offset);
    setWindowStart({ scope, offset: Math.floor(offset / PAGE_SIZE) * PAGE_SIZE });
  };

  useLayoutEffect(() => {
    const element = gallery.current;
    if (
      !element ||
      !anchor.current ||
      anchor.current.scope !== scope ||
      anchor.current.skip === firstSkip
    )
      return;
    const restore = () => {
      const snapshot = anchor.current;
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
      correctedScroll.current = window.scrollY;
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
    const element = gallery.current;
    if (pendingJump === undefined || !element || !query.data) return;
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = photoScrollTop(element, pendingJump);
        if (top === undefined) return;
        window.scrollTo({ top, behavior: 'instant' });
        setPendingJump(undefined);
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
  }, [pendingJump, query.data]);

  const fetchPrevious = useCallback(() => {
    if (!hasPreviousPage || isFetching || pendingJump !== undefined) return;
    browsingBackward.current = false;
    const tile = Array.from(
      gallery.current?.querySelectorAll<HTMLElement>('[data-photo-offset]') ?? [],
    ).find((element) => element.getBoundingClientRect().bottom > PHOTO_SCROLL_INSET);
    if (tile?.dataset.photoId) {
      anchor.current = {
        id: tile.dataset.photoId,
        top: tile.getBoundingClientRect().top + window.scrollY,
        skip: firstSkip,
        scope,
      };
    }
    void fetchPreviousPage({ cancelRefetch: false });
  }, [hasPreviousPage, isFetching, fetchPreviousPage, pendingJump, firstSkip, scope]);

  useEffect(() => {
    const element = previous.current;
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
      if (browsingBackward.current && rect.bottom >= -300 && rect.top <= window.innerHeight) {
        fetchPrevious();
      }
    };
    const onScroll = () => {
      if (
        correctedScroll.current !== null &&
        Math.abs(correctedScroll.current - window.scrollY) <= 2
      ) {
        correctedScroll.current = null;
        lastY = window.scrollY;
        return;
      }
      if (window.scrollY < lastY - 2) browsingBackward.current = true;
      lastY = window.scrollY;
      loadNearTop();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) {
        browsingBackward.current = true;
        loadNearTop();
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (browsingBackward.current && entries.some((entry) => entry.isIntersecting))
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
    gallery,
    previous,
    query,
    offsets,
    pendingJump,
    jumpTo,
    total,
    retryPrevious: () => fetchPrevious(),
  };
}
