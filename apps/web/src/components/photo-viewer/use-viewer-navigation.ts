import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { photoQuery } from '@/lib/queries';

import type { PaginationQuery } from '../infinite-scroll';
import { useMoveToTrash } from '../use-move-to-trash';
import { type ImageOrigin } from './photo-viewer-image';

export function useViewerNavigation({
  id,
  ids,
  frameId,
  present,
  transitioning,
  viewer,
  pagination,
  getSource,
  onNavigate,
  onClose,
  onTrashed,
}: {
  id: string;
  ids: string[];
  frameId?: string;
  present: boolean;
  transitioning: boolean;
  viewer: HTMLDivElement | null;
  pagination?: PaginationQuery;
  getSource: (id: string, scroll?: boolean) => ImageOrigin | null;
  onNavigate: (id: string) => void;
  onClose: () => void;
  onTrashed?: (id: string) => void;
}) {
  const displayedId = frameId ?? id;
  const hasNextPage = pagination?.hasNextPage ?? false;
  const isFetchingNextPage = pagination?.isFetchingNextPage ?? false;
  const nextPageError = pagination?.isFetchNextPageError ? pagination.error : null;
  const onLoadNextPage = () => void pagination?.fetchNextPage({ cancelRefetch: false });
  const client = useQueryClient();
  const trashPhotos = useMoveToTrash();
  const requestedRef = useRef(id);
  const navigatedRef = useRef(false);
  const closeRequestedRef = useRef(false);
  const pendingNextRef = useRef(false);
  const trashedRef = useRef<{ id: string; index: number } | null>(null);
  const [trashed, setTrashed] = useState<{ id: string; index: number } | null>(null);
  async function moveToTrash() {
    await trashPhotos([displayedId], () => {
      if (trashedRef.current?.id === displayedId) {
        trashedRef.current = null;
        setTrashed(null);
      }
    });
    onTrashed?.(displayedId);
    // The library refresh runs before the confirmation and viewer finish closing.
    trashedRef.current = { id: displayedId, index: ids.indexOf(displayedId) };
    pendingNextRef.current = false;
    await client.cancelQueries({ queryKey: photoQuery(displayedId).queryKey });
  }
  const requestedIndex = ids.indexOf(id);
  const previous = requestedIndex > 0 ? ids[requestedIndex - 1] : undefined;
  const next = requestedIndex >= 0 ? ids[requestedIndex + 1] : undefined;
  const canLoadNext = requestedIndex >= 0 && !next && hasNextPage;
  const retryNextPage = canLoadNext && !!nextPageError;
  const close = useCallback(() => {
    if (!present || closeRequestedRef.current) return;
    closeRequestedRef.current = true;
    onClose();
  }, [present, onClose]);
  const goTo = useCallback(
    (target: string) => {
      navigatedRef.current = true;
      pendingNextRef.current = false;

      requestedRef.current = target;
      onNavigate(target);
    },
    [onNavigate],
  );
  useEffect(() => {
    if (!present || closeRequestedRef.current || trashed?.id !== id || requestedRef.current !== id)
      return;
    // Refetching fills the deleted slot with the next photo, including across pages.
    const index = ids.indexOf(id);
    const target =
      index >= 0
        ? (ids[index + 1] ?? ids[index - 1])
        : (ids[trashed.index] ?? ids[trashed.index - 1]);
    if (target) {
      viewer?.focus({ preventScroll: true });
      goTo(target);
    } else close();
  }, [trashed, present, id, ids, viewer, goTo, close]);
  const navigate = (direction: number) => {
    if (!present) return;
    const position = ids.indexOf(requestedRef.current);
    const target = position >= 0 ? ids[position + direction] : undefined;
    if (target) {
      goTo(target);
    } else if (direction > 0 && position >= 0 && hasNextPage) {
      pendingNextRef.current = true;
      if (!isFetchingNextPage) onLoadNextPage();
    }
  };

  useEffect(() => {
    requestedRef.current = id;
    pendingNextRef.current = false;
  }, [id]);

  useEffect(() => {
    if (!pendingNextRef.current) return;
    if (!present || closeRequestedRef.current) {
      pendingNextRef.current = false;
      return;
    }
    const position = ids.indexOf(requestedRef.current);
    const target = position >= 0 ? ids[position + 1] : undefined;
    if (target) {
      goTo(target);
    } else if (!hasNextPage && !isFetchingNextPage) {
      pendingNextRef.current = false;
    }
  }, [ids, hasNextPage, isFetchingNextPage, goTo, present]);

  useEffect(() => {
    if (present) closeRequestedRef.current = false;
  }, [present]);
  const fetchNextPage = pagination?.fetchNextPage;
  const nearEnd = requestedIndex >= 0 && ids.length - requestedIndex <= 4;
  useEffect(() => {
    if (!present || transitioning || frameId !== id || !navigatedRef.current) return;
    const timer = window.setTimeout(() => {
      getSource(id, true);
      if (nearEnd && hasNextPage && !pagination?.isFetching && !pagination?.error) {
        void fetchNextPage?.({ cancelRefetch: false });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [
    present,
    transitioning,
    frameId,
    id,
    ids.length,
    getSource,
    nearEnd,
    hasNextPage,
    pagination?.isFetching,
    pagination?.error,
    fetchNextPage,
  ]);
  function goToBoundary(target: string) {
    if (target !== requestedRef.current) goTo(target);
  }
  return {
    previous,
    next,
    canLoadNext,
    isFetchingNextPage,
    retryNextPage,
    nextPageError,
    onLoadNextPage,
    requestedIndex,
    navigate,
    goTo,
    goToBoundary,
    close,
    moveToTrash,
    trashed,
    trashedRef,
    onTrashComplete: () => setTrashed(trashedRef.current),
  };
}
