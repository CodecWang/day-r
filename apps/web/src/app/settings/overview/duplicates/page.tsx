'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Files } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/album-dialogs';
import { DeletionResults, FileChoices } from '@/components/deletion-dialog';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { FileWithLocation } from '@/components/file-location';
import { SelectField } from '@/components/form-controls';
import { IconButton } from '@/components/icon-button';
import { SectionSkeleton } from '@/components/loading';
import { PhotoImage } from '@/components/photo-image';
import { Button } from '@/components/ui/button';
import { invalidateLibraryQueries } from '@/hooks/use-library';
import { useButtonShortcut } from '@/hooks/use-shortcut';
import { api, PAGE_SIZE } from '@/lib/api';
import { fileLocations } from '@/lib/content-sources';
import { formatFileSize } from '@/lib/file-size';
import { storageLabels } from '@day-r/dto';

export default function DuplicatesPage() {
  const back = useButtonShortcut<HTMLAnchorElement>('page', 'b');
  const t = useTranslations();
  const labels = useTranslations('duplicateFiles');
  const format = useFormatter();
  const client = useQueryClient();
  const [source, setSource] = useState('all');
  const [skip, setSkip] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const submittedRef = useRef<string | null>(null);
  const sources = useQuery({ queryKey: ['content-sources'], queryFn: api.contentSources });
  const sourceLabels = storageLabels(sources.data?.sources.map(({ path }) => path) ?? []);
  const query = useQuery({
    queryKey: ['photos', 'duplicates', source, skip],
    queryFn: ({ signal }) =>
      api.duplicates(
        { skip, take: PAGE_SIZE, sourceId: source === 'all' ? undefined : Number(source) },
        signal,
      ),
    enabled: !taskId,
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
            <Link href="/settings/overview" {...back}>
              <ArrowLeft />
            </Link>
          </IconButton>
          <h2 id="duplicates-title" className="text-xl font-medium">
            {labels('manage')}
          </h2>
        </div>
        <p className="text-sm text-muted-foreground">{labels('hint')}</p>
      </header>
      {taskId ? (
        <>
          <DeletionResults taskId={taskId} />
          <Button
            className="self-start rounded-full"
            variant="outline"
            onClick={() => {
              changePage(0);
              void invalidateLibraryQueries(client);
              setTaskId(null);
            }}
          >
            {labels('refresh')}
          </Button>
        </>
      ) : (
        <>
          <SelectField
            label={labels('source')}
            value={source}
            className="max-w-2/3 min-w-0"
            options={[
              { value: 'all', label: labels('all') },
              ...(sources.data?.sources ?? []).flatMap((row, index) =>
                row.enabled ? [{ value: String(row.id), label: sourceLabels[index] }] : [],
              ),
            ]}
            onValueChange={(value) => {
              setSource(value);
              changePage(0);
            }}
          />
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
                      keepOne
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
                label={t('trash.deleteFiles')}
                disabled={
                  wouldRemoveLast ||
                  selected.length !== chosen.length ||
                  query.isFetching ||
                  query.isError
                }
                description={`${summary} ${labels('permanent')}`}
                details={
                  <ul className="flex max-h-[35dvh] min-w-0 flex-col gap-2 overflow-y-auto">
                    {chosen.map((file) => (
                      <li key={file.id}>
                        <FileWithLocation file={locations.get(file.path)!} />
                      </li>
                    ))}
                  </ul>
                }
                action={async () => {
                  const result = await api.deletePermanently(
                    [...new Set(chosen.map((file) => file.photoId))],
                    true,
                    chosen,
                  );
                  submittedRef.current = result.taskId;
                }}
                onDone={() => {
                  setSelected([]);
                  setTaskId(submittedRef.current);
                }}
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
        </>
      )}
    </section>
  );
}
