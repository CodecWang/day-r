import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  History,
  Images,
  ListFilter,
  Search,
  ScanSearch,
  Tag,
  UserRound,
  X,
} from 'lucide-react';
import { useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';

import { useSemanticStatus } from '@/hooks/use-semantic';
import { api } from '@/lib/api';
import {
  looksLikeFilename,
  SearchFilterContext,
  type SearchQuery,
  type SearchSubmission,
} from '@/lib/photo-search';
import { SEARCH_SHORTCUT } from '@/lib/shortcuts';
import { photoSearchKey, useAppStore, type SearchCollection } from '@/lib/store';
import { PHOTO_SEARCH_MAX_LENGTH, photoSearchTermSchema } from '@day-r/dto';

import { FaceAvatar } from './face-avatar';
import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InlineLoading } from './loading';
import { Button } from './ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from './ui/input-group';
import { morphTransition } from './ui/morph-origin';

export function ShellSearch({
  ref,
  inputRef,
  committed,
  iconId,
  focusOnOpen,
  filterOpen,
  onSubmit,
  onCollection,
  onFilter,
  onClose,
  onDismiss,
}: {
  ref?: Ref<HTMLFormElement>;
  inputRef: RefObject<HTMLInputElement | null>;
  committed: SearchQuery;
  iconId: string;
  focusOnOpen: boolean;
  filterOpen: boolean;
  onSubmit: (query: SearchSubmission) => void;
  onCollection: (href: string) => void;
  onFilter: () => void;
  onClose: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('photoSearch');
  const common = useTranslations();
  const filter = useContext(SearchFilterContext);
  const reducedMotion = useReducedMotion();
  const present = useIsPresent();
  const panelRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const panelId = useId();
  const [suggestionsOpen, setSuggestionsOpen] = useState(focusOnOpen);
  const [draft, setDraft] = useState(committed.q ?? '');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<Error | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const [previous, setPrevious] = useState(committed);
  if (previous.q !== committed.q || previous.place !== committed.place) {
    setPrevious(committed);
    if (previous.q !== committed.q) setDraft(committed.q ?? '');
    setParsing(false);
    setParseError(null);
  }
  const status = useSemanticStatus();
  const enabled = status.data?.enabled;
  const parsed = photoSearchTermSchema.safeParse(draft);
  const term = parsed.success ? parsed.data : '';
  const [debounced, setDebounced] = useState('');
  const recent = useAppStore((state) => state.recentPhotoSearches);
  const shortcutsEnabled = useAppStore((state) => state.singleKeyShortcuts);
  const forget = useAppStore((state) => state.forgetPhotoSearch);
  const remember = useAppStore((state) => state.rememberPhotoSearch);
  const panelOpen = suggestionsOpen;
  const filename = looksLikeFilename(term);
  const matching = Boolean(term && debounced === term);
  const suggestions = useQuery({
    queryKey: ['photos', 'search-suggestions', debounced],
    queryFn: ({ signal }) => api.photoSuggestions(debounced, signal),
    enabled: present && panelOpen && matching,
  });

  useLayoutEffect(() => {
    if (focusOnOpen) inputRef.current?.focus({ preventScroll: true });
  }, [focusOnOpen, inputRef]);
  useEffect(() => {
    if (!term || !panelOpen) return;
    const timer = window.setTimeout(() => setDebounced(term), 180);
    return () => window.clearTimeout(timer);
  }, [term, panelOpen]);
  useEffect(() => {
    if (!present) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !inputRef.current?.form?.contains(event.target)) {
        setSuggestionsOpen(false);
        onDismiss();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [present, onDismiss, inputRef]);

  useEffect(() => () => requestRef.current?.abort(), [present, committed.q, committed.place]);
  const cancelParse = () => {
    requestRef.current?.abort();
    setParsing(false);
    setParseError(null);
  };

  const finish = (search: SearchSubmission) => {
    cancelParse();
    setDraft(search.q ?? '');
    setSuggestionsOpen(false);
    inputRef.current?.blur();
    if (search.q && !search.mode) remember(search.q);
    onSubmit(search);
  };
  const submit = async (text: string) => {
    if (looksLikeFilename(text) || (!enabled && !status.isPending)) {
      finish({ q: text });
      return;
    }
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setParsing(true);
    setParseError(null);
    try {
      if (status.isPending) {
        const current = await status.refetch();
        if (request.signal.aborted) return;
        if (!current.data?.enabled) {
          finish({ q: text });
          return;
        }
      }
      const parsedQuery = await api.parseSemanticQuery(text, request.signal);
      if (!request.signal.aborted) {
        finish({ ...parsedQuery, mode: 'hybrid', place: parsedQuery.place ?? committed.place });
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setParseError(error instanceof Error ? error : new Error());
        setSuggestionsOpen(true);
      }
    } finally {
      if (!request.signal.aborted) setParsing(false);
    }
  };
  const collections = {
    person: { path: '/people', icon: UserRound, label: common('people.title') },
    tag: { path: '/tags', icon: Tag, label: t('tag') },
    album: { path: '/albums', icon: Images, label: common('albums') },
  };
  const openCollection = (item: SearchCollection) => {
    cancelParse();
    remember(item);
    onCollection(`${collections[item.kind].path}/${item.id}`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === 'Escape' && !event.repeat) {
      cancelParse();
      event.preventDefault();
      event.stopPropagation();
      if (panelOpen) {
        inputRef.current?.focus();
        setSuggestionsOpen(false);
      } else {
        onClose();
      }
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!panelOpen && event.target === inputRef.current && event.key === 'ArrowDown') {
      event.preventDefault();
      setSuggestionsOpen(true);
      return;
    }
    const options = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-search-option]') ?? [],
    );
    const current = options.findIndex((option) => option === event.target);
    if (!options.length || (current < 0 && event.target !== inputRef.current)) return;
    event.preventDefault();
    const index = event.key === 'ArrowDown' ? current + 1 : current - 1;
    (index >= 0 ? options[Math.min(index, options.length - 1)] : inputRef.current)?.focus();
  };

  return (
    <m.form
      ref={ref}
      layout="position"
      exit={{ opacity: 0 }}
      transition={{
        layout: reducedMotion ? { duration: 0 } : morphTransition,
        opacity: { duration: reducedMotion ? 0 : 0.12 },
      }}
      data-slot="shell-search"
      inert={!present}
      className="relative min-w-0 flex-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false);
      }}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        if (composingRef.current || parsing) return;
        if (term) void submit(term);
        else if (!draft.trim()) finish({});
      }}
    >
      <search aria-label={t('title')} className="flex flex-col-reverse">
        <m.div layout="position" transition={reducedMotion ? { duration: 0 } : morphTransition}>
          <InputGroup className="h-9 rounded-full border-transparent bg-transparent shadow-none has-[[data-slot=input-group-control]:focus-visible]:border-transparent has-[[data-slot=input-group-control]:focus-visible]:ring-0 dark:bg-transparent">
            <InputGroupInput
              ref={inputRef}
              aria-keyshortcuts={shortcutsEnabled ? SEARCH_SHORTCUT : undefined}
              aria-label={t('title')}
              aria-controls={panelOpen ? panelId : undefined}
              placeholder={t(enabled ? 'combinedPlaceholder' : 'placeholder')}
              enterKeyHint="search"
              autoComplete="off"
              maxLength={PHOTO_SEARCH_MAX_LENGTH}
              value={draft}
              onFocus={() => setSuggestionsOpen(true)}
              onChange={(event) => {
                cancelParse();
                setDraft(event.target.value);
                setSuggestionsOpen(true);
              }}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  (composingRef.current ||
                    event.nativeEvent.isComposing ||
                    event.nativeEvent.keyCode === 229)
                ) {
                  event.preventDefault();
                }
              }}
              className="min-w-0 text-base"
            />
            <InputGroupAddon className="pl-0 has-[>button]:ml-0">
              <IconButton label={t('submit')} type="submit">
                <m.span
                  layoutId={iconId}
                  transition={reducedMotion ? { duration: 0 } : morphTransition}
                >
                  <Search />
                </m.span>
              </IconButton>
            </InputGroupAddon>
            <InputGroupAddon
              align="inline-end"
              className="cursor-default gap-0 pr-0 has-[>button]:mr-0"
            >
              {!!draft && (
                <IconButton
                  type="button"
                  label={t('clearText')}
                  onClick={() => {
                    cancelParse();
                    setDraft('');
                    inputRef.current?.focus();
                    setSuggestionsOpen(true);
                  }}
                >
                  <X />
                </IconButton>
              )}
              <IconButton
                ref={filter?.shellTriggerRef}
                type="button"
                label={common('filter')}
                aria-expanded={filterOpen}
                onClick={() => {
                  setSuggestionsOpen(false);
                  if (filterOpen) filter?.close();
                  else onFilter();
                }}
              >
                <ListFilter />
              </IconButton>
              <IconButton type="button" label={t('collapse')} onClick={onClose}>
                <ChevronDown />
              </IconButton>
            </InputGroupAddon>
          </InputGroup>
        </m.div>
        {panelOpen && (
          <m.div
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{
              layout: reducedMotion ? { duration: 0 } : morphTransition,
              opacity: { duration: reducedMotion ? 0 : 0.12 },
            }}
            ref={panelRef}
            id={panelId}
            aria-busy={parsing || (!!term && (!matching || suggestions.isFetching))}
            data-slot="photo-search-suggestions"
            onMouseDown={(event) => {
              // WebKit blurs the input before clicking a suggestion, unmounting the panel.
              if (event.target instanceof Element && event.target.closest('button')) {
                event.preventDefault();
              }
            }}
            className="flex max-h-[min(22rem,calc(var(--shell-viewport-height,100dvh)-6rem))] flex-col overflow-y-auto overscroll-contain p-1.5"
          >
            <ErrorNotice error={status.error} retry={status.refetch} busy={status.isFetching} />
            <ErrorNotice error={parseError} retry={() => void submit(term)} />
            {term ? (
              <>
                <Button
                  type="submit"
                  data-search-option
                  variant="ghost"
                  className="justify-start rounded-full"
                >
                  <Search data-icon="inline-start" />
                  <span className="min-w-0 truncate">
                    {t(enabled && !filename ? 'combinedSearchFor' : 'searchFor', { term })}
                  </span>
                  {(parsing || (matching && suggestions.isLoading)) && (
                    <span aria-hidden className="ms-auto">
                      <InlineLoading key={debounced} compact />
                    </span>
                  )}
                </Button>
                {enabled && !filename && (
                  <Button
                    type="button"
                    data-search-option
                    variant="ghost"
                    className="justify-start rounded-full"
                    onClick={() => finish({ q: term })}
                  >
                    <Tag data-icon="inline-start" />
                    <span className="min-w-0 truncate">{t('keywordOnly', { term })}</span>
                  </Button>
                )}
                {enabled && (
                  <Button
                    type="button"
                    data-search-option
                    variant="ghost"
                    className="justify-start rounded-full"
                    onClick={() => finish({ q: term, mode: 'semantic', place: committed.place })}
                  >
                    <ScanSearch data-icon="inline-start" />
                    <span className="min-w-0 truncate">{t('semanticSearchFor', { term })}</span>
                  </Button>
                )}
                {matching &&
                  suggestions.data?.people?.map(({ personId, name, cover }) => (
                    <Button
                      type="button"
                      key={personId}
                      data-search-option
                      variant="ghost"
                      className="justify-start rounded-full"
                      onClick={() => openCollection({ kind: 'person', id: personId, name })}
                    >
                      <FaceAvatar face={cover} className="size-7" />
                      <span className="min-w-0 truncate">{name ?? common('people.unnamed')}</span>
                      <span className="ms-auto text-xs text-muted-foreground">
                        {common('people.title')}
                      </span>
                    </Button>
                  ))}
                {matching &&
                  suggestions.data?.tags.map(({ tagId, name }) => (
                    <Button
                      type="button"
                      key={tagId}
                      data-search-option
                      variant="ghost"
                      className="justify-start rounded-full"
                      onClick={() => openCollection({ kind: 'tag', id: tagId, name })}
                    >
                      <Tag data-icon="inline-start" />
                      <span className="min-w-0 truncate">{name}</span>
                      <span className="ms-auto text-xs text-muted-foreground">{t('tag')}</span>
                    </Button>
                  ))}
                {matching &&
                  suggestions.data?.albums.map(({ albumId, title }) => (
                    <Button
                      type="button"
                      key={albumId}
                      data-search-option
                      variant="ghost"
                      className="justify-start rounded-full"
                      onClick={() => openCollection({ kind: 'album', id: albumId, name: title })}
                    >
                      <Images data-icon="inline-start" />
                      <span className="min-w-0 truncate">{title}</span>
                      <span className="ms-auto text-xs text-muted-foreground">
                        {common('albums')}
                      </span>
                    </Button>
                  ))}
                {matching && suggestions.isError && (
                  <ErrorNotice error={suggestions.error} retry={() => void suggestions.refetch()} />
                )}
              </>
            ) : recent.length ? (
              <>
                <div className="flex items-center justify-between gap-2 px-2">
                  <span className="text-sm text-muted-foreground">{t('recent')}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      inputRef.current?.focus();
                      forget();
                    }}
                  >
                    {t('clearRecent')}
                  </Button>
                </div>
                {recent.map((item) => {
                  const collection = typeof item === 'string' ? null : collections[item.kind];
                  const name =
                    typeof item === 'string' ? item : (item.name ?? common('people.unnamed'));
                  const Icon = collection?.icon ?? History;
                  return (
                    <div key={photoSearchKey(item)} className="flex min-w-0 items-center">
                      <Button
                        type="button"
                        data-search-option
                        variant="ghost"
                        className="min-w-0 flex-1 justify-start rounded-full"
                        onClick={() =>
                          typeof item === 'string' ? void submit(item) : openCollection(item)
                        }
                      >
                        <Icon data-icon="inline-start" />
                        <span className="truncate">{name}</span>
                        {collection && (
                          <span className="ms-auto text-xs text-muted-foreground">
                            {collection.label}
                          </span>
                        )}
                      </Button>
                      <IconButton
                        type="button"
                        label={t('removeRecent', {
                          term: collection ? `${name} ${collection.label}` : name,
                        })}
                        onClick={() => {
                          inputRef.current?.focus();
                          forget(item);
                        }}
                      >
                        <X />
                      </IconButton>
                    </div>
                  );
                })}
              </>
            ) : (
              <p className="px-3 py-4 text-sm text-muted-foreground">
                {t(enabled ? 'semanticHint' : 'hint')}
              </p>
            )}
          </m.div>
        )}
      </search>
    </m.form>
  );
}
