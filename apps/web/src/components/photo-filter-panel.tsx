'use client';

import type { RefObject } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  filterGroups,
  isPhotoFilterGroupActive,
  modelsForCameraMakes,
  type usePhotoFilters,
} from '@/hooks/use-photo-filters';
import { useAppStore } from '@/lib/store';
import { usePhotoFilterOptions } from '@/hooks/use-library';
import { cn } from '@/lib/utils';
import { IconButton } from './icon-button';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Separator } from './ui/separator';
import { ResponsiveSidePanel } from './responsive-side-panel';

type FilterState = ReturnType<typeof usePhotoFilters>;

function FilterFields({ state, id, options }: {
  state: FilterState;
  id: string;
  options: ReturnType<typeof usePhotoFilterOptions>;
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
      {filterGroups.map((group) => {
        const changed = isPhotoFilterGroupActive(state.draft, group);
        const groupLabel = t(`photoFilters.groups.${group.name}`);
        return (
          <Collapsible key={group.name} defaultOpen>
            <div className="flex items-center gap-1">
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  className="group min-w-0 flex-1 justify-between rounded-full"
                >
                  {groupLabel}
                  <ChevronDown
                    data-icon="inline-end"
                    className="group-data-[state=open]:rotate-180"
                  />
                </Button>
              </CollapsibleTrigger>
              {changed && (
                <IconButton
                  label={t('photoFilters.resetGroup', { name: groupLabel })}
                  size="icon-sm"
                  onClick={() => state.resetGroup(group)}
                >
                  <RotateCcw />
                </IconButton>
              )}
            </div>
            <CollapsibleContent className="px-1 pb-3 pt-2">
              <FieldGroup className="gap-4">
                {group.name === 'camera' && (
                  options.isError ? (
                    <div role="alert" className="flex items-center justify-between gap-2">
                      {t('error')}
                      <Button variant="outline" size="sm" disabled={options.isFetching} onClick={() => options.refetch()}>
                        {t('retry')}
                      </Button>
                    </div>
                  ) : options.isPending ? (
                    <output className="text-sm text-muted-foreground">{t('loading')}</output>
                  ) : null
                )}
                {group.fields.map((field) => {
                  if (field.label === 'cameraModel' && !makes.length) return null;
                  const label =
                    field.label === 'birthTime'
                      ? t(field.label)
                      : t(`photoFilters.fields.${field.label}`);
                  const invalid = field.keys.some((key) => state.errors.includes(key));
                  const firstId = `${id}-${field.keys[0]}`;
                  return (
                    <Field
                      key={field.label}
                      data-invalid={invalid}
                      className={cn(field.label === 'orientation' && '[&>[data-slot=toggle-group]]:w-fit')}
                    >
                      <FieldLabel
                        id={`${firstId}-label`}
                        htmlFor={field.type === 'multiple' ? undefined : firstId}
                      >
                        {label}
                      </FieldLabel>
                      {field.type === 'multiple' ? (
                        <>
                          <ToggleGroup
                            type="multiple"
                            variant="outline"
                            aria-labelledby={`${firstId}-label`}
                            spacing={field.label === 'orientation' ? 0 : 2}
                            className={cn(field.label !== 'orientation' && 'w-full flex-wrap justify-start')}
                            value={state.draft[field.keys[0]] ?? []}
                            onValueChange={(value) => {
                              if (field.label === 'cameraMake') {
                                const models = modelsForCameraMakes(cameras, value);
                                state.change({
                                  ...state.draft,
                                  cameraMake: value,
                                  cameraModel: state.draft.cameraModel?.filter((model) => models.includes(model)),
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
                                  { value: 'landscape', label: t('photoFilters.options.landscape') },
                                  { value: 'portrait', label: t('photoFilters.options.portrait') },
                                  { value: 'square', label: t('photoFilters.options.square') },
                                ]
                              : cameraChoices[field.label].map((value) => ({ value, label: value }))
                            ).map((option) => (
                              <ToggleGroupItem
                                key={option.value}
                                value={option.value}
                                className={cn(field.label !== 'orientation' && 'h-auto min-h-9 max-w-full whitespace-normal break-words')}
                              >
                                {option.label}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>
                          {field.label !== 'orientation' && options.isSuccess && !cameraChoices[field.label].length && (
                            <FieldDescription>{t('photoFilters.noOptions')}</FieldDescription>
                          )}
                        </>
                      ) : (
                        <div className="grid min-w-0 grid-cols-2 gap-2">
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
                                {...(field.type === 'number' && { min: 1, max: 32767, step: 1 })}
                                placeholder={t(index === 0 ? 'photoFilters.from' : 'photoFilters.to')}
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
            </CollapsibleContent>
            <Separator />
          </Collapsible>
        );
      })}
    </div>
  );
}

export function PhotoFilterPanel({
  albumId,
  open,
  desktop,
  onClose,
  trigger,
  id,
  state,
  total,
  busy,
  failed,
}: {
  albumId?: string;
  open: boolean;
  desktop: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
  id: string;
  state: FilterState;
  total?: number;
  busy: boolean;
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
        <output aria-live="polite" className="text-sm tabular-nums text-muted-foreground">
          {state.errors.length
            ? t('photoFilters.invalidHint')
            : failed
              ? t('error')
              : busy || total === undefined
                ? t('loading')
                : t('photoFilters.matches', { count: total })}
        </output>
      }
      footer={
        <Button
          variant="outline"
          className="w-full rounded-full"
          disabled={state.count === 0}
          onClick={state.reset}
        >
          <RotateCcw data-icon="inline-start" />
          {t('photoFilters.resetAll')}
        </Button>
      }
    >
      <FilterFields state={state} id={id} options={options} />
    </ResponsiveSidePanel>
  );
}
