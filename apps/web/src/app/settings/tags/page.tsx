'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/album-dialogs';
import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { TagSearch, TagSearchOption } from '@/components/tag-search';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useLibraryMutation, useTagCreation, useTags } from '@/hooks/use-library';
import { api, ApiError } from '@/lib/api';
import { tagNameSearchValue } from '@/lib/tag-name-url';
import { cn } from '@/lib/utils';
import { tagNameSchema, type TagListDto } from '@day-r/dto';

import styles from './tag-chips.module.css';

type ManagedTag = TagListDto['tags'][number];

function ManagedTagChip({
  tag,
  onRename,
  onDelete,
}: {
  tag: ManagedTag;
  onRename: (trigger: HTMLAnchorElement | null) => void;
  onDelete: (trigger: HTMLAnchorElement | null) => void;
}) {
  const t = useTranslations('photoAttributes');
  const [hovering, setHovering] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const chipRef = useRef<HTMLSpanElement>(null);
  const hoverOriginRef = useRef<DOMRect | null>(null);
  const triggerRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!hovering || dismissed) return;
    const trackPointer = (event: PointerEvent) => {
      const origin = hoverOriginRef.current;
      const current = chipRef.current?.getBoundingClientRect();
      if (!origin || !current || event.pointerType === 'touch') return;
      if (
        event.clientX < Math.min(origin.left, current.left) ||
        event.clientX > Math.max(origin.right, current.right) ||
        event.clientY < Math.min(origin.top, current.top) ||
        event.clientY > Math.max(origin.bottom, current.bottom)
      ) {
        setHovering(false);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setDismissed(true);
    };
    document.addEventListener('pointermove', trackPointer);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointermove', trackPointer);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [hovering, dismissed]);

  return (
    <Badge
      ref={chipRef}
      variant="secondary"
      className={cn(styles.chip, 'relative isolate min-h-9 max-w-full gap-0 overflow-visible p-0')}
      data-actions-dismissed={dismissed ? '' : undefined}
      data-hovering={hovering ? '' : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        if (!hovering) hoverOriginRef.current = event.currentTarget.getBoundingClientRect();
        setHovering(true);
        setDismissed(false);
      }}
      onFocus={() => setDismissed(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        triggerRef.current?.focus();
        setDismissed(true);
      }}
    >
      <Link
        ref={triggerRef}
        href={`/photos?tags=${tagNameSearchValue([tag.name])}`}
        className="flex min-h-(--tag-action-size) min-w-0 items-center gap-2 self-stretch rounded-full px-3 py-1 hover:underline"
      >
        <span className="min-w-0 whitespace-normal wrap-break-word">{tag.name}</span>
        <span className="shrink-0 text-muted-foreground">
          {t('photoCount', { count: tag.photosCount })}
        </span>
      </Link>
      <span data-tag-actions className={cn(styles.actions, 'shrink-0')}>
        <span className={cn(styles.actionButtons, 'flex items-center p-1')}>
          <IconButton
            size="icon-xs"
            className="size-(--tag-action-size) focus-visible:outline-offset-2 motion-reduce:transition-none"
            label={t('renameNamedTag', { name: tag.name })}
            onClick={() => onRename(triggerRef.current)}
          >
            <Pencil />
          </IconButton>
          <IconButton
            size="icon-xs"
            className="size-(--tag-action-size) focus-visible:outline-offset-2 motion-reduce:transition-none"
            label={t('deleteNamedTag', { name: tag.name })}
            onClick={() => onDelete(triggerRef.current)}
          >
            <Trash2 />
          </IconButton>
        </span>
      </span>
    </Badge>
  );
}

