'use client';

import { ImagePlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';

import { IconButton } from '../icon-button';
import { Button } from '../ui/button';
import type { MorphOrigin } from '../ui/morph-origin';

const AlbumPhotoPicker = dynamic(() => import('./album-photo-picker'), { ssr: false });

export function AddPhotosDialog({
  albumId,
  albumTitle,
  compact = false,
  morphFrom = 'toolbar',
}: {
  albumId: string;
  albumTitle: string;
  compact?: boolean;
  morphFrom?: MorphOrigin;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {compact ? (
        <IconButton
          ref={triggerRef}
          label={t('addPhotos')}
          className="sm:@min-[38rem]/header:w-auto sm:@min-[38rem]/header:gap-2 sm:@min-[38rem]/header:px-3"
          onClick={() => setOpen(true)}
        >
          <ImagePlus />
          <span className="hidden sm:@min-[38rem]/header:inline">{t('addPhotosAction')}</span>
        </IconButton>
      ) : (
        <Button ref={triggerRef} className="rounded-full" onClick={() => setOpen(true)}>
          <ImagePlus data-icon="inline-start" />
          {t('addPhotos')}
        </Button>
      )}
      {open && (
        <AlbumPhotoPicker
          albumId={albumId}
          albumTitle={albumTitle}
          morphFrom={morphFrom}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
