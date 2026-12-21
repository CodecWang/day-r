'use client';

import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { ErrorNotice } from './feedback';
import { InlineLoading } from './loading';

export type PaginationQuery = Pick<
  UseInfiniteQueryResult<InfiniteData<unknown>>,
  | 'data'
  | 'hasNextPage'
  | 'hasPreviousPage'
  | 'isFetching'
  | 'isFetchingNextPage'
  | 'isFetchNextPageError'
  | 'error'
  | 'fetchNextPage'
>;

export function InfiniteScroll({
  query,
  paused = false,
}: {
  query: PaginationQuery;
  paused?: boolean;
}) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const {
    data,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    error,
    fetchNextPage,
  } = query;

  // Fast responses can batch away fetching transitions, so new data must re-arm the observer.
  useEffect(() => {
    const element = sentinelRef.current;
    if (paused || !element || !hasNextPage || isFetching || error) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage({ cancelRefetch: false });
        }
      },
      { rootMargin: '0px 0px 300px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [data, hasNextPage, isFetching, error, fetchNextPage, paused]);

  if (!hasNextPage && !isFetchNextPageError) return null;

  return (
    <div
      ref={sentinelRef}
      data-slot="infinite-scroll"
      aria-live="polite"
      className="flex min-h-px flex-col items-center px-4"
    >
      {isFetchingNextPage && <InlineLoading />}
      <ErrorNotice
        busy={isFetching}
        error={isFetchNextPageError ? error : null}
        retry={() => void fetchNextPage({ cancelRefetch: false })}
      />
    </div>
  );
}
