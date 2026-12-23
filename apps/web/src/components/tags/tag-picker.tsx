'use client';

import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useSelectedTags, useTagCreation, useTags } from '@/hooks/use-library';
import type { TagDto } from '@day-r/dto';

import { ErrorNotice } from '../feedback';
import { IconButton } from '../icon-button';
import { InfiniteScroll } from '../infinite-scroll';
import { InlineLoading } from '../loading';
import { useSession } from '../session';
import { FieldDescription, FieldGroup } from '../ui/field';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { TagChip } from './tag-chip';
import { TagSearch } from './tag-search';

export function TagPicker({
  value,
  triggerProps,
  onChange,
  disabled = false,
  allowCreate = false,
  searchable = true,
  collapsible = false,
  linkSelectedTags = false,
  selectedTags,
  maxSelected = 100,
  albumId,
  onPendingChange,
  onSelectionReconciled,
}: {
  value: string[];
  triggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  allowCreate?: boolean;
  searchable?: boolean;
  collapsible?: boolean;
  linkSelectedTags?: boolean;
  selectedTags?: TagDto[];
  maxSelected?: number;
  albumId?: string;
  onPendingChange?: (pending: boolean) => void;
  onSelectionReconciled?: (ids: string[]) => void;
}) {
  const t = useTranslations('photoAttributes');
  const personalOnly = useSession().user.demo && allowCreate;
  const [search, setSearch] = useState('');
  const [inputVisible, setInputVisible] = useState(!collapsible);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressOpenOnFocusRef = useRef(false);
  const focusInputWithoutOpeningPopover = useCallback(() => {
    suppressOpenOnFocusRef.current = true;
    inputRef.current?.focus();
    suppressOpenOnFocusRef.current = false;
  }, []);
  const finishSelection = () => {
    setSearch('');
    setOpen(false);
    focusInputWithoutOpeningPopover();
  };
  const focusAfterCreateRef = useRef(false);
  useEffect(() => {
    if (collapsible && inputVisible) inputRef.current?.focus();
  }, [collapsible, inputVisible]);
  const showOptions = !searchable || open;
  const suggestionsOnly = searchable && !search.trim();
  const options = useTags(search, albumId, showOptions, {
    suggestionsOnly: suggestionsOnly && !personalOnly,
    excludeTagIds: suggestionsOnly && value.length > 0 ? value : undefined,
  });
  const selected = useSelectedTags(selectedTags || !searchable ? [] : value);
  const matches = useMemo(
    () => options.data?.pages.flatMap((page) => page.tags) ?? [],
    [options.data],
  );
  const resolved = selectedTags ?? selected.data?.tags ?? [];
  const tagsById = new Map(
    (searchable ? [...resolved, ...matches] : [...matches, ...resolved]).map((tag) => [
      tag.tagId,
      tag,
    ]),
  );
  const tags = [...tagsById.values()];
  const {
    name,
    exact,
    conflict,
    mutation: create,
  } = useTagCreation(search, tags, (tag) => {
    onChange([...new Set([...value, tag.tagId])]);
    setSearch('');
    setOpen(false);
    focusAfterCreateRef.current = true;
  });
  useEffect(() => {
    if (!create.isSuccess || !focusAfterCreateRef.current) return;
    focusAfterCreateRef.current = false;
    focusInputWithoutOpeningPopover();
  }, [create.isSuccess, focusInputWithoutOpeningPopover]);
  useEffect(() => {
    onPendingChange?.(create.isPending);
  }, [create.isPending, onPendingChange]);
  useEffect(() => {
    if (searchable || !options.isSuccess || !onSelectionReconciled) return;
    const availableIds = new Set(matches.map((tag) => tag.tagId));
    const valid = value.filter((tagId) => availableIds.has(tagId));
    if (valid.length !== value.length) onSelectionReconciled(valid);
  }, [matches, onSelectionReconciled, options.isSuccess, searchable, value]);
  const busy = disabled || create.isPending;
  const chosen = value.flatMap((tagId) => {
    const tag = tagsById.get(tagId);
    return tag ? [tag] : [];
  });
  const candidates = [...new Map(matches.map((tag) => [tag.tagId, tag])).values()].filter(
    (tag) => !value.includes(tag.tagId) && (!personalOnly || tag.temporary),
  );
  const results = (
    <>
      {options.isPending && <InlineLoading />}
      <ErrorNotice
        error={options.isFetchNextPageError ? null : options.error}
        retry={() => void options.refetch()}
      />
      {options.isSuccess && !(searchable ? candidates : matches).length && (
        <FieldDescription>{t('noTagsFound')}</FieldDescription>
      )}
      {!searchable && <InfiniteScroll query={options} />}
      {!conflict && <ErrorNotice error={create.error} />}
    </>
  );

  return (
    <FieldGroup
      className="gap-3"
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation();
      }}
    >
      {searchable && (chosen.length > 0 || collapsible) && (
        <div className="flex flex-wrap items-center gap-2">
          {chosen.map((tag) => (
            <TagChip
              key={tag.tagId}
              href={linkSelectedTags ? `/tags/${tag.tagId}` : undefined}
              actionCount={personalOnly && !tag.temporary ? 0 : 1}
              actions={
                (!personalOnly || tag.temporary) && (
                  <IconButton
                    label={t('removeTag', { name: tag.name })}
                    size="icon-xs"
                    disabled={busy}
                    className="motion-reduce:transition-none"
                    onClick={() => onChange(value.filter((tagId) => tagId !== tag.tagId))}
                  >
                    <X />
                  </IconButton>
                )
              }
            >
              {tag.name}
            </TagChip>
          ))}
          {collapsible && (
            <IconButton
              {...triggerProps}
              label={t('addTags')}
              size="icon-sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setInputVisible(true);
                setOpen(true);
                inputRef.current?.focus();
              }}
            >
              <Plus />
            </IconButton>
          )}
        </div>
      )}
      {searchable && inputVisible && (
        <TagSearch
          footer={<InfiniteScroll query={options} />}
          items={[
            ...candidates.map((tag) => ({
              id: `tag:${tag.tagId}`,
              name: tag.name,
              disabled: busy || value.length >= maxSelected,
              onSelect: () => {
                onChange([...value, tag.tagId]);
                finishSelection();
              },
            })),
            ...(allowCreate && name.success && !exact && !conflict && options.isSuccess
              ? [
                  {
                    id: 'create',
                    busy: create.isPending,
                    name: t('createAndSelect', { name: name.data }),
                    disabled: busy || value.length >= maxSelected,
                    onSelect: () => create.mutate(name.data),
                  },
                ]
              : []),
          ]}
          inputRef={inputRef}
          suppressOpenOnFocusRef={suppressOpenOnFocusRef}
          open={open}
          onOpenChange={setOpen}
          value={search}
          disabled={busy}
          error={
            conflict
              ? t('tagNameExists')
              : allowCreate && search.length > 0 && !name.success
                ? t('invalidTagName')
                : undefined
          }
          onChange={(value) => {
            setSearch(value);
            create.reset();
          }}
        >
          {results}
        </TagSearch>
      )}
      {searchable && value.length > 0 && !selectedTags && selected.isPending && <InlineLoading />}
      {searchable && <ErrorNotice error={selected.error} retry={() => void selected.refetch()} />}
      {!searchable && tags.length > 0 && (
        <ToggleGroup
          type="multiple"
          variant="outline"
          spacing={2}
          value={value}
          disabled={busy}
          aria-label={t('tags')}
          className="w-full flex-wrap justify-start"
          onValueChange={onChange}
        >
          {tags.map((tag) => (
            <ToggleGroupItem
              key={tag.tagId}
              value={tag.tagId}
              disabled={busy || (value.length >= maxSelected && !value.includes(tag.tagId))}
              className="h-auto min-h-9 max-w-full wrap-break-word whitespace-normal"
            >
              {tag.name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {!searchable && results}
      {value.length >= maxSelected && <FieldDescription>{t('tagLimit')}</FieldDescription>}
      {searchable && !open && !conflict && <ErrorNotice error={create.error} />}
    </FieldGroup>
  );
}
