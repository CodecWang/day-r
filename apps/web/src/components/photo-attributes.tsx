import { useIsMutating, useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { useLibraryMutation, usePhotoAttributesMutation } from '@/hooks/use-library';
import { api } from '@/lib/api';
import type { PhotoAttributesDto, Rating, TagChanges } from '@day-r/dto';

import { ErrorNotice } from './feedback';
import { ActionButton, SectionSkeleton } from './loading';
import { useSession } from './session';
import { TagPicker } from './tags/tag-picker';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from './ui/field';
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
      className="max-w-full min-w-0"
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
          className="w-10 shrink px-0"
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
  tagTriggerProps,
  kind,
  linkSelectedTags = false,
  onPendingChange,
  onSaved,
}: {
  photo: PhotoAttributesDto;
  tagTriggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
  kind?: 'rating' | 'tags';
  linkSelectedTags?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onSaved?: () => void;
}) {
  const t = useTranslations('photoAttributes');
  const [creatingTag, setCreatingTag] = useState(false);
  const { demo, role } = useSession().user;
  const canEdit = demo || role !== 'VIEWER';
  const tagIds = photo.tags.map((tag) => tag.tagId);
  const mutation = usePhotoAttributesMutation(onSaved);
  const saving = useIsMutating({ mutationKey: ['photo-attributes'] }) > 0;
  useEffect(() => {
    onPendingChange?.(saving || creatingTag);
  }, [saving, creatingTag, onPendingChange]);

  return (
    <FieldGroup className="gap-5" data-slot="photo-attributes">
      {kind !== 'tags' && (
        <Field>
          <FieldLabel>{t('rating')}</FieldLabel>
          <RatingControl
            value={photo.rating}
            disabled={saving || creatingTag}
            onChange={(rating) => mutation.mutate({ photoId: photo.photoId, body: { rating } })}
          />
        </Field>
      )}
      {kind !== 'rating' && (
        <Field>
          <FieldLabel>{t('tags')}</FieldLabel>
          <TagPicker
            triggerProps={tagTriggerProps}
            value={tagIds}
            selectedTags={photo.tags}
            maxSelected={Infinity}
            disabled={!canEdit || saving}
            allowCreate
            collapsible
            linkSelectedTags={linkSelectedTags}
            onPendingChange={setCreatingTag}
            onChange={(next) => {
              const added = next.filter((id) => !tagIds.includes(id));
              const removed = tagIds.filter((id) => !next.includes(id));
              mutation.mutate({
                photoId: photo.photoId,
                body: {
                  tags: added.length
                    ? { operation: 'add', tagIds: added }
                    : { operation: 'remove', tagIds: removed },
                },
              });
            }}
          />
        </Field>
      )}
      <ErrorNotice
        error={mutation.error}
        retry={() => {
          if (mutation.variables) mutation.mutate(mutation.variables);
        }}
      />
    </FieldGroup>
  );
}

function SinglePhotoAttributes({
  photoId,
  kind,
  onPendingChange,
  onSaved,
}: {
  photoId: string;
  kind: 'rating' | 'tags';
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
      {query.isPending && <SectionSkeleton variant="text" />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <PhotoAttributes
          photo={query.data}
          kind={kind}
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
  const { demo } = useSession().user;
  const [open, setOpen] = useState(true);
  const [rating, setRating] = useState<Rating>();
  const [operation, setOperation] = useState<Exclude<TagChanges['operation'], 'remove'>>('add');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const completedRef = useRef(false);
  const [singlePending, setSinglePending] = useState(false);
  const single = targets.length === 1;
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
            {t(
              single
                ? kind === 'rating'
                  ? 'photoAttributes.singleRatingHint'
                  : 'photoAttributes.singleTagsHint'
                : kind === 'rating'
                  ? 'photoAttributes.bulkRatingHint'
                  : 'photoAttributes.bulkTagsHint',
              { count: targets.length },
            )}
          </DialogDescription>
        </DialogHeader>
        {single ? (
          <SinglePhotoAttributes
            photoId={targets[0]}
            kind={kind}
            onPendingChange={setSinglePending}
            onSaved={() => {
              completedRef.current = true;
            }}
          />
        ) : kind === 'rating' ? (
          <RatingControl value={rating} onChange={setRating} disabled={mutation.isPending} />
        ) : (
          <FieldGroup>
            {demo && <FieldDescription>{t('demoTagsHint')}</FieldDescription>}
            <ToggleGroup
              type="single"
              value={operation}
              disabled={mutation.isPending}
              variant="outline"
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
                {t(demo ? 'demoClearTags' : 'photoAttributes.clearHint', { count: targets.length })}
              </p>
            ) : (
              <>
                {operation === 'add' && (
                  <FieldDescription>{t('photoAttributes.addHint')}</FieldDescription>
                )}
                {operation === 'replace' && (
                  <p role="alert" className="text-sm">
                    {t(demo ? 'demoReplaceTags' : 'photoAttributes.replaceHint', {
                      count: targets.length,
                    })}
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
            <ActionButton
              className="rounded-full"
              variant={kind === 'tags' && operation !== 'add' ? 'destructive' : 'default'}
              busy={mutation.isPending}
              disabled={
                kind === 'rating' ? rating === undefined : operation !== 'clear' && !tagIds.length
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
              {t(
                kind === 'tags' && operation === 'clear'
                  ? 'photoAttributes.confirmClear'
                  : kind === 'tags' && operation === 'replace'
                    ? 'photoAttributes.confirmReplace'
                    : 'photoAttributes.apply',
              )}
            </ActionButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
