'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  Plus,
  ScanLine,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { RelativeTime } from '@/components/date-time';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton, ActionIcon, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { TagChip } from '@/components/tags/tag-chip';
import { useTaskActivity } from '@/components/tasks/tasks';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useNotify } from '@/components/ui/sonner';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { displayPath, sourceUpdate } from '@/lib/content-sources';
import { errorKey } from '@/lib/error-message';
import { storageLabels, type ContentSourceDto } from '@day-r/dto';

import { CurrentLibrary } from '../libraries/current-library';

const DirectoryPicker = dynamic(
  () => import('@/components/directory-picker').then((module) => module.DirectoryPicker),
  { ssr: false },
);

function SourceMenu({
  source,
  label,
  showingPath,
  onTogglePath,
  onCopy,
  disabled,
  onIgnore,
  onRemove,
}: {
  source: ContentSourceDto;
  label: string;
  showingPath: boolean;
  onTogglePath: () => void;
  onCopy: () => void;
  disabled: boolean;
  onIgnore: (directory: string) => Promise<unknown>;
  onRemove: (trigger: HTMLButtonElement | null) => void;
}) {
  const t = useTranslations();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const openingDialogRef = useRef(false);
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton
            ref={triggerRef}
            label={t('more')}
            aria-label={t('sourceActions', { path: label })}
            disabled={disabled}
          >
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (openingDialogRef.current) event.preventDefault();
            openingDialogRef.current = false;
          }}
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onTogglePath}>
              {showingPath ? <EyeOff /> : <Eye />}
              {t(showingPath ? 'hideFullPath' : 'showFullPath')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onCopy}>
              <Copy />
              {t('copyFullPath')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              disabled={disabled}
              onSelect={() => {
                openingDialogRef.current = true;
                setPicking(true);
              }}
            >
              <FolderMinus />
              {t('ignoreDirectory')}
            </DropdownMenuItem>
            {!source.managed && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={disabled}
                  onSelect={() => {
                    openingDialogRef.current = true;
                    onRemove(triggerRef.current);
                  }}
                >
                  <Trash2 />
                  {t('removeSource')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {picking && (
        <DirectoryPicker
          source={{ ...source, label }}
          onSelect={onIgnore}
          onClose={() => {
            setPicking(false);
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

function DirectorySettings({ sources }: { sources: ContentSourceDto[] }) {
  const notify = useNotify();
  const canScan = useSession().user.role === 'OWNER';
  const t = useTranslations();
  const client = useQueryClient();
  const activity = useTaskActivity();
  const paths = sources.map(({ path }) => path);
  const labels = storageLabels(sources.map(displayPath));
  const [shownPath, setShownPath] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  async function copyPath(source: ContentSourceDto) {
    setCopyFailed(null);
    try {
      await navigator.clipboard.writeText(displayPath(source));
      notify.success('source-path', t('pathCopied'));
    } catch {
      setShownPath(source.path);
      setCopyFailed(source.path);
    }
  }
  const hasEnabled = sources.some(({ enabled }) => enabled);
  const [editError, setEditError] = useState<Error | null>(null);
  const [removing, setRemoving] = useState<{ source: ContentSourceDto; label: string } | null>(
    null,
  );
  const [cleanupPending, setCleanupPending] = useState(0);
  const [cleanupError, setCleanupError] = useState<Error | null>(null);
  const sourcesHeadingRef = useRef<HTMLHeadingElement>(null);
  const addTriggerRef = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const removeTriggerRef = useRef<HTMLButtonElement | null>(null);

  const save = useMutation({
    mutationFn: api.saveContentSources,
    onMutate: () => {
      setEditError(null);
      return client.cancelQueries({ queryKey: ['content-sources'] });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        await client.invalidateQueries({ queryKey: ['content-sources'] });
      }
    },
    onSuccess: async (data) => {
      setCleanupPending(data.cleanupPending);
      setCleanupError(null);
      await client.cancelQueries({ queryKey: ['content-sources'] });
      client.setQueryData(['content-sources'], { sources: data.sources });
      await Promise.all(
        [
          'photos',
          'photo',
          'albums',
          'libraries',
          'album',
          'tags',
          'people',
          'face-settings',
          'viewer-image',
        ].map((key) => {
          client.removeQueries({ queryKey: [key], type: 'inactive' });
          return client.invalidateQueries({ queryKey: [key] });
        }),
      );
    },
  });
  function update(
    source: ContentSourceDto,
    changes: Partial<Pick<ContentSourceDto, 'enabled' | 'exclusions'>>,
  ) {
    return save.mutateAsync(
      sourceUpdate(
        sources,
        sources.map((item) => (item.id === source.id ? { ...item, ...changes } : item)),
      ),
    );
  }

  const scan = useMutation({
    mutationFn: (photoDirs: string[] | undefined) => api.scan(photoDirs),
    onSuccess: () => {
      notify.info('scan', t('scanSubmitted'));
      return client.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const scanning = activity.data?.tasks.some((task) => task.type === 'scan');
  const busy = save.isPending || scan.isPending;

  return (
    <section
      aria-labelledby="directories-title"
      className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          ref={sourcesHeadingRef}
          tabIndex={-1}
          id="directories-title"
          className="text-lg font-medium"
        >
          {t('sourceCount', { count: paths.length })}
        </h3>
        <Button
          ref={addTriggerRef}
          className="rounded-full"
          disabled={busy}
          aria-haspopup="dialog"
          aria-expanded={adding}
          onClick={() => setAdding(true)}
        >
          <Plus data-icon="inline-start" />
          {t('addSource')}
        </Button>
        {adding && (
          <DirectoryPicker
            selectedSources={sources}
            onClose={() => {
              setAdding(false);
              addTriggerRef.current?.focus();
            }}
            onSelect={(path, replacePaths) =>
              save.mutateAsync(
                sourceUpdate(sources, [
                  ...sources.filter((source) => !replacePaths.includes(source.path)),
                  { path, enabled: true, exclusions: [] },
                ]),
              )
            }
          />
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('sourcesHint')}</p>
      {paths.length >= 100 && <p className="text-sm text-muted-foreground">{t('sourceLimit')}</p>}
      {paths.length === 0 ? (
        <EmptyState icon={Folder} title={t('emptySources')} description={t('emptySourcesHint')} />
      ) : (
        <ul aria-label={t('configuredSources')} className="flex flex-col divide-y">
          {sources.map((source, index) => {
            const { path, enabled, exclusions, lastScannedAt } = source;
            const label = labels[index];
            return (
              <li key={source.id} className="flex min-w-0 flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-3">
                    <Folder aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="text-sm font-medium wrap-anywhere">{label}</span>
                      {source.managed && (
                        <Badge variant="secondary">{t('storageSettings.managed')}</Badge>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {lastScannedAt
                          ? t.rich('lastScanned', {
                              date: () => <RelativeTime value={lastScannedAt} />,
                            })
                          : t('noSuccessfulScan')}
                      </p>
                    </div>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <Switch
                      className="mr-2"
                      aria-label={t('enableSource', { path: label })}
                      checked={enabled}
                      disabled={busy}
                      onCheckedChange={(enabled) =>
                        void update(source, { enabled }).catch(setEditError)
                      }
                    />
                    {canScan && (
                      <IconButton
                        label={t('scanSourceLabel', { path: label })}
                        aria-busy={scan.isPending && scan.variables?.[0] === path}
                        disabled={busy || scanning || !enabled}
                        onClick={() => scan.mutate([path])}
                      >
                        <ActionIcon
                          busy={scan.isPending && scan.variables?.[0] === path}
                          icon={ScanLine}
                        />
                      </IconButton>
                    )}
                    <SourceMenu
                      source={source}
                      label={label}
                      showingPath={shownPath === path}
                      onTogglePath={() => {
                        setCopyFailed(null);
                        setShownPath(shownPath === path ? null : path);
                      }}
                      onCopy={() => void copyPath(source)}
                      disabled={busy}
                      onIgnore={(directory) =>
                        update(source, { exclusions: [...exclusions, directory] })
                      }
                      onRemove={(trigger) => {
                        removeTriggerRef.current = trigger;
                        setRemoving({ source, label });
                      }}
                    />
                  </div>
                </div>
                {shownPath === path && (
                  <div className="flex min-w-0 flex-col gap-1 sm:ml-8">
                    {copyFailed === path && <Alert variant="error">{t('pathCopyFailed')}</Alert>}
                    <code className="text-sm wrap-anywhere select-all">{displayPath(source)}</code>
                  </div>
                )}
                {exclusions.length > 0 && (
                  <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-8">
                    {exclusions.map((directory) => (
                      <TagChip
                        key={directory}
                        actionCount={1}
                        labelClassName="wrap-anywhere line-through"
                        actions={
                          <IconButton
                            label={t('stopIgnoring', { directory })}
                            size="icon-xs"
                            className="motion-reduce:transition-none"
                            disabled={busy}
                            onClick={() =>
                              void update(source, {
                                exclusions: exclusions.filter((item) => item !== directory),
                              }).catch(setEditError)
                            }
                          >
                            <X />
                          </IconButton>
                        }
                      >
                        {directory}
                      </TagChip>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ErrorNotice error={editError} />
      {canScan && (
        <div className="flex flex-wrap items-center gap-3" aria-live="polite">
          <ActionButton
            variant="outline"
            icon={ScanLine}
            busy={scan.isPending && !scan.variables}
            className="rounded-full"
            disabled={busy || scanning || !hasEnabled}
            onClick={() => scan.mutate(undefined)}
          >
            {t('scanAllSources')}
          </ActionButton>
        </div>
      )}
      <ErrorNotice error={scan.error} />
      {cleanupPending > 0 && (
        <Alert
          variant={cleanupError ? 'error' : 'warning'}
          action={
            <ActionButton
              type="button"
              busy={save.isPending}
              variant="outline"
              size="sm"
              className="rounded-full"
              disabled={busy}
              onClick={() =>
                save.mutate(sourceUpdate(sources, sources), {
                  onError: setCleanupError,
                })
              }
            >
              {t('retry')}
            </ActionButton>
          }
        >
          {t('cleanupPending', { count: cleanupPending })}
          {cleanupError && <p>{t(errorKey(cleanupError))}</p>}
        </Alert>
      )}
      {removing !== null && (
        <ConfirmDialog
          label={t('removeSource')}
          description={
            <span className="wrap-anywhere">
              {t('removeSourceHint', { path: removing.label })}
              <code className="mt-2 block select-text">{displayPath(removing.source)}</code>
            </span>
          }
          defaultOpen
          hideTrigger
          morphFrom="shell"
          action={() =>
            save.mutateAsync(
              sourceUpdate(
                sources,
                sources.filter(({ path }) => path !== removing.source.path),
              ),
            )
          }
          onClose={() => {
            setRemoving(null);
            if (removeTriggerRef.current?.isConnected) removeTriggerRef.current.focus();
            else sourcesHeadingRef.current?.focus();
            removeTriggerRef.current = null;
          }}
        />
      )}
    </section>
  );
}

export default function SourcesPage() {
  const t = useTranslations();
  const query = useQuery({ queryKey: ['content-sources'], queryFn: api.contentSources });

  return (
    <section aria-labelledby="sources-title" className="flex flex-col gap-6">
      <CurrentLibrary />
      <header className="flex flex-col gap-2">
        <h2 id="sources-title" className="text-xl font-medium">
          {t('contentSources')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('contentSourcesHint')}</p>
      </header>
      {query.isPending && <SectionSkeleton variant="list" />}
      <ErrorNotice
        error={query.error}
        message={query.error?.name === 'ZodError' ? t('invalidDirectories') : undefined}
        retry={() => void query.refetch()}
      />
      {query.data && <DirectorySettings sources={query.data.sources} />}
    </section>
  );
}
