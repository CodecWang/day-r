'use client';

import { Ellipsis, Pencil, Tags, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { ActionButton, InlineLoading, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { TagChip } from '@/components/tags/tag-chip';
import { TagSearch } from '@/components/tags/tag-search';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useBrowseHistory } from '@/hooks/use-browse-history';
import { useLibraryMutation, useTagCreation, useTags } from '@/hooks/use-library';
import { api, ApiError } from '@/lib/api';
import { tagNameSchema, type TagListDto } from '@day-r/dto';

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
  const triggerRef = useRef<HTMLAnchorElement>(null);
  const readOnly = useSession().user.demo && !tag.temporary;

  return (
    <TagChip
      href={`/tags/${tag.tagId}`}
      labelRef={triggerRef}
      labelClassName="gap-2"
      actionCount={readOnly ? 0 : 2}
      paddedActions={!readOnly}
      actions={
        !readOnly && (
          <>
            <IconButton
              size="icon-xs"
              className="focus-visible:outline-offset-2 motion-reduce:transition-none"
              label={t('renameNamedTag', { name: tag.name })}
              onClick={() => onRename(triggerRef.current)}
            >
              <Pencil />
            </IconButton>
            <IconButton
              size="icon-xs"
              className="focus-visible:outline-offset-2 motion-reduce:transition-none"
              label={t('deleteNamedTag', { name: tag.name })}
              onClick={() => onDelete(triggerRef.current)}
            >
              <Trash2 />
            </IconButton>
          </>
        )
      }
    >
      <>
        <span className="min-w-0 wrap-break-word whitespace-normal">{tag.name}</span>
        <span className="shrink-0 text-muted-foreground">
          {t('photoCount', { count: tag.photosCount })}
        </span>
      </>
    </TagChip>
  );
}

type TagDialogProps = {
  tag: ManagedTag;
  onClose: () => void;
  toolbar?: boolean;
};

