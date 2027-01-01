import { usePathname, useSearchParams } from 'next/navigation';
import { useContext, useEffect, useMemo, useState } from 'react';

import { useSelectedTags } from '@/hooks/use-library';
import { usePhotoFilters, type FilterDraft } from '@/hooks/use-photo-filters';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import {
  SearchFilterContext,
  searchHref,
  updateGalleryHistory,
  withSearchFilters,
  type SearchQuery,
} from '@/lib/photo-search';

const EMPTY_TAG_IDS: string[] = [];
export type GallerySearch = { draft: FilterDraft; query: SearchQuery };
export type GalleryCollection =
  | { scopeTagId: string }
  | { scopePersonId: string }
  | { favorite: 'true' };

export function useGalleryFilters(search?: GallerySearch, collection?: GalleryCollection) {
  const pathname = usePathname();
  const params = useSearchParams();
  const searchParams = params.toString();
  const sharedFilter = useContext(SearchFilterContext);
  const filter = usePhotoFilters(
    search && {
      draft: search.draft,
      key: JSON.stringify(search.draft),
    },
  );
  const selectedTagIds = (search && filter.filters.tagIds) ?? EMPTY_TAG_IDS;
  const selectedTags = useSelectedTags(selectedTagIds);
  const selectedTagNamesById = useMemo(
    () => new Map((selectedTags.data?.tags ?? []).map((tag) => [tag.tagId, tag.name])),
    [selectedTags.data?.tags],
  );
  const selectedTagNames = useMemo(
    () =>
      selectedTagIds
        .map((tagId) => selectedTagNamesById.get(tagId))
        .filter((name): name is string => name !== undefined),
    [selectedTagIds, selectedTagNamesById],
  );
  const selectedTagsReady =
    selectedTagIds.length === 0 ||
    (selectedTags.isSuccess && selectedTagNames.length === selectedTagIds.length);
  useEffect(() => {
    if (!search || !selectedTagsReady || filter.errors.length) return;
    const next = withSearchFilters(
      new URLSearchParams(searchParams),
      filter.draft,
      selectedTagNames,
    );
    const href = searchHref(next);
    if (href !== `${pathname}${searchParams ? `?${searchParams}` : ''}`) {
      updateGalleryHistory('photoSearchDepth', href, true);
    }
  }, [
    pathname,
    search,
    searchParams,
    selectedTagNames,
    selectedTagsReady,
    filter.draft,
    filter.errors.length,
  ]);
  const [localFilterOpen, setLocalFilterOpen] = useState(false);
  const filterOpen = sharedFilter?.open ?? localFilterOpen;
  const setFilterOpen = (open: boolean) => {
    if (!sharedFilter) setLocalFilterOpen(open);
    else if (open) sharedFilter.show(false);
    else sharedFilter.close();
  };
  const filterDesktop = useExpandedLayout();
  const conditions = { ...filter.filters, ...search?.query, ...collection };
  const semantic = !!conditions.mode;
  if (
    semantic &&
    !conditions.q &&
    !conditions.place &&
    !conditions.timelineFrom &&
    !conditions.timelineTo &&
    !conditions.personIds?.length &&
    !conditions.favorite &&
    !conditions.rating?.length
  ) {
    conditions.mode = undefined;
  }
  return {
    filter,
    sharedFilter,
    filterOpen,
    setFilterOpen,
    filterDesktop,
    conditions,
    semantic,
    selectedTags,
  };
}
