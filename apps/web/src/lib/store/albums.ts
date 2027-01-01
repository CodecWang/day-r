import type { AlbumListQuery } from '@day-r/dto';

import type { AppSlice } from '../store';

export const ALBUM_PICKER_PHOTO_SIZE = 160;
export const defaultAlbumGrouping = 'year';

export type AlbumSlice = {
  albumGroupBy: AlbumListQuery['groupBy'];
  collapsedAlbumYears: string[];
  albumSlides: Record<string, { albumId: string; firstId: string }>;
  setAlbumSlide: (group: string, albumId: string, firstId: string) => void;
};

export const createAlbumSlice: AppSlice<AlbumSlice> = (set) => ({
  albumGroupBy: defaultAlbumGrouping,
  collapsedAlbumYears: [],
  albumSlides: {},
  setAlbumSlide: (group, albumId, firstId) =>
    set(({ albumSlides }) => ({
      albumSlides: { ...albumSlides, [group]: { albumId, firstId } },
    })),
});
