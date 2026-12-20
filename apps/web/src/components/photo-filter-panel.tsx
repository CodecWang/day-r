'use client';

import { ChevronDown, ListFilter, RotateCcw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo, useState, type RefObject } from 'react';

import { usePhotoFilterOptions } from '@/hooks/use-library';
import {
  filterGroups,
  isPhotoFilterGroupActive,
  modelsForCameraMakes,
  type usePhotoFilters,
} from '@/hooks/use-photo-filters';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { formatExposureTime } from '@/lib/exposure';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { PHOTO_SEARCH_MAX_LENGTH } from '@day-r/dto';

import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InlineLoading } from './loading';
import { PersonFilter } from './person-picker';
import { RatingControl } from './photo-attributes';
import { ResponsiveSidePanel } from './responsive-side-panel';
import { TagPicker } from './tag-picker';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { Separator } from './ui/separator';
import { Slider } from './ui/slider';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

type FilterState = ReturnType<typeof usePhotoFilters>;
type RangeField = Extract<(typeof filterGroups)[number]['fields'][number], { type: 'range' }>;

function ExposureRange({
  field,
  state,
  options,
  id,
}: {
  field: RangeField;
  state: FilterState;
  options: ReturnType<typeof usePhotoFilterOptions>;
  id: string;
}) {
  const t = useTranslations('photoFilters');
  const format = useFormatter();
  const [minKey, maxKey] = field.keys;
  const label = t(`fields.${field.label}`);
  const min = state.filters[minKey];
  const max = state.filters[maxKey];
  const values = useMemo(
    () =>
      [
        ...new Set([
          ...(options.data?.[field.label] ?? []),
          ...[min, max].filter((value) => value !== undefined),
        ]),
      ].sort((a, b) => a - b),
    [max, min, options.data, field.label],
  );
  const selectedIndices: [number, number] = [
    min === undefined ? 0 : values.indexOf(min) + 1,
    max === undefined ? values.length + 1 : values.indexOf(max) + 1,
  ];
  const sliderKey = JSON.stringify([values, min, max]);
  const [sliderState, setSliderState] = useState<{
    key: string;
    indices: [number, number];
  } | null>(null);
  const sliderIndices = sliderState?.key === sliderKey ? sliderState.indices : selectedIndices;
  const fieldLabel = (
    <FieldLabel id={`${id}-label`} htmlFor={id} className="shrink-0">
      {label}
    </FieldLabel>
  );
  if (!options.data) return fieldLabel;
  if (!values.length)
    return (
      <>
        {fieldLabel}
        <FieldDescription>{t('noExposureValues')}</FieldDescription>
      </>
    );
  const display = (value: number) =>
    field.label === 'exposureTime'
      ? formatExposureTime(value)
      : field.label === 'fNumber'
        ? `f/${format.number(value, { maximumFractionDigits: 2, useGrouping: false })}`
        : format.number(value, { useGrouping: false });
  const sliderValueText = (index: number) =>
    index === 0 || index === values.length + 1 ? t('unrestricted') : display(values[index - 1]);
  const valueTexts = sliderIndices.map(sliderValueText);
  const unrestricted = sliderIndices[0] === 0 && sliderIndices[1] === values.length + 1;
  const description =
    unrestricted || sliderIndices[0] === sliderIndices[1] ? valueTexts[0] : valueTexts.join(' - ');
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {fieldLabel}
        <p id={`${id}-range`} className="text-right text-sm text-muted-foreground tabular-nums">
          {description}
        </p>
      </div>
      <Slider
        id={id}
        min={0}
        max={values.length + 1}
        step={1}
        value={sliderIndices}
        disabled={options.isFetching || options.isError}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-range`}
        thumbLabels={[`${label} ${t('from')}`, `${label} ${t('to')}`]}
        thumbValueTexts={valueTexts}
        onValueChange={(next) =>
          setSliderState({
            key: sliderKey,
            indices: [Math.min(next[0], values.length), Math.max(1, next[1])],
          })
        }
        onValueCommit={([lower, upper]) => {
          setSliderState(null);
          state.change({
            ...state.draft,
            [minKey]: lower === 0 ? undefined : String(values[Math.min(lower, values.length) - 1]),
            [maxKey]:
              upper === values.length + 1 ? undefined : String(values[Math.max(1, upper) - 1]),
          });
        }}
      />
    </>
  );
}

function AttributeFilters({ state, albumId }: { state: FilterState; albumId?: string }) {
  const t = useTranslations('photoAttributes');
  const comparison = state.draft.ratingComparison ?? 'gte';
  const [removed, setRemoved] = useState(false);
  const removeDeletedTags = (valid: string[]) => {
    setRemoved(true);
    state.change({
      ...state.draft,
      tagIds: valid,
      tagMatch: valid.length ? state.draft.tagMatch : undefined,
    });
  };
  return (
    <FieldGroup>
      <Field className="min-w-0">
        <FieldLabel>{t('rating')}</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            label={t(`ratingComparison.${comparison}`)}
            variant="outline"
            onClick={() =>
              state.change({
                ...state.draft,
                ratingComparison: comparison === 'gte' ? 'eq' : comparison === 'eq' ? 'lte' : 'gte',
              })
            }
          >
            <span aria-hidden="true">{{ gte: '≥', eq: '=', lte: '≤' }[comparison]}</span>
          </IconButton>
          <RatingControl
            value={state.draft.rating?.length ? Number(state.draft.rating[0]) : null}
            onChange={(rating) =>
              state.change({
                ...state.draft,
                rating: rating === null ? [] : [String(rating)],
                ratingComparison: comparison,
              })
            }
          />
        </div>
      </Field>
      <Field>
        <FieldLabel>{t('tags')}</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          value={state.draft.untagged ?? ''}
          aria-label={t('noTags')}
          onValueChange={(untagged) =>
            state.change({
              ...state.draft,
              untagged,
              tagIds: [],
              tagMatch: undefined,
            })
          }
        >
          <ToggleGroupItem value="true">{t('noTags')}</ToggleGroupItem>
        </ToggleGroup>
        <TagPicker
          albumId={albumId}
          value={state.draft.tagIds ?? []}
          searchable={false}
          onSelectionReconciled={removeDeletedTags}
          onChange={(tagIds) =>
            state.change({
              ...state.draft,
              tagIds,
              untagged: undefined,
              tagMatch: tagIds.length ? (state.draft.tagMatch ?? 'any') : undefined,
            })
          }
        />
        {(state.draft.tagIds?.length ?? 0) >= 2 && (
          <ToggleGroup
            type="single"
            value={state.draft.tagMatch ?? 'any'}
            variant="outline"
            aria-label={t('matchMode')}
            onValueChange={(tagMatch) => {
              if (tagMatch) state.change({ ...state.draft, tagMatch });
            }}
          >
            <ToggleGroupItem value="any">{t('matchAny')}</ToggleGroupItem>
            <ToggleGroupItem value="all">{t('matchAll')}</ToggleGroupItem>
          </ToggleGroup>
        )}
        {removed && <output className="text-sm text-muted-foreground">{t('deletedFilter')}</output>}
      </Field>
      <PersonFilter
        ids={state.draft.personIds ?? []}
        onChange={(personIds) => state.change({ ...state.draft, personIds })}
      />
    </FieldGroup>
  );
}

function FilterFields({
  state,
  id,
  options,
  albumId,
}: {
  state: FilterState;
  id: string;
  options: ReturnType<typeof usePhotoFilterOptions>;
  albumId?: string;
}) {
  const t = useTranslations();
  const cameras = options.data?.cameras ?? [];
  const makes = state.draft.cameraMake ?? [];
  const cameraChoices = {
    cameraMake: cameras.map((camera) => camera.make),
    cameraModel: modelsForCameraMakes(cameras, makes),
  };
  return (
    <div className="flex flex-col gap-3">
      {filterGroups.map((group, index) => {
        const changed = isPhotoFilterGroupActive(state.draft, group);
        const groupLabel = t(`photoFilters.groups.${group.name}`);
        return (
          <Collapsible
            key={group.name}
            defaultOpen={changed || (!state.count && group.name === 'attributes')}
          >
            <div className="flex flex-wrap items-center justify-end gap-1">
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  className="group min-w-0 flex-auto justify-between rounded-full"
                >
                  <span>{groupLabel}</span>
                  <ChevronDown
                    data-icon="inline-end"
                    className="transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                  />
                </Button>
              </CollapsibleTrigger>
              {changed && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  aria-label={t('photoFilters.resetGroup', { name: groupLabel })}
                  onClick={() => state.resetGroup(group)}
                >
                  <RotateCcw data-icon="inline-start" />
                  {t('reset')}
                </Button>
              )}
            </div>
            <CollapsibleContent>
              <div className="px-3 pt-3 text-sm [&_:is(button,input[type=date],label,p,output,[role=alert])]:text-(length:--text-sm) [&_label:not([data-invalid=true]_*)]:text-muted-foreground">
                {group.name === 'attributes' ? (
                  <AttributeFilters state={state} albumId={albumId} />
                ) : (
                  <FieldGroup className="gap-4">
                    {group.name === 'camera' &&
                      (options.isError ? (
                        <ErrorNotice
                          error={options.error}
                          busy={options.isFetching}
                          retry={() => void options.refetch()}
                        />
                      ) : options.isPending ? (
                        <InlineLoading compact />
                      ) : null)}
                    {group.fields.map((field) => {
                      if (field.label === 'cameraModel' && !makes.length) return null;
                      const label =
                        field.label === 'timelineAt'
                          ? t(field.label)
                          : t(`photoFilters.fields.${field.label}`);
                      const invalid = field.keys.some((key) => state.errors.includes(key));
                      const firstId = `${id}-${field.keys[0]}`;
                      return (
                        <Field
                          key={field.label}
                          data-invalid={invalid}
                          aria-labelledby={field.type === 'range' ? `${firstId}-label` : undefined}
                          className={cn(
                            'min-w-0',
                            field.label === 'orientation' && '*:data-[slot=toggle-group]:w-fit',
                            field.type === 'range' && field.label !== 'iso' && 'mt-3',
                          )}
                        >
                          {field.type !== 'range' && (
                            <FieldLabel
                              id={`${firstId}-label`}
                              htmlFor={
                                field.type === 'date' || field.type === 'search'
                                  ? firstId
                                  : undefined
                              }
                            >
                              {label}
                            </FieldLabel>
                          )}
                          {field.type === 'search' ? (
                            <>
                              <Input
                                id={firstId}
                                type="search"
                                placeholder={t('photoFilters.regionPlaceholder')}
                                maxLength={PHOTO_SEARCH_MAX_LENGTH}
                                value={state.draft.region ?? ''}
                                onChange={(event) =>
                                  state.change({
                                    ...state.draft,
                                    region: event.target.value.trimStart(),
                                  })
                                }
                              />
                              <FieldDescription>{t('photoFilters.regionHint')}</FieldDescription>
                            </>
                          ) : field.type === 'range' ? (
                            <ExposureRange
                              field={field}
                              state={state}
                              options={options}
                              id={firstId}
                            />
                          ) : field.type === 'multiple' ? (
                            <>
                              <ToggleGroup
                                type="multiple"
                                variant="outline"
                                aria-labelledby={`${firstId}-label`}
                                spacing={field.label === 'orientation' ? 0 : 2}
                                className={cn(
                                  field.label !== 'orientation' && 'w-full flex-wrap justify-start',
                                )}
                                value={state.draft[field.keys[0]] ?? []}
                                onValueChange={(value) => {
                                  if (field.label === 'cameraMake') {
                                    const models = modelsForCameraMakes(cameras, value);
                                    state.change({
                                      ...state.draft,
                                      cameraMake: value,
                                      cameraModel: state.draft.cameraModel?.filter((model) =>
                                        models.includes(model),
                                      ),
                                    });
                                    return;
                                  }
                                  state.change({
                                    ...state.draft,
                                    [field.keys[0]]: value,
                                  });
                                }}
                              >
                                {(field.label === 'orientation'
                                  ? [
                                      {
                                        value: 'landscape',
                                        label: t('photoFilters.options.landscape'),
                                      },
                                      {
                                        value: 'portrait',
                                        label: t('photoFilters.options.portrait'),
                                      },
                                      { value: 'square', label: t('photoFilters.options.square') },
                                    ]
                                  : cameraChoices[field.label].map((value) => ({
                                      value,
                                      label: value,
                                    }))
                                ).map((option) => (
                                  <ToggleGroupItem
                                    key={option.value}
                                    value={option.value}
                                    className={cn(
                                      field.label !== 'orientation' &&
                                        'h-auto min-h-9 max-w-full wrap-break-word whitespace-normal',
                                    )}
                                  >
                                    {option.label}
                                  </ToggleGroupItem>
                                ))}
                              </ToggleGroup>
                              {field.label !== 'orientation' &&
                                options.isSuccess &&
                                !cameraChoices[field.label].length && (
                                  <FieldDescription>{t('photoFilters.noOptions')}</FieldDescription>
                                )}
                            </>
                          ) : (
                            <div className="grid min-w-0 grid-cols-1 gap-2 @min-[15rem]/field-group:grid-cols-2">
                              {field.keys.map((key, index) => (
                                <Field key={key} className="min-w-0 gap-1">
                                  <FieldLabel htmlFor={`${id}-${key}`}>
                                    {t(index === 0 ? 'photoFilters.from' : 'photoFilters.to')}
                                  </FieldLabel>
                                  <Input
                                    id={`${id}-${key}`}
                                    aria-label={`${label} ${t(index === 0 ? 'photoFilters.from' : 'photoFilters.to')}`}
                                    aria-invalid={invalid}
                                    aria-describedby={invalid ? `${firstId}-error` : undefined}
                                    type={field.type}
                                    className="min-w-0 px-2"
                                    placeholder={t(
                                      index === 0 ? 'photoFilters.from' : 'photoFilters.to',
                                    )}
                                    value={state.draft[key] ?? ''}
                                    onChange={(event) =>
                                      state.change({ ...state.draft, [key]: event.target.value })
                                    }
                                  />
                                </Field>
                              ))}
                            </div>
                          )}
                          {invalid && (
                            <FieldError id={`${firstId}-error`}>
                              {t('photoFilters.invalidRange')}
                            </FieldError>
                          )}
                        </Field>
                      );
                    })}
                  </FieldGroup>
                )}
              </div>
            </CollapsibleContent>
            {index < filterGroups.length - 1 && <Separator className="mt-3" />}
          </Collapsible>
        );
      })}
    </div>
  );
}

export function usePhotoFilterControls({
  open,
  count,
  onToggle,
  reset,
}: {
  open: boolean;
  count: number;
  onToggle: () => void;
  reset: () => void;
}) {
  const t = useTranslations();
  const filterId = useId();
  const { ref: filterTriggerRef, ...shortcut } = useButtonShortcut('gallery', 'f');
  const resetShortcut = useShortcut(
    'gallery',
    'r',
    () => {
      reset();
      return true;
    },
    () => count > 0,
  );
  const filterButton = (
    <IconButton
      ref={filterTriggerRef}
      {...shortcut}
      label={count ? t('photoFilters.active', { count }) : t('filter')}
      variant={open ? 'secondary' : 'ghost'}
      className={cn(count > 0 && 'w-auto gap-2 px-3')}
      aria-pressed={open}
      aria-expanded={open}
      aria-controls={open ? filterId : undefined}
      onClick={onToggle}
    >
      <ListFilter />
      {count > 0 && (
        <span className="text-xs tabular-nums" aria-hidden="true">
          {count}
        </span>
      )}
    </IconButton>
  );
  return { filterButton, filterId, filterTriggerRef, resetShortcut };
}

export function PhotoFilterPanel({
  children,
  albumId,
  open,
  desktop,
  onClose,
  trigger,
  id,
  state,
  total,
  failed,
}: {
  children?: React.ReactNode;
  albumId?: string;
  open: boolean;
  desktop: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
  id: string;
  state: FilterState;
  total?: number;
  failed: boolean;
}) {
  const t = useTranslations();
  const options = usePhotoFilterOptions(albumId, open);
  const viewerActive = useAppStore((store) => store.viewerActive);
  return (
    <ResponsiveSidePanel
      open={open}
      desktop={desktop}
      onClose={onClose}
      trigger={trigger}
      id={id}
      title={t('filter')}
      description={t('photoFilters.hint')}
      inactive={viewerActive}
      slot="photo-filter-panel"
      status={
        <output aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          {state.errors.length ? (
            t('photoFilters.invalidHint')
          ) : failed ? (
            t('error')
          ) : total === undefined ? (
            <InlineLoading compact />
          ) : (
            t('photoFilters.matches', { count: total })
          )}
        </output>
      }
      footer={
        state.count > 0 && (
          <Button variant="ghost" className="w-full rounded-full" onClick={state.reset}>
            <RotateCcw data-icon="inline-start" />
            {t('photoFilters.resetAll')}
          </Button>
        )
      }
    >
      {children}
      <FilterFields state={state} id={id} options={options} albumId={albumId} />
    </ResponsiveSidePanel>
  );
}
