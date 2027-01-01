'use client';

import { useQuery } from '@tanstack/react-query';
import { Copy, Link2, UserPlus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';

import { ApiError, request } from '@/lib/api/client';
import {
  type AlbumDto,
  type ShareCreate,
  shareCreatedSchema,
  shareListSchema,
  sharedAlbumsSchema,
} from '@day-r/dto';

import { EmptyText, ErrorNotice } from '../feedback';
import { SelectField } from '../form-controls';
import { ActionButton, InlineLoading } from '../loading';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import type { MorphOrigin } from '../ui/morph-origin';
import { Separator } from '../ui/separator';

export function SharedAlbums() {
  const t = useTranslations('shares');
  const query = useQuery({
    queryKey: ['receivedShares'],
    queryFn: () => request('/shared', sharedAlbumsSchema),
  });
  if (query.error) return <ErrorNotice error={query.error} retry={() => void query.refetch()} />;
  if (!query.data?.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">{t('received')}</h2>
      <div className="flex flex-wrap gap-2">
        {query.data.map(({ title, id }) => (
          <Button asChild key={id} variant="outline" className="max-w-full rounded-full">
            <Link href={`/shared?id=${id}`} prefetch={false}>
              <span className="truncate">{title}</span>
            </Link>
          </Button>
        ))}
      </div>
    </section>
  );
}

export function ShareDialog({
  album,
  morphFrom,
  onClose,
}: {
  album: AlbumDto;
  morphFrom: MorphOrigin;
  onClose: () => void;
}) {
  const t = useTranslations('shares');
  const format = useFormatter();
  const inputId = useId();
  const usernameRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState('');
  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState<string>();
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<string>();
  const [link, setLink] = useState<{ id: string; url: string }>();
  const [copied, setCopied] = useState(false);
  const path = `/albums/${album.albumId}/shares`;
  const query = useQuery({
    queryKey: ['albumShares', album.albumId],
    queryFn: () => request(path, shareListSchema),
    gcTime: 0,
  });

  async function change(action: ShareCreate | string) {
    if (busy) return;
    setBusy(typeof action === 'string' ? action : 'username' in action ? 'grant' : 'create');
    setError(undefined);
    try {
      if (typeof action === 'string') {
        await request(`${path}/${action}`, { parse: () => undefined }, { method: 'DELETE' });
        if (link?.id === action) setLink(undefined);
      } else {
        const { id, token } = await request(path, shareCreatedSchema, {
          method: 'POST',
          body: JSON.stringify(action),
        });
        if (token) {
          setCopied(false);
          setLink({ id, url: `${location.origin}/shared#${token}` });
        } else setUsername('');
      }
      await query.refetch();
    } catch (cause) {
      if (
        typeof action !== 'string' &&
        'username' in action &&
        cause instanceof ApiError &&
        [400, 409].includes(cause.status)
      ) {
        setInvalid(t(cause.status === 409 ? 'duplicate' : 'invalid'));
        usernameRef.current?.focus();
      } else setError(t('failed'));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Dialog defaultOpen dismissDisabled={!!busy}>
      <DialogContent
        morphFrom={morphFrom}
        alignToolbar={morphFrom === 'toolbar'}
        morphResize
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('manage')}</DialogTitle>
          <DialogDescription>{t('description', { title: album.title })}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalid) void change({ username });
          }}
        >
          <FieldGroup>
            <Field data-invalid={!!invalid}>
              <FieldLabel htmlFor={inputId}>{t('username')}</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={inputId}
                  ref={usernameRef}
                  autoComplete="off"
                  required
                  readOnly={!!busy}
                  aria-invalid={!!invalid}
                  aria-describedby={invalid ? `${inputId}-error` : undefined}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    setInvalid(undefined);
                  }}
                />
                <ActionButton
                  className="rounded-full"
                  icon={UserPlus}
                  busy={busy === 'grant'}
                  disabled={!!busy || !!invalid}
                >
                  {t('grant')}
                </ActionButton>
              </div>
              <FieldError id={`${inputId}-error`}>{invalid}</FieldError>
            </Field>
          </FieldGroup>
        </form>
        <Separator />
        <div className="flex flex-col gap-3">
          <SelectField
            label={t('expiry')}
            disabled={!!busy}
            value={days}
            onValueChange={setDays}
            options={[1, 7, 30].map((count) => ({
              value: String(count),
              label: t('days', { count }),
            }))}
          />
          <ActionButton
            variant="outline"
            className="rounded-full"
            icon={Link2}
            disabled={!!busy}
            busy={busy === 'create'}
            onClick={() => void change({ days: Number(days) })}
          >
            {t('create')}
          </ActionButton>
          {link && (
            <Field>
              <FieldLabel htmlFor={`${inputId}-link`}>{t('once')}</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={`${inputId}-link`}
                  value={link.url}
                  readOnly
                  onFocus={(event) => event.target.select()}
                />
                <Button
                  className="rounded-full"
                  variant="outline"
                  disabled={!!busy}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link.url);
                      setError(undefined);
                      setCopied(true);
                    } catch {
                      setError(t('manual'));
                    }
                  }}
                >
                  <Copy data-icon="inline-start" />
                  {t(copied ? 'copied' : 'copy')}
                </Button>
              </div>
            </Field>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        <Separator />
        {query.isPending && <InlineLoading />}
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        {query.data?.length === 0 && <EmptyText>{t('none')}</EmptyText>}
        {query.data?.map(({ username, id, expiresAt, createdAt }) => (
          <div key={id} className="flex items-center justify-between gap-2">
            <div className="min-w-0 text-sm wrap-anywhere">
              {username ?? t('link')}
              <p className="text-xs text-muted-foreground">
                {t(expiresAt ? 'expires' : 'granted', {
                  date: format.dateTime(new Date(expiresAt ?? createdAt), {
                    dateStyle: 'short',
                    timeStyle: 'medium',
                  }),
                })}
              </p>
            </div>
            <ActionButton
              size="sm"
              variant="outline"
              className="rounded-full"
              busy={busy === id}
              disabled={!!busy}
              onClick={() => void change(id)}
            >
              {t('revoke')}
            </ActionButton>
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
