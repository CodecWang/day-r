'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Files } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { FileChoices } from '@/components/deletion-dialog';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { SectionSkeleton } from '@/components/loading';
import { PhotoImage } from '@/components/photo-image';
import { FileWithLocation } from '@/components/storage/file-location';
import { Button } from '@/components/ui/button';
import { useButtonShortcut } from '@/hooks/use-shortcut';
import { PAGE_SIZE } from '@/lib/api/pagination';
import { listDuplicates } from '@/lib/api/storage';
import { deleteCopies } from '@/lib/api/trash';
import { fileLocations } from '@/lib/content-sources';
import { formatFileSize } from '@/lib/file-size';
import { navigateBackFromCollection } from '@/lib/photo-search';
import { contentSourcesQuery } from '@/lib/queries';
import { invalidateLibraryQueries } from '@/lib/query-invalidation';

export default function DuplicatesPage() {
  const back = useButtonShortcut<HTMLAnchorElement>('page', 'b');
  const t = useTranslations();
  const labels = useTranslations('duplicateFiles');
  const format = useFormatter();
  const [skip, setSkip] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const sources = useQuery(contentSourcesQuery);
  const query = useQuery({
    queryKey: ['photos', 'duplicates', skip],
    queryFn: ({ signal }) => listDuplicates({ skip, take: PAGE_SIZE }, signal),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const items = query.data?.items ?? [];
  const locations = fileLocations(
    items.flatMap(({ files }) => files),
    sources.data?.sources ?? [],
  );
  const chosen = items.flatMap(({ files }) =>
    files.filter((file) => file.reason === null && selected.includes(file.id)),
  );
  const bytes = items.reduce(
    (sum, item) =>
      sum + (item.bytes ?? 0) * item.files.filter((file) => selected.includes(file.id)).length,
    0,
  );
  const wouldRemoveLast = items.some(({ files }) =>
    files.every((file) => selected.includes(file.id)),
  );
  const summary = labels('selected', { count: chosen.length, size: formatFileSize(bytes, format) });
  function changePage(offset: number) {
    setSelected([]);
    setSkip(offset);
  }
  return (
    <section aria-labelledby="duplicates-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <IconButton asChild label={t('overview')} className="hidden sm:inline-flex">
            <Link
              href="/settings/overview"
              replace
              onNavigate={navigateBackFromCollection}
              {...back}
            >
              <ArrowLeft />
            </Link>
          </IconButton>
          <h2 id="duplicates-title" className="text-xl font-medium">
            {labels('manage')}
          </h2>
        </div>
        <p className="text-sm text-muted-foreground">{labels('hint')}</p>
      </header>
      <ErrorNotice error={sources.error} retry={sources.refetch} busy={sources.isFetching} />
      <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
      {query.isPending && <SectionSkeleton variant="list" />}
      {query.isSuccess && !items.length && <EmptyState icon={Files} title={labels('empty')} />}
      {items.length > 0 && (
        <ul className="flex flex-col divide-y">
          {items.map(({ photo, bytes, files }) => (
            <li key={photo.photoId} className="flex min-w-0 items-start gap-4 py-5">
              <div className="size-14 shrink-0 overflow-hidden rounded-xl sm:size-20">
                <PhotoImage
                  id={photo.photoId}
                  hash={photo.blurHash}
                  thumbnails={photo.thumbnails}
                />
              </div>
              <div className="min-w-0 flex-1">
                <FileChoices
                  files={files}
                  locations={locations}
                  selected={selected}
                  disabled={query.isFetching || query.isError}
                  legend={labels('group', {
                    count: files.length,
                    size: bytes === null ? '—' : formatFileSize(bytes, format),
                  })}
                  onChange={(id, checked) =>
                    setSelected((ids) =>
                      checked ? [...ids, id] : ids.filter((value) => value !== id),
                    )
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <output className="text-sm">{summary}</output>
          <ConfirmDialog
            morphFrom="shell"
            refreshAfterClose
            refresh={invalidateLibraryQueries}
            label={t('trash.deleteFiles')}
            disabled={
              wouldRemoveLast ||
              selected.length !== chosen.length ||
              query.isFetching ||
              query.isError
            }
            description={`${summary} ${labels('confirm')}`}
            details={
              <ul className="flex max-h-[35dvh] min-w-0 flex-col gap-2 overflow-y-auto">
                {chosen.map((file) => (
                  <li key={file.id}>
                    <FileWithLocation file={locations.get(file.path)!} />
                  </li>
                ))}
              </ul>
            }
            action={() => deleteCopies([...new Set(chosen.map((file) => file.photoId))], chosen)}
            onDone={() => changePage(0)}
          />
        </div>
      )}
      {(skip > 0 || query.data?.hasMore) && (
        <div className="flex justify-between gap-2">
          <Button
            className="rounded-full"
            variant="outline"
            disabled={!skip}
            onClick={() => changePage(skip - PAGE_SIZE)}
          >
            {labels('previous')}
          </Button>
          <Button
            className="rounded-full"
            variant="outline"
            disabled={!query.data?.hasMore}
            onClick={() => changePage(skip + PAGE_SIZE)}
          >
            {labels('next')}
          </Button>
        </div>
      )}
    </section>
  );
}
