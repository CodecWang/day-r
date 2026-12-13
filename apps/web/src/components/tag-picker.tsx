'use client';

import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useSelectedTags, useTagCreation, useTags } from '@/hooks/use-library';
import type { TagDto } from '@day-r/dto';

import { ErrorNotice, Loading } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { TagSearch, TagSearchOption } from './tag-search';
import { Button } from './ui/button';
import { FieldDescription, FieldGroup } from './ui/field';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

export function TagPicker({
  value,
  onChange,
  disabled = false,
  allowCreate = false,
  searchable = true,
  collapsible = false,
  selectedTags,
  maxSelected = 100,
  albumId,
  onPendingChange,
  onSelectionReconciled,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  allowCreate?: boolean;
  searchable?: boolean;
  collapsible?: boolean;
  selectedTags?: TagDto[];
  maxSelected?: number;
  albumId?: string;
  onPendingChange?: (pending: boolean) => void;
  onSelectionReconciled?: (ids: string[]) => void;
}) {
  const t = useTranslations('photoAttributes');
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
    suggestionsOnly,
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
    (tag) => !value.includes(tag.tagId),
  );
  const results = (
    <>
      {options.isPending && <Loading />}
      <ErrorNotice
        error={options.isFetchNextPageError ? null : options.error}
        retry={() => void options.refetch()}
      />
      {searchable &&
        candidates.map((tag) => (
          <TagSearchOption
            key={tag.tagId}
            name={tag.name}
            disabled={busy || value.length >= maxSelected}
            onSelect={() => {
              onChange([...value, tag.tagId]);
              finishSelection();
            }}
          />
        ))}
      {options.isSuccess && !(searchable ? candidates : matches).length && (
        <FieldDescription>{t('noTagsFound')}</FieldDescription>
      )}
      <InfiniteScroll query={options} />
      {allowCreate && name.success && !exact && options.isSuccess && (
        <Button
          className="h-auto min-h-9 max-w-full rounded-full whitespace-normal wrap-break-word"
          type="button"
          variant="outline"
          disabled={busy || value.length >= maxSelected}
          onClick={() => create.mutate(name.data)}
        >
          {t('createAndSelect', { name: name.data })}
        </Button>
      )}
      <ErrorNotice error={create.error} />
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
            <Button
              key={tag.tagId}
              type="button"
              variant="secondary"
              size="sm"
              className="h-auto min-h-9 max-w-full rounded-full whitespace-normal wrap-break-word"
              aria-label={t('removeTag', { name: tag.name })}
              disabled={busy}
              onClick={() => onChange(value.filter((tagId) => tagId !== tag.tagId))}
            >
              {tag.name}
              <X data-icon="inline-end" />
            </Button>
          ))}
          {collapsible && (
            <IconButton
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
          inputRef={inputRef}
          suppressOpenOnFocusRef={suppressOpenOnFocusRef}
          open={open}
          onOpenChange={setOpen}
          value={search}
          disabled={busy}
          error={
            allowCreate && search.length > 0 && !name.success ? t('invalidTagName') : undefined
          }
          onChange={(value) => {
            setSearch(value);
            create.reset();
          }}
        >
          {results}
        </TagSearch>
      )}
      {searchable && value.length > 0 && !selectedTags && selected.isPending && <Loading />}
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
              className="h-auto min-h-9 max-w-full whitespace-normal wrap-break-word"
            >
              {tag.name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {!searchable && results}
      {value.length >= maxSelected && <FieldDescription>{t('tagLimit')}</FieldDescription>}
      {searchable && !open && <ErrorNotice error={create.error} />}
    </FieldGroup>
  );
}
