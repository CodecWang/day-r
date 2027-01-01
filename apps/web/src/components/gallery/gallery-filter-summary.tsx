import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import type { usePhotos } from '@/hooks/use-library';
import { normalizeSearchMode, searchHref, updateGalleryHistory } from '@/lib/photo-search';
import { useAppStore } from '@/lib/store';

import { InlineLoading } from '../loading';
import { SelectedPeople } from '../people/person-picker';
import { Button } from '../ui/button';
import type { useGalleryFilters } from './use-gallery-filters';

export function GalleryFilterSummary({
  filters: { conditions, filter, filterOpen, semantic },
  search,
  selecting,
  query,
  total,
}: {
  filters: ReturnType<typeof useGalleryFilters>;
  search: boolean;
  selecting: boolean;
  query: ReturnType<typeof usePhotos>;
  total: number | undefined;
}) {
  const { isPending: pending, isError: failed } = query;
  const broaderTotal = query.data?.pages[0]?.broaderTotal ?? 0;
  const visualUnavailable = query.data?.pages.some((page) => page.visualUnavailable);
  const t = useTranslations();
  const params = useSearchParams();
  const clearSelection = useAppStore((state) => state.clearSelection);
  const chips = [
    ...(conditions.place
      ? [
          {
            label: t('photoSearch.place', { name: conditions.place }),
            remove: () => {
              const next = new URLSearchParams(params);
              next.delete('place');
              clearSelection();
              updateGalleryHistory('photoSearchDepth', searchHref(normalizeSearchMode(next)), true);
            },
          },
        ]
      : []),
    ...(semantic && (filter.draft.timelineFrom || filter.draft.timelineTo)
      ? [
          {
            label: `${filter.draft.timelineFrom ?? '…'} – ${filter.draft.timelineTo ?? '…'}`,
            remove: () =>
              filter.change({ ...filter.draft, timelineFrom: undefined, timelineTo: undefined }),
          },
        ]
      : []),
    ...(filter.draft.favorite
      ? [
          {
            label: t(
              filter.draft.favorite === 'true'
                ? 'photoAttributes.favorited'
                : 'photoAttributes.notFavorited',
            ),
            remove: () => filter.change({ ...filter.draft, favorite: undefined }),
          },
        ]
      : []),
    ...(semantic && filter.draft.rating?.length
      ? [
          {
            label: `${filter.draft.ratingComparison === 'gte' ? '≥' : filter.draft.ratingComparison === 'lte' ? '≤' : '='} ${t('photoAttributes.stars', { count: Number(filter.draft.rating[0]) })}`,
            remove: () =>
              filter.change({ ...filter.draft, rating: [], ratingComparison: undefined }),
          },
        ]
      : []),
  ];
  return (
    <>
      {search && chips.length > 0 && (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          {chips.map(({ label, remove }) => (
            <Button
              key={label}
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('photoSearch.removeCondition', { label })}
              className="max-w-full rounded-full"
              onClick={remove}
            >
              <span className="truncate">{label}</span>
              <X data-icon="inline-end" />
            </Button>
          ))}
        </div>
      )}
      {search && !!filter.draft.personIds?.length && !filterOpen && (
        <div className="px-4 pb-2">
          <SelectedPeople
            ids={filter.draft.personIds}
            onChange={(personIds) => filter.change({ ...filter.draft, personIds })}
          />
        </div>
      )}
      {!failed && (search || filter.count > 0) && (!filterOpen || search) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2">
          <output
            aria-live="polite"
            className="text-sm wrap-anywhere text-muted-foreground tabular-nums"
          >
            {filter.errors.length ? (
              t('photoFilters.invalidHint')
            ) : pending ? (
              <InlineLoading compact />
            ) : (
              t('photoFilters.matches', { count: total ?? 0 })
            )}
            {visualUnavailable && ` · ${t('photoSearch.keywordFallback')}`}
            {!visualUnavailable &&
              semantic &&
              conditions.q &&
              ` · ${t(conditions.broader ? 'photoSearch.possible' : conditions.mode === 'hybrid' ? 'photoSearch.hybridHint' : 'photoSearch.relevance')}`}
            {search &&
              filter.count > 0 &&
              ` · ${t('photoFilters.active', { count: filter.count })}`}
          </output>
          {semantic &&
            !visualUnavailable &&
            conditions.q &&
            !selecting &&
            !pending &&
            !filter.errors.length &&
            (conditions.broader || broaderTotal > (total ?? 0)) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  if (conditions.broader) next.delete('broader');
                  else next.set('broader', 'true');
                  updateGalleryHistory('photoSearchDepth', searchHref(next));
                }}
              >
                {conditions.broader
                  ? t('photoSearch.strongOnly')
                  : t('photoSearch.expand', { count: broaderTotal - (total ?? 0) })}
              </Button>
            )}
        </div>
      )}
    </>
  );
}
