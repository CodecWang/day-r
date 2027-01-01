'use client';

import { useQuery } from '@tanstack/react-query';
import { Ellipsis, Heart, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Suspense } from 'react';

import { BrowseLink } from '@/components/browse-link';
import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { IconButton } from '@/components/icon-button';
import { PhotoGridSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getTrashCount } from '@/lib/api/trash';

function TrashMenuItem() {
  const t = useTranslations('trash');
  const format = useFormatter();
  const trash = useQuery({
    queryKey: ['trash', 'count'],
    queryFn: ({ signal }) => getTrashCount(signal),
    staleTime: 0,
  });
  return (
    <DropdownMenuItem asChild>
      <BrowseLink href="/trash" returnKey="photos-more" prefetch={false}>
        <Trash2 />
        {t('title')}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {trash.isError
            ? t('countUnavailable')
            : trash.data?.count
              ? format.number(trash.data.count)
              : null}
        </span>
      </BrowseLink>
    </DropdownMenuItem>
  );
}

export default function PhotosPage() {
  const t = useTranslations();
  const { user } = useSession();
  return (
    <Suspense fallback={<PhotoGridSkeleton />}>
      <PhotoGallery
        actions={(selectionItem) => (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <IconButton label={t('more')} data-return-key="photos-more">
                <Ellipsis />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              {selectionItem}
              <DropdownMenuGroup>
                <DropdownMenuItem asChild>
                  <BrowseLink href="/favorites" returnKey="photos-more">
                    <Heart />
                    {t('favorites.title')}
                  </BrowseLink>
                </DropdownMenuItem>
                {user.role !== 'VIEWER' && <TrashMenuItem />}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />
    </Suspense>
  );
}
