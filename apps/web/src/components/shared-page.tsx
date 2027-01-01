'use client';

import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { ApiError, request } from '@/lib/api/client';
import { sharedGallerySchema } from '@day-r/dto';

import { EmptyState, ErrorState, MediaError } from './feedback';
import { InlineLoading, PhotoGridSkeleton } from './loading';
import { PageHeader } from './page-header';
import { Button } from './ui/button';

type Gallery = ReturnType<typeof sharedGallerySchema.parse> & { path: string };

// Keep the bearer token out of request URLs, query caches and rendered markup.
function readOptions(path: string, signal: AbortSignal): RequestInit {
  return {
    signal,
    cache: 'no-store',
    redirect: 'error',
    ...(path.startsWith('/public/') && {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', 'X-DayR-Request': '1' },
      body: JSON.stringify({ token: location.hash.slice(1) }),
    }),
  };
}

function Preview({ path, label }: { path: string; label: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void fetch(`/api/v1${path}`, readOptions(path, signal))
          .then(async (response) => {
            if (!response.ok) throw new Error('Preview unavailable');
            const blob = await response.blob();
            if (signal.aborted) return;
            url = URL.createObjectURL(blob);
            setSource(url);
          })
          .catch(() => {
            if (!signal.aborted) setFailed(true);
          });
      },
      { rootMargin: '300px' },
    );
    if (frameRef.current) observer.observe(frameRef.current);
    return () => {
      observer.disconnect();
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, path]);

  return (
    <div
      ref={frameRef}
      className="relative flex aspect-square items-center justify-center bg-muted"
    >
      {failed ? (
        <MediaError
          thumbnail
          retry={() => {
            setFailed(false);
            setSource(undefined);
            setAttempt(attempt + 1);
          }}
        />
      ) : source ? (
        <Image
          fill
          unoptimized
          src={source}
          alt={label}
          className="size-full object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <InlineLoading compact />
      )}
    </div>
  );
}

export function SharedPage() {
  const t = useTranslations();
  const [gallery, setGallery] = useState<Gallery>();
  const [error, setError] = useState<Error>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const refresh = () => {
      setGallery(undefined);
      setError(undefined);
      setAttempt((value) => value + 1);
    };
    window.addEventListener('hashchange', refresh);
    const id = new URLSearchParams(location.search).get('id');
    const path =
      !location.hash && id && /^[a-f0-9-]{36}$/i.test(id) ? `/shared/${id}` : '/public/shared';
    void request(path, sharedGallerySchema, readOptions(path, signal))
      .then((result) => {
        if (!signal.aborted) setGallery({ ...result, path });
      })
      .catch((cause: Error) => {
        if (!signal.aborted) setError(cause);
      });
    return () => {
      controller.abort();
      window.removeEventListener('hashchange', refresh);
    };
  }, [attempt]);

  if (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
      return (
        <EmptyState
          illustration="broken-link"
          title={t('shares.unavailable')}
          description={t('shares.unavailableHint')}
        >
          <Button asChild className="rounded-full">
            <Link href="/albums">{t('albums')}</Link>
          </Button>
        </EmptyState>
      );
    }
    return (
      <ErrorState
        error={error}
        retry={() => {
          setError(undefined);
          setAttempt(attempt + 1);
        }}
      />
    );
  }
  if (!gallery) return <PhotoGridSkeleton fixedSquareSize={360} />;
  return (
    <main>
      <PageHeader
        title={gallery.title}
        subtitle={t('photoCount', { count: gallery.photos.length })}
        backHref={gallery.path === '/public/shared' ? undefined : '/albums'}
      />
      {gallery.photos.length === 0 ? (
        <EmptyState illustration="albums" title={t('shares.empty')} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-2 p-2">
          {gallery.photos.map((id, index) => (
            <Preview
              key={id}
              path={`${gallery.path}/${id}/preview`}
              label={t('previewPhotoLabel', { id: index + 1 })}
            />
          ))}
        </div>
      )}
    </main>
  );
}
