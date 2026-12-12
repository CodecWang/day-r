'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/album-dialogs';
import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { TagSearch, TagSearchOption } from '@/components/tag-search';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { useLibraryMutation, useTagCreation, useTags } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { tagNameSchema, type TagListDto } from '@day-r/dto';

type ManagedTag = TagListDto['tags'][number];

function TagNameDialog({ tag, onClose }: { tag: ManagedTag; onClose: () => void }) {
  const t = useTranslations();
  const [name, setName] = useState(tag.name);
  const [open, setOpen] = useState(true);
  const parsed = tagNameSchema.safeParse(name);
  const mutation = useLibraryMutation(
    (value: string) => api.renameTag(tag.tagId, value),
    () => setOpen(false),
  );
  const title = t('photoAttributes.renameTag');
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
          <DialogTitle>{title}</DialogTitle>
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
            <Field>
              <FieldLabel htmlFor="tag-name">{t('photoAttributes.tagName')}</FieldLabel>
              <Input
                id="tag-name"
                value={name}
                maxLength={64}
                required
                disabled={mutation.isPending}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </FieldGroup>
          <ErrorNotice error={mutation.error} />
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
  const [editing, setEditing] = useState<ManagedTag | null>(null);
  const [deleting, setDeleting] = useState<ManagedTag | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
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
    if (trigger.current?.isConnected) trigger.current.focus();
    else heading.current?.focus();
  };
  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="tags-title" ref={heading} tabIndex={-1} className="text-xl font-medium">
            {t('tagManagement')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('photoAttributes.managementHint')}</p>
        </div>
      </header>
      <TagSearch
        inputRef={input}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        value={search}
        disabled={create.isPending}
        onChange={changeSearch}
      >
        {searchStatus}
        {tags.map((tag) => (
          <TagSearchOption
            key={tag.tagId}
            name={tag.name}
            disabled={create.isPending}
            onSelect={() => {
              input.current?.focus();
              changeSearch(tag.name);
              setSearchOpen(false);
            }}
          />
        ))}
        {query.isSuccess && !tags.length && (
          <FieldDescription>{t('photoAttributes.noTagsFound')}</FieldDescription>
        )}
        <InfiniteScroll query={query} />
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
      <ul className="flex flex-col">
        {tags.map((tag) => (
          <li key={tag.tagId}>
            <div className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="wrap-break-word">{tag.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t('photoAttributes.photoCount', { count: tag.photosCount })}
                </p>
              </div>
              <IconButton
                label={t('photoAttributes.renameNamedTag', { name: tag.name })}
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  setEditing(tag);
                }}
              >
                <Pencil />
              </IconButton>
              <IconButton
                label={t('photoAttributes.deleteNamedTag', { name: tag.name })}
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  setDeleting(tag);
                }}
              >
                <Trash2 />
              </IconButton>
            </div>
            <Separator />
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
            heading.current?.focus();
          }}
        />
      )}
    </section>
  );
}