function TagNameDialog({ tag, onClose, toolbar = false }: TagDialogProps) {
  const t = useTranslations();
  const [name, setName] = useState(tag.name);
  const nameRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(true);
  const parsed = tagNameSchema.safeParse(name);

  const mutation = useLibraryMutation(
    (value: string) => api.renameTag(tag.tagId, value),
    () => setOpen(false),
  );
  const nameConflict =
    mutation.error instanceof ApiError && mutation.error.code === 'TAG_NAME_CONFLICT';
  useLayoutEffect(() => {
    if (nameConflict) nameRef.current?.focus();
  }, [nameConflict]);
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
        morphFrom={toolbar ? 'toolbar' : 'shell'}
        alignToolbar={toolbar}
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
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (parsed.success && !nameConflict && !mutation.isPending)
              mutation.mutate(parsed.data);
          }}
        >
          <FieldGroup>
            <Field data-invalid={!!nameError}>
              <FieldLabel htmlFor="tag-name">{t('photoAttributes.tagName')}</FieldLabel>
              <Input
                ref={nameRef}
                id="tag-name"
                value={name}
                maxLength={64}
                required
                disabled={mutation.isPending}
                aria-invalid={!!nameError}
                aria-describedby={nameError ? 'tag-name-error' : undefined}
                onChange={(event) => {
                  setName(event.target.value);
                  if (
                    mutation.isError &&
                    (!nameConflict ||
                      tagNameSchema.safeParse(event.target.value).data !== mutation.variables)
                  )
                    mutation.reset();
                }}
              />
              {nameError && <FieldError id="tag-name-error">{nameError}</FieldError>}
            </Field>
          </FieldGroup>
          <ErrorNotice error={nameConflict ? null : mutation.error} />
          <DialogFooter>
            <Button
              className="rounded-full"
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cancel')}
            </Button>
            <ActionButton className="rounded-full" busy={mutation.isPending} disabled={!!nameError}>
              {t('save')}
            </ActionButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteTagDialog({
  tag,
  onClose,
  toolbar = false,
  onDone,
}: TagDialogProps & { onDone?: () => void }) {
  const t = useTranslations('photoAttributes');
  return (
    <ConfirmDialog
      defaultOpen
      hideTrigger
      morphFrom={toolbar ? 'toolbar' : 'shell'}
      alignToolbar={toolbar}
      refreshAfterClose
      label={t('deleteTag')}
      description={t('deleteHint', { name: tag.name, count: tag.photosCount })}
      action={() => api.deleteTag(tag.tagId)}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

export function TagActions({
  tag,
  onDeleted,
  selectionItem,
}: {
  tag: ManagedTag;
  onDeleted: () => void;
  selectionItem?: React.ReactNode;
}) {
  const { demo, role } = useSession().user;
  const t = useTranslations();
  const [dialog, setDialog] = useState<'rename' | 'delete'>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setDialog(undefined);
    triggerRef.current?.focus();
  };
  const canEdit = role !== 'VIEWER' || (demo && tag.temporary);
  if (!canEdit && !selectionItem) return null;
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton ref={triggerRef} label={t('more')}>
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (dialog) event.preventDefault();
          }}
        >
          {selectionItem}
          {canEdit && (
            <>
              <DropdownMenuItem onSelect={() => setDialog('rename')}>
                <Pencil />
                {t('rename')}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
                <Trash2 />
                {t('delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'rename' && <TagNameDialog toolbar tag={tag} onClose={close} />}
      {dialog === 'delete' && (
        <DeleteTagDialog toolbar tag={tag} onClose={close} onDone={onDeleted} />
      )}
    </>
  );
}

export function TagManagement() {
  const { demo } = useSession().user;
  const t = useTranslations();
  const { visit, remember } = useBrowseHistory();
  const [search, setSearch] = useState(visit?.tags ?? '');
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
    conflict,
    mutation: create,
  } = useTagCreation(search, tags, () => {
    setSearch('');
    remember({ tags: '' });
    setSearchOpen(false);
  });
  const changeSearch = (value: string) => {
    setSearch(value);
    remember({ tags: value });
    create.reset();
  };

  const searchStatus = (
    <>
      {query.isPending && (searchOpen ? <InlineLoading /> : <SectionSkeleton variant="list" />)}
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
          <p className="text-sm text-muted-foreground">
            {t(demo ? 'demoTagsHint' : 'photoAttributes.managementHint')}
          </p>
        </div>
      </header>
      <TagSearch
        footer={!suggestionsOnly && <InfiniteScroll query={query} />}
        items={[
          ...(suggestionsOnly ? tags.slice(0, 5) : tags).map((tag) => ({
            id: `tag:${tag.tagId}`,
            name: tag.name,
            disabled: create.isPending,
            onSelect: () => {
              inputRef.current?.focus();
              changeSearch(tag.name);
              setSearchOpen(false);
            },
          })),
          ...(name.success && !exact && !conflict && query.isSuccess
            ? [
                {
                  id: 'create',
                  busy: create.isPending,
                  name: t('photoAttributes.createNamedTag', { name: name.data }),
                  disabled: create.isPending,
                  onSelect: () => create.mutate(name.data),
                },
              ]
            : []),
        ]}
        inputRef={inputRef}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        value={search}
        disabled={create.isPending}
        onChange={changeSearch}
        error={
          conflict
            ? t('photoAttributes.tagNameExists')
            : search.length > 0 && !name.success
              ? t('photoAttributes.invalidTagName')
              : undefined
        }
      >
        {searchStatus}
        {query.isSuccess && !tags.length && (
          <FieldDescription>{t('photoAttributes.noTagsFound')}</FieldDescription>
        )}
        {!conflict && <ErrorNotice error={create.error} />}
      </TagSearch>
      {!searchOpen && (
        <>
          {searchStatus}
          {!conflict && <ErrorNotice error={create.error} />}
          {query.isSuccess && !tags.length && (
            <EmptyState icon={Tags} title={t('photoAttributes.noTagsFound')} />
          )}
        </>
      )}
      <ul className="flex flex-wrap items-start gap-2">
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
        <DeleteTagDialog
          tag={deleting}
          onClose={() => {
            setDeleting(null);
            headingRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
