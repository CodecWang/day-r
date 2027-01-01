import type { AlbumGroupDto, PaginationDto, PhotoGroupDto, PhotoListDto } from '@day-r/dto';

export const PAGE_SIZE = 10;

export type PhotoPage = { skip: number; cursor?: string; total?: number };

export function counted<T extends PhotoListDto>(page: T, previousTotal?: number) {
  const total = page.total ?? previousTotal;
  if (total === undefined) throw new Error('Missing initial photo count');
  return { ...page, total };
}

export function nextPhotoPage(page: PhotoListDto & { total: number }): PhotoPage | undefined {
  if (page.nextCursor === null) return;
  if (page.nextCursor)
    return { skip: page.skip + page.take, cursor: page.nextCursor, total: page.total };
  const skip = nextPageOffset(page);
  return skip === undefined ? undefined : { skip };
}

export function nextPageOffset({ skip, take, total }: PaginationDto): number | undefined {
  const next = skip + take;
  return next < total ? next : undefined;
}

// Each page is grouped independently. Keep the first occurrence of an ID across all groups.
function mergeGroups<Group extends { title: string }, Item>(
  pages: Group[][],
  itemsOf: (group: Group) => Item[],
  idOf: (item: Item) => string,
) {
  const groups = new Map<string, Item[]>();
  const seen = new Set<string>();
  for (const page of pages) {
    for (const group of page) {
      const items = groups.get(group.title) ?? [];
      groups.set(group.title, items);
      for (const item of itemsOf(group)) {
        const id = idOf(item);
        if (seen.has(id)) continue;
        seen.add(id);
        items.push(item);
      }
    }
  }
  return groups;
}

export function mergePhotoPages(pages: PhotoGroupDto[][]): PhotoGroupDto[] {
  const groups = mergeGroups(
    pages,
    (group) => group.photos,
    (photo) => photo.photoId,
  );
  return Array.from(groups, ([title, photos]) => ({ title, photos }));
}

export function mergeAlbumPages(pages: AlbumGroupDto[][]): AlbumGroupDto[] {
  const groups = mergeGroups(
    pages,
    (group) => group.albums,
    (album) => album.albumId,
  );
  return Array.from(groups, ([title, albums]) => ({ title, albums }));
}
