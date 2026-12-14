import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, Ellipsis, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useContext, useId, useRef, useState } from 'react';

import { usePersonAction } from '@/hooks/use-people';
import { api, nextPageOffset } from '@/lib/api';
import { SearchFilterContext } from '@/lib/photo-search';
import { cn } from '@/lib/utils';
import type { FaceDto, PersonAction, PersonDto } from '@day-r/dto';

import { FaceAvatar } from './face-avatar';
import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { ActionButton, PeopleSkeleton } from './loading';
import { PersonPicker } from './person-picker';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';

export function PersonLink({
  face,
  children,
  card = false,
}: {
  face: FaceDto;
  children: React.ReactNode;
  card?: boolean;
}) {
  const context = useContext(SearchFilterContext);
  const href = `/people/${face.personId}`;
  return (
    <Link
      className={cn(
        'rounded-lg',
        card ? 'block' : 'flex min-w-0 items-center gap-2 hover:underline',
      )}
      href={href}
      onNavigate={() => context?.markCollectionEntry(href)}
    >
      {children}
    </Link>
  );
}

type Mode = 'rename' | 'cover' | 'merge' | 'move' | 'hide' | 'restore';

function ChooseFaces({
  personId,
  single,
  selected,
  onChange,
}: {
  personId: string;
  single: boolean;
  selected: FaceDto[];
  onChange: (faces: FaceDto[]) => void;
}) {
  const t = useTranslations('people');
  const query = useInfiniteQuery({
    queryKey: ['people', 'faces', personId],
    queryFn: ({ pageParam, signal }) => api.faces(personId, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: nextPageOffset,
  });
  if (query.isPending) return <PeopleSkeleton />;
  return (
    <div className="max-h-[35dvh] overflow-y-auto overscroll-contain">
      {!query.isFetchNextPageError && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-2 p-1">
        {query.data?.pages
          .flatMap((page) => page.faces)
          .map((face, index) => {
            const checked = selected.some((item) => item.faceId === face.faceId);
            return (
              <button
                type="button"
                key={face.faceId}
                aria-label={t('face', { number: index + 1 })}
                aria-pressed={checked}
                disabled={!single && !checked && selected.length >= 1000}
                className={cn(
                  'relative aspect-square rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  checked && 'ring-2 ring-primary',
                )}
                onClick={() =>
                  onChange(
                    checked
                      ? selected.filter((item) => item.faceId !== face.faceId)
                      : single
                        ? [face]
                        : [...selected, face],
                  )
                }
              >
                <FaceAvatar face={face} className="size-full" />
                {checked && (
                  <Check className="absolute right-0 bottom-0 size-5 rounded-full bg-primary text-primary-foreground" />
                )}
              </button>
            );
          })}
      </div>
      <InfiniteScroll query={query} />
    </div>
  );
}

function PersonEditor({
  face,
  mode,
  fromPhoto,
  onClose,
  trigger,
  onHidden,
  morphFrom,
}: {
  face: FaceDto;
  mode: Mode;
  fromPhoto: boolean;
  onClose: () => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
  onHidden?: () => void;
  morphFrom?: 'shell' | 'toolbar';
}) {
  const t = useTranslations('people');
  const common = useTranslations();
  const id = useId();
  const [name, setName] = useState(face.name ?? '');
  const [selected, setSelected] = useState<FaceDto[]>(fromPhoto ? [face] : []);
  const [picking, setPicking] = useState(mode === 'merge' || (fromPhoto && mode === 'move'));
  const [target, setTarget] = useState<PersonDto | 'new'>();
  const [open, setOpen] = useState(true);
  const refreshRef = useRef<() => void>(undefined);
  const mutation = usePersonAction(face.personId, (refresh) => {
    if (morphFrom === 'shell') refreshRef.current = refresh;
    else refresh();
    setOpen(false);
    if (mode === 'hide') onHidden?.();
  });
  let action: PersonAction | undefined;
  if (mode === 'rename' && name.trim()) action = { action: 'rename', name: name.trim() };
  if (mode === 'hide' || mode === 'restore') action = { action: 'hide', hidden: mode === 'hide' };
  if (mode === 'cover' && selected[0]) action = { action: 'cover', faceId: selected[0].faceId };
  if (mode === 'merge' && target && target !== 'new')
    action = { action: 'merge', targetId: target.personId };
  if (mode === 'move' && target && selected.length)
    action = {
      action: 'move',
      faceIds: selected.map((item) => item.faceId),
      targetId: target === 'new' ? undefined : target.personId,
    };
  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) setOpen(false);
      }}
    >
      <DialogContent
        morphFrom={morphFrom}
        morphResize={mode === 'move' || mode === 'merge'}
        alignToolbar={morphFrom === 'toolbar'}
        className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose();
          trigger.current?.focus();
          refreshRef.current?.();
          refreshRef.current = undefined;
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(mode)}</DialogTitle>
          <DialogDescription>{t(`${mode}Hint`)}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 wrap-anywhere">
          <FaceAvatar face={face} className="size-12" />
          {face.name ?? t('unnamed')}
        </div>
        {mode === 'rename' && (
          <form
            id={id}
            onSubmit={(event) => {
              event.preventDefault();
              if (action && !mutation.isPending) mutation.mutate(action);
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>{t('name')}</FieldLabel>
                <Input
                  id={`${id}-name`}
                  maxLength={64}
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
            </FieldGroup>
          </form>
        )}
        {!fromPhoto && !picking && (mode === 'cover' || mode === 'move') && (
          <ChooseFaces
            personId={face.personId}
            single={mode === 'cover'}
            selected={selected}
            onChange={setSelected}
          />
        )}
        {picking && mode === 'move' && (
          <>
            <p>{t('selected', { count: selected.length })}</p>
            <div className="flex max-h-24 flex-wrap gap-1 overflow-auto">
              {selected.map((item) => (
                <FaceAvatar key={item.faceId} face={item} />
              ))}
            </div>
          </>
        )}
        {picking && !target && (
          <>
            {mode === 'move' && (
              <Button className="rounded-full" variant="outline" onClick={() => setTarget('new')}>
                {t('new')}
              </Button>
            )}
            <PersonPicker exclude={[face.personId]} onPick={setTarget} />
          </>
        )}
        {target && (
          <output className="flex flex-wrap items-center gap-2 wrap-anywhere">
            {target === 'new' ? (
              t('new')
            ) : (
              <>
                <FaceAvatar face={target.cover} className="size-12" />
                {t(mode === 'merge' ? 'keep' : 'destination', {
                  name: target.name ?? t('unnamed'),
                })}
              </>
            )}
          </output>
        )}
        <ErrorNotice error={mutation.error} />
        <DialogFooter className="flex-wrap">
          <Button
            className="rounded-full"
            variant="ghost"
            disabled={mutation.isPending}
            onClick={() => {
              if (target) setTarget(undefined);
              else if (mode === 'move' && !fromPhoto && picking) setPicking(false);
              else setOpen(false);
            }}
          >
            {common(target || (mode === 'move' && !fromPhoto && picking) ? 'back' : 'cancel')}
          </Button>
          {mode === 'move' && !picking ? (
            <Button
              className="rounded-full"
              disabled={!selected.length}
              onClick={() => setPicking(true)}
            >
              {t('destinationPick')}
            </Button>
          ) : (
            <ActionButton
              className="rounded-full"
              busy={mutation.isPending}
              disabled={!action}
              form={mode === 'rename' ? id : undefined}
              type={mode === 'rename' ? 'submit' : 'button'}
              onClick={mode === 'rename' ? undefined : () => action && mutation.mutate(action)}
            >
              {mode === 'rename' ? common('save') : t(mode)}
            </ActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PersonActions({
  face,
  hidden = false,
  fromPhoto = false,
  onHidden,
  morphFrom,
}: {
  face: FaceDto;
  hidden?: boolean;
  fromPhoto?: boolean;
  onHidden?: () => void;
  morphFrom?: 'shell' | 'toolbar';
}) {
  const t = useTranslations('people');
  const common = useTranslations();
  const [mode, setMode] = useState<Mode>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const modes: Mode[] = hidden ? ['restore'] : ['rename', 'cover', 'move', 'merge', 'hide'];
  return (
    <>
      {fromPhoto && !face.name && (
        <IconButton label={t('rename')} onClick={() => setMode('rename')}>
          <Pencil />
        </IconButton>
      )}
      <DropdownMenu modal={morphFrom !== 'toolbar'}>
        <DropdownMenuTrigger asChild>
          <IconButton
            ref={triggerRef}
            className={morphFrom === 'shell' ? 'glass' : undefined}
            label={
              morphFrom === 'toolbar'
                ? common('more')
                : t('manage', { name: face.name ?? t('unnamed') })
            }
          >
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (mode) event.preventDefault();
          }}
        >
          <DropdownMenuGroup>
            {modes.map((option) => (
              <DropdownMenuItem key={option} onSelect={() => setMode(option)}>
                {t(option)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode && (
        <PersonEditor
          morphFrom={morphFrom}
          onHidden={onHidden}
          mode={mode}
          face={face}
          fromPhoto={fromPhoto}
          onClose={() => setMode(undefined)}
          trigger={triggerRef}
        />
      )}
    </>
  );
}

export function PhotoPeople({ faces }: { faces: FaceDto[] }) {
  const t = useTranslations('people');
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs text-muted-foreground">{t('title')}</h3>
      {faces.map((face) => (
        <div key={face.faceId} className="flex items-center justify-between gap-2">
          <PersonLink face={face}>
            <FaceAvatar face={face} />
            <span className="truncate">{face.name ?? t('unnamed')}</span>
          </PersonLink>
          <div className="flex items-center">
            <PersonActions face={face} fromPhoto />
          </div>
        </div>
      ))}
    </section>
  );
}
