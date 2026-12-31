import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { useFaceSettings, usePeople, usePerson } from '@/hooks/use-people';
import { cn } from '@/lib/utils';
import type { PersonDto } from '@day-r/dto';

import { EmptyText, ErrorNotice } from '../feedback';
import { InfiniteScroll } from '../infinite-scroll';
import { InlineLoading } from '../loading';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Field, FieldGroup, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { FaceAvatar } from './face-avatar';

export function PersonPicker({
  exclude,
  onPick,
  reserveResults = false,
}: {
  exclude: string[];
  onPick: (person: PersonDto) => void;
  reserveResults?: boolean;
}) {
  const t = useTranslations('people');
  const [term, setTerm] = useState('');
  const id = useId();
  const query = usePeople('all', term.trim());
  const candidates = query.data?.pages
    .flatMap((page) => page.people)
    .filter((person) => !person.hidden && !exclude.includes(person.personId));
  return (
    <FieldGroup className="min-w-0 gap-3">
      <Field>
        <FieldLabel htmlFor={id}>{t('find')}</FieldLabel>
        <Input
          id={id}
          type="search"
          value={term}
          maxLength={64}
          onChange={(event) => setTerm(event.target.value)}
        />
      </Field>
      <div
        className={cn(
          'flex flex-col gap-1 overflow-y-auto overscroll-contain',
          reserveResults ? 'h-[35dvh]' : 'max-h-[35dvh]',
        )}
      >
        {query.isPending && <InlineLoading />}
        {!query.isFetchNextPageError && (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        )}
        {query.isSuccess && !query.hasNextPage && !candidates?.length && (
          <EmptyText>{t('empty')}</EmptyText>
        )}
        {candidates?.map((person) => (
          <Button
            key={person.personId}
            type="button"
            variant="ghost"
            className="h-auto min-w-0 justify-start rounded-full"
            onClick={() => onPick(person)}
          >
            <FaceAvatar face={person.cover} />
            <span className="truncate">{person.name ?? t('unnamed')}</span>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {person.count}
            </span>
          </Button>
        ))}
        <InfiniteScroll query={query} />
      </div>
    </FieldGroup>
  );
}

function SelectedPerson({ id, onRemove }: { id: string; onRemove: () => void }) {
  const t = useTranslations('people');
  const person = usePerson(id);
  const name = person.data
    ? (person.data.name ?? t('unnamed'))
    : t(person.isPending ? 'title' : 'missing');
  return (
    <Button
      type="button"
      variant="secondary"
      className="max-w-full rounded-full"
      onClick={onRemove}
      aria-label={t('remove', { name })}
    >
      {person.data && <FaceAvatar face={person.data.cover} className="size-7" />}
      <span className="truncate">{name}</span>
      <X data-icon="inline-end" />
    </Button>
  );
}

type Selection = { ids: string[]; onChange: (ids: string[]) => void };

export function SelectedPeople({ ids, onChange }: Selection) {
  return (
    <div className="flex flex-wrap gap-2">
      {[...new Set(ids)].map((id) => (
        <SelectedPerson
          key={id}
          id={id}
          onRemove={() => onChange(ids.filter((item) => id !== item))}
        />
      ))}
    </div>
  );
}

export function PersonFilter({ ids, onChange }: Selection) {
  const t = useTranslations('people');
  const [open, setOpen] = useState(false);
  const settings = useFaceSettings();
  if (!settings.data?.enabled) return null;
  return (
    <Field>
      <FieldLabel>{t('title')}</FieldLabel>
      {!!ids.length && <SelectedPeople ids={ids} onChange={onChange} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" className="w-fit rounded-full" disabled={ids.length >= 100}>
            {t('add')}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh] overflow-y-auto" morphFrom="shell">
          <DialogHeader>
            <DialogTitle>{t('add')}</DialogTitle>
            <DialogDescription>{t('matchAny')}</DialogDescription>
          </DialogHeader>
          <PersonPicker
            reserveResults
            exclude={ids}
            onPick={({ personId }) => {
              onChange([...ids, personId]);
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </Field>
  );
}