function TagNameDialog({ tag, onClose }: { tag: ManagedTag; onClose: () => void }) {
  const t = useTranslations();
  const [name, setName] = useState(tag.name);
  const [open, setOpen] = useState(true);
  const parsed = tagNameSchema.safeParse(name);

  const mutation = useLibraryMutation(
    (value: string) => api.renameTag(tag.tagId, value),
    () => setOpen(false),
  );
  const nameConflict =
    mutation.error instanceof ApiError && mutation.error.code === 'TAG_NAME_CONFLICT';
  const nameError = !parsed.success
    ? t('photoAttributes.invalidTagName')
    : nameConflict
      ? t('photoAttributes.tagNameExists')
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) setOpen(next);
      }}
    >
      <DialogContent
        morphFrom="shell"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('photoAttributes.renameTag')}</DialogTitle>
          <DialogDescription>{t('photoAttributes.tagNameHint')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (parsed.success) mutation.mutate(parsed.data);
          }}
        >
          <FieldGroup>
            <Field data-invalid={!!nameError}>
              <FieldLabel htmlFor="tag-name">{t('photoAttributes.tagName')}</FieldLabel>
              <Input
                id="tag-name"
                value={name}
                maxLength={64}
                required
                disabled={mutation.isPending}
                aria-invalid={!!nameError}
                aria-describedby={nameError ? 'tag-name-error' : undefined}
                onChange={(event) => {
                  setName(event.target.value);
                  mutation.reset();
                }}
              />
              {nameError && <FieldError id="tag-name-error">{nameError}</FieldError>}
            </Field>
          </FieldGroup>
          <ErrorNotice error={nameConflict ? null : mutation.error} />
          <div className="flex justify-end gap-2">
            <Button
              className="rounded-full"
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button className="rounded-full" disabled={!parsed.success || mutation.isPending}>
              {mutation.isPending ? t('loading') : t('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function TagsPage() {
  const t = useTranslations();
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const query = useTags(search);
  const suggestionsOnly = !search.trim();
  const [editing, setEditing] = useState<ManagedTag | null>(null);
  const [deleting, setDeleting] = useState<ManagedTag | null>(null);
  const triggerRef = useRef<HTMLAnchorElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tags = [
    ...new Map(
      query.data?.pages.flatMap((page) => page.tags.map((tag) => [tag.tagId, tag] as const)),
    ).values(),
  ];
  const {
    name,
    exact,
    mutation: create,
  } = useTagCreation(search, tags, () => {
    setSearch('');
    setSearchOpen(false);
  });
  const changeSearch = (value: string) => {
    setSearch(value);
    create.reset();
  };

  const searchStatus = (
    <>
      {query.isPending && <Loading />}
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
    </>
  );

  const restoreFocus = () => {
    if (triggerRef.current?.isConnected) triggerRef.current.focus();
    else headingRef.current?.focus();
  };

  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="tags-title" ref={headingRef} tabIndex={-1} className="text-xl font-medium">
            {t('tagManagement')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('photoAttributes.managementHint')}</p>
        </div>
      </header>
      <TagSearch
        inputRef={inputRef}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        value={search}
        disabled={create.isPending}
        onChange={changeSearch}
        error={search.length > 0 && !name.success ? t('photoAttributes.invalidTagName') : undefined}
      >
        {searchStatus}
        {(suggestionsOnly ? tags.slice(0, 5) : tags).map((tag) => (
          <TagSearchOption
            key={tag.tagId}
            name={tag.name}
            disabled={create.isPending}
            onSelect={() => {
              inputRef.current?.focus();
              changeSearch(tag.name);
              setSearchOpen(false);
            }}
          />
        ))}
        {query.isSuccess && !tags.length && (
          <FieldDescription>{t('photoAttributes.noTagsFound')}</FieldDescription>
        )}
        {!suggestionsOnly && <InfiniteScroll query={query} />}
        {name.success && !exact && query.isSuccess && (
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-9 max-w-full rounded-full whitespace-normal wrap-break-word"
            disabled={create.isPending}
            onClick={() => create.mutate(name.data)}
          >
            {t('photoAttributes.createNamedTag', { name: name.data })}
          </Button>
        )}
        <ErrorNotice error={create.error} />
      </TagSearch>
      {!searchOpen && (
        <>
          {searchStatus}
          <ErrorNotice error={create.error} />
          {query.isSuccess && !tags.length && (
            <EmptyState title={t('photoAttributes.noTagsFound')} />
          )}
        </>
      )}
      <ul className={cn(styles.list, 'flex flex-wrap items-start gap-2')}>
        {tags.map((tag) => (
          <li key={tag.tagId} className="max-w-full">
            <ManagedTagChip
              tag={tag}
              onRename={(trigger) => {
                triggerRef.current = trigger;
                setEditing(tag);
              }}
              onDelete={(trigger) => {
                triggerRef.current = trigger;
                setDeleting(tag);
              }}
            />
          </li>
        ))}
      </ul>
      {!searchOpen && <InfiniteScroll query={query} />}
      {editing && (
        <TagNameDialog
          tag={editing}
          onClose={() => {
            setEditing(null);
            restoreFocus();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          defaultOpen
          hideTrigger
          morphFrom="shell"
          refreshAfterClose
          label={t('photoAttributes.deleteTag')}
          description={t('photoAttributes.deleteHint', {
            name: deleting.name,
            count: deleting.photosCount,
          })}
          action={() => api.deleteTag(deleting.tagId)}
          onClose={() => {
            setDeleting(null);
            headingRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
