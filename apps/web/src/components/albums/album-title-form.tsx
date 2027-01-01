import { useMutation } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState } from 'react';

import { useLibraryMutation } from '@/hooks/use-library';
import { updateAlbum, createAlbum, getAlbumCaptureRange } from '@/lib/api/albums';
import { ApiError } from '@/lib/api/client';
import { invalidateAlbum } from '@/lib/query-invalidation';
import { albumDatesSchema, type AlbumCreateBody, type AlbumDto } from '@day-r/dto';

import { EmptyText, ErrorNotice } from '../feedback';
import { ActionButton } from '../loading';
import { Button } from '../ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { AlbumDates } from './album-preview';

export function useAlbumMutation(onSuccess: (saved: AlbumDto) => void, albumId?: string) {
  return useLibraryMutation(
    (body: AlbumCreateBody) => (albumId ? updateAlbum(albumId, body) : createAlbum(body)),
    albumId ? false : (client, _, saved) => invalidateAlbum(client, saved.albumId, 'create'),
    onSuccess,
  );
}

export function AlbumTitleForm({
  label,
  submitLabel,
  album,
  inputRef,
  mutation,
  saving = mutation.isPending,
  onCancel,
}: {
  label: string;
  submitLabel?: string;
  saving?: boolean;
  album?: AlbumDto;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  mutation: ReturnType<typeof useAlbumMutation>;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [title, setTitle] = useState(album?.title ?? '');
  const [titleEdited, setTitleEdited] = useState(false);
  const localTitleRef = useRef<HTMLInputElement>(null);
  const titleRef = inputRef ?? localTitleRef;
  const [startDate, setStartDate] = useState(album?.startDate ?? '');
  const [endDate, setEndDate] = useState(album?.endDate ?? '');
  const fill = useMutation({
    mutationFn: getAlbumCaptureRange,
    onSuccess: (dates) => {
      if (!dates.startDate) return;
      setStartDate(dates.startDate);
      setEndDate(dates.endDate ?? '');
    },
  });
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  useLayoutEffect(() => {
    if (conflict) titleRef.current?.focus();
  }, [conflict, titleRef]);
  const invalid = conflict || (titleEdited && !title.trim());
  const dates = { startDate: startDate || null, endDate: endDate || null };
  const endOutOfRange = !albumDatesSchema.shape.endDate.safeParse(dates.endDate).success;
  const missingStart = !endOutOfRange && !!endDate && !startDate;
  const invalidStart =
    missingStart || !albumDatesSchema.shape.startDate.safeParse(dates.startDate).success;
  const reversed = !invalidStart && !endOutOfRange && !!endDate && endDate < startDate;
  const invalidEnd = endOutOfRange || reversed;
  const invalidDates = invalidStart || invalidEnd;
  const busy = saving || fill.isPending;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{label}</DialogTitle>
        {album && (
          <DialogDescription className={invalid && !conflict ? 'sr-only' : undefined}>
            {t('invalidTitle')}
          </DialogDescription>
        )}
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !title.trim() || invalidDates || conflict) return;
          mutation.mutate({ title: title.trim(), ...dates });
        }}
      >
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor="album-title">{t('albumTitle')}</FieldLabel>
          <Input
            ref={titleRef}
            id="album-title"
            aria-invalid={invalid}
            aria-describedby={invalid ? 'album-title-error' : undefined}
            value={title}
            disabled={saving}
            onChange={(e) => {
              setTitleEdited(true);
              setTitle(e.target.value);
              if (
                mutation.isError &&
                (!conflict || e.target.value.trim() !== mutation.variables?.title)
              )
                mutation.reset();
            }}
            maxLength={64}
            required
          />
          {invalid && (
            <FieldError id="album-title-error">
              {t(conflict ? 'albumTitleExists' : 'invalidTitle')}
            </FieldError>
          )}
        </Field>
        <Collapsible className="min-w-0">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="group h-auto min-h-9 w-full justify-between rounded-full text-left"
              disabled={busy}
              aria-describedby={invalidDates ? 'album-date-error' : undefined}
            >
              <span className="flex min-w-0 flex-col">
                {t('albumDates')}
                {startDate && !invalidDates && (
                  <span className="text-xs font-normal whitespace-normal text-muted-foreground group-data-[state=open]:hidden">
                    <AlbumDates album={dates} />
                  </span>
                )}
              </span>
              <ChevronDown
                data-icon="inline-end"
                className="transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="@container flex min-w-0 flex-col gap-3 px-3 pt-3 text-sm [&_input]:text-sm [&_label:not([data-invalid=true]_*)]:text-muted-foreground">
              <FieldDescription className="nth-last-2:mt-0">{t('albumDateHint')}</FieldDescription>
              <div className="grid min-w-0 grid-cols-1 gap-3 @min-[21rem]:grid-cols-2">
                <Field className="min-w-0" data-invalid={invalidStart}>
                  <FieldLabel htmlFor="album-start">{t('albumStart')}</FieldLabel>
                  <Input
                    id="album-start"
                    className="px-2"
                    type="date"
                    min="1000-01-01"
                    max="9999-12-31"
                    value={startDate}
                    disabled={busy}
                    aria-invalid={invalidStart}
                    aria-describedby={invalidStart ? 'album-date-error' : undefined}
                    onChange={(event) => {
                      setStartDate(event.target.value);
                      fill.reset();
                    }}
                  />
                </Field>
                <Field className="min-w-0" data-invalid={invalidEnd}>
                  <FieldLabel htmlFor="album-end">{t('albumEnd')}</FieldLabel>
                  <Input
                    id="album-end"
                    className="px-2"
                    type="date"
                    min={startDate || '1000-01-01'}
                    max="9999-12-31"
                    value={endDate}
                    disabled={busy}
                    aria-invalid={invalidEnd}
                    aria-describedby={invalidEnd ? 'album-date-error' : undefined}
                    onChange={(event) => {
                      setEndDate(event.target.value);
                      fill.reset();
                    }}
                  />
                </Field>
              </div>
              {album && (
                <>
                  <ActionButton
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-9 max-w-full self-start rounded-full whitespace-normal"
                    busy={fill.isPending}
                    disabled={saving}
                    onClick={() => fill.mutate(album.albumId)}
                  >
                    {t('albumFillDates')}
                  </ActionButton>
                  {fill.isSuccess && !fill.data.startDate && (
                    <EmptyText>{t('albumNoDates')}</EmptyText>
                  )}
                  <ErrorNotice error={fill.error} />
                </>
              )}
            </div>
          </CollapsibleContent>
          {invalidDates && (
            <FieldError id="album-date-error" className="px-3">
              {t(
                missingStart
                  ? 'albumStartRequired'
                  : reversed
                    ? 'albumDateError'
                    : 'albumDateInvalid',
              )}
            </FieldError>
          )}
        </Collapsible>
        {!conflict && <ErrorNotice error={mutation.error} />}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={saving}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
          <ActionButton
            type="submit"
            className="rounded-full"
            busy={saving}
            disabled={!title.trim() || invalidDates || fill.isPending || conflict}
          >
            {submitLabel ?? t('save')}
          </ActionButton>
        </DialogFooter>
      </form>
    </>
  );
}
