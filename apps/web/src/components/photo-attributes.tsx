'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { invalidateLibraryQueries, useLibraryMutation } from '@/hooks/use-library';
import { api } from '@/lib/api';
import type {
  PhotoAttributesBody,
  PhotoAttributesDto,
  PhotoDetailDto,
  Rating,
  TagChanges,
} from '@day-r/dto';

import { ErrorNotice, Loading } from './feedback';
import { TagPicker } from './tag-picker';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Field, FieldGroup, FieldLabel } from './ui/field';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

export function RatingControl({
  value,
  onChange,
  disabled = false,
}: {
  value: Rating | undefined;
  onChange: (rating: Rating) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('photoAttributes');
  return (
    <ToggleGroup
      type="single"
      value={value == null ? '' : String(value)}
      disabled={disabled}
      aria-label={t('rating')}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation();
      }}
      onValueChange={(next) => onChange(next ? Number(next) : null)}
    >
      {[1, 2, 3, 4, 5].map((rating) => (
        <ToggleGroupItem
          key={rating}
          value={String(rating)}
          aria-label={t('stars', { count: rating })}
        >
          <Star
            aria-hidden="true"
            fill={value != null && rating <= value ? 'currentColor' : 'none'}
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function PhotoAttributes({
  photo,
  tagsOnly = false,
  onPendingChange,
  onSaved,
}: {
  photo: PhotoAttributesDto;
  tagsOnly?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onSaved?: () => void;
}) {
  const t = useTranslations('photoAttributes');
  const client = useQueryClient();
  const [creatingTag, setCreatingTag] = useState(false);
  const tagIds = photo.tags.map((tag) => tag.tagId);
  const mutation = useMutation({
    mutationFn: (body: PhotoAttributesBody) => api.photoAttributes(photo.photoId, body),
    onSuccess: async (attributes) => {
      await client.cancelQueries({ queryKey: ['photo', attributes.photoId] });
      client.setQueryData<PhotoDetailDto>(['photo', attributes.photoId], (old) =>
        old ? { ...old, ...attributes } : old,
      );
      await invalidateLibraryQueries(client);
      onSaved?.();
    },
  });
  useEffect(() => {
    onPendingChange?.(mutation.isPending || creatingTag);
  }, [mutation.isPending, creatingTag, onPendingChange]);

  return (
    <FieldGroup className="gap-5" data-slot="photo-attributes">
      {!tagsOnly && (
        <Field>
          <FieldLabel>{t('rating')}</FieldLabel>
          <RatingControl
            value={photo.rating}
            disabled={mutation.isPending || creatingTag}
            onChange={(rating) => mutation.mutate({ rating })}
          />
        </Field>
      )}
      <Field>
        <FieldLabel>{t('tags')}</FieldLabel>
        <TagPicker
          value={tagIds}
          selectedTags={photo.tags}
          maxSelected={Infinity}
          disabled={mutation.isPending}
          allowCreate
          collapsible
          onPendingChange={setCreatingTag}
          onChange={(next) => {
            const added = next.filter((id) => !tagIds.includes(id));
            const removed = tagIds.filter((id) => !next.includes(id));
            mutation.mutate({
              tags: added.length
                ? { operation: 'add', tagIds: added }
                : { operation: 'remove', tagIds: removed },
            });
          }}
        />
      </Field>
      <ErrorNotice
        error={mutation.error}
        retry={() => {
          if (mutation.variables) mutation.mutate(mutation.variables);
        }}
      />
    </FieldGroup>
  );
}

function SinglePhotoTags({
  photoId,
  onPendingChange,
  onSaved,
}: {
  photoId: string;
  onPendingChange: (pending: boolean) => void;
  onSaved: () => void;
}) {
  const query = useQuery({
    queryKey: ['photo', photoId],
    queryFn: ({ signal }) => api.photo(photoId, signal),
    refetchOnMount: 'always',
  });
  return (
    <>
      {query.isPending && <Loading />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <PhotoAttributes
          photo={query.data}
          tagsOnly
          onPendingChange={onPendingChange}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

export function BulkPhotoAttributesDialog({
  kind,
  photoIds,
  onClose,
  onDone,
}: {
  kind: 'rating' | 'tags';
  photoIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations();
  const [targets] = useState(() => [...photoIds]);
  const [open, setOpen] = useState(true);
  const [rating, setRating] = useState<Rating>();
  const [operation, setOperation] = useState<Exclude<TagChanges['operation'], 'remove'>>('add');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const completedRef = useRef(false);
  const [singlePending, setSinglePending] = useState(false);
  const single = kind === 'tags' && targets.length === 1;
  const mutation = useLibraryMutation(api.batchPhotoAttributes, () => {
    completedRef.current = true;
    setOpen(false);
  });
  const title = t(kind === 'rating' ? 'photoAttributes.setRating' : 'photoAttributes.editTags');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending && !singlePending) setOpen(next);
      }}
    >
      <DialogContent
        morphFrom="toolbar"
        alignToolbar
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose();
          if (completedRef.current) onDone();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t('photoAttributes.bulkHint', { count: targets.length })}
          </DialogDescription>
        </DialogHeader>
        {single ? (
          <SinglePhotoTags
            photoId={targets[0]}
            onPendingChange={setSinglePending}
            onSaved={() => {
              completedRef.current = true;
            }}
          />
        ) : kind === 'rating' ? (
          <RatingControl value={rating} onChange={setRating} disabled={mutation.isPending} />
        ) : (
          <FieldGroup>
            <ToggleGroup
              type="single"
              value={operation}
              disabled={mutation.isPending}
              variant="outline"
              className="flex-wrap"
              aria-label={t('photoAttributes.tagOperation')}
              onValueChange={(value) => {
                if (value === 'add' || value === 'replace' || value === 'clear') {
                  setOperation(value);
                  mutation.reset();
                }
              }}
            >
              {(['add', 'replace', 'clear'] as const).map((value) => (
                <ToggleGroupItem key={value} value={value}>
                  {t(`photoAttributes.bulkOperations.${value}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {operation === 'clear' ? (
              <p role="alert" className="text-sm">
                {t('photoAttributes.clearHint', { count: targets.length })}
              </p>
            ) : (
              <>
                {operation === 'replace' && (
                  <p role="alert" className="text-sm">
                    {t('photoAttributes.replaceHint', { count: targets.length })}
                  </p>
                )}
                <TagPicker
                  value={tagIds}
                  onChange={setTagIds}
                  disabled={mutation.isPending}
                  allowCreate
                />
              </>
            )}
          </FieldGroup>
        )}
        <ErrorNotice error={mutation.error} />
        {single ? (
          <Button
            className="self-end rounded-full"
            disabled={singlePending}
            onClick={() => setOpen(false)}
          >
            {t('photoAttributes.done')}
          </Button>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              className="rounded-full"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              className="rounded-full"
              variant={kind === 'tags' && operation !== 'add' ? 'destructive' : 'default'}
              disabled={
                mutation.isPending ||
                (kind === 'rating' ? rating === undefined : operation !== 'clear' && !tagIds.length)
              }
              onClick={() => {
                if (kind === 'rating') {
                  if (rating !== undefined) mutation.mutate({ photoIds: targets, rating });
                } else {
                  mutation.mutate({
                    photoIds: targets,
                    tags: operation === 'clear' ? { operation } : { operation, tagIds },
                  });
                }
              }}
            >
              {mutation.isPending
                ? t('loading')
                : t(
                    kind === 'tags' && operation === 'clear'
                      ? 'photoAttributes.confirmClear'
                      : kind === 'tags' && operation === 'replace'
                        ? 'photoAttributes.confirmReplace'
                        : 'photoAttributes.apply',
                  )}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
