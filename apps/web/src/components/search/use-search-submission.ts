import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

import { useSemanticStatus } from '@/hooks/use-semantic';
import { parseSemanticQuery } from '@/lib/api/semantic';
import { looksLikeFilename, type SearchQuery, type SearchSubmission } from '@/lib/photo-search';
import { useAppStore } from '@/lib/store';
import { photoSearchTermSchema } from '@day-r/dto';

function subscribeToHistory(notify: () => void) {
  window.addEventListener('popstate', notify);
  return () => window.removeEventListener('popstate', notify);
}

export function useSearchSubmission({
  committed,
  modal,
  present,
  inputRef,
  onSubmit,
  setSuggestionsOpen,
}: {
  committed: SearchQuery;
  modal: boolean;
  present: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onSubmit: (query: SearchSubmission, original?: string) => void;
  setSuggestionsOpen: (open: boolean) => void;
}) {
  const originalText = useSyncExternalStore(
    subscribeToHistory,
    () => {
      const text: unknown = window.history.state?.photoSearchText;
      return !modal && typeof text === 'string' ? text : committed.q;
    },
    () => committed.q,
  );
  const [draft, setDraft] = useState(originalText ?? '');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<Error | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const [previous, setPrevious] = useState({ text: originalText, place: committed.place });
  if (previous.text !== originalText || previous.place !== committed.place) {
    setPrevious({ text: originalText, place: committed.place });
    if (previous.text !== originalText) setDraft(originalText ?? '');
    setParsing(false);
    setParseError(null);
  }
  const status = useSemanticStatus();
  const enabled = status.data?.enabled;
  const parsed = photoSearchTermSchema.safeParse(draft);
  const term = parsed.success ? parsed.data : '';
  const remember = useAppStore((state) => state.rememberPhotoSearch);
  useEffect(() => () => requestRef.current?.abort(), [present, originalText, committed.place]);
  const cancelParse = () => {
    requestRef.current?.abort();
    setParsing(false);
    setParseError(null);
  };

  const finish = (search: SearchSubmission, original = search.q) => {
    cancelParse();
    setDraft(original ?? '');
    // Keep focus on a mounted control until the results page releases the focus trap.
    if (modal) inputRef.current?.focus({ preventScroll: true });
    else inputRef.current?.blur();
    setSuggestionsOpen(false);
    if (original) remember(original);
    onSubmit(search, original);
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
      const parsedQuery = await parseSemanticQuery(text, request.signal);
      if (!request.signal.aborted) {
        finish(
          { ...parsedQuery, mode: 'hybrid', place: parsedQuery.place ?? committed.place },
          text,
        );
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
  function changeDraft(value: string) {
    cancelParse();
    setDraft(value);
    setSuggestionsOpen(true);
  }
  return {
    draft,
    changeDraft,
    term,
    parsing,
    parseError,
    status,
    submit,
    finish,
    cancelParse,
    remember,
  };
}
