import { Images, ScanSearch, Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { SearchQuery, SearchSubmission } from '@/lib/photo-search';
import type { SearchCollection } from '@/lib/store';
import type { PhotoSuggestionsDto } from '@day-r/dto';

import { FaceAvatar } from '../people/face-avatar';
import { Button } from '../ui/button';

export default function SearchSuggestions({
  term,
  enabled,
  filename,
  place,
  data,
  finish,
  openCollection,
}: {
  term: string;
  enabled: boolean;
  filename: boolean;
  place: SearchQuery['place'];
  data: PhotoSuggestionsDto | undefined;
  finish: (query: SearchSubmission) => void;
  openCollection: (item: SearchCollection) => void;
}) {
  const t = useTranslations('photoSearch');
  const common = useTranslations();
  return (
    <>
      {enabled && !filename && (
        <Button
          type="button"
          data-search-option
          variant="ghost"
          className="justify-start rounded-full"
          onClick={() => finish({ q: term })}
        >
          <Tag data-icon="inline-start" />
          <span className="min-w-0 truncate">{t('keywordOnly', { term })}</span>
        </Button>
      )}
      {enabled && (
        <Button
          type="button"
          data-search-option
          variant="ghost"
          className="justify-start rounded-full"
          onClick={() => finish({ q: term, mode: 'semantic', place })}
        >
          <ScanSearch data-icon="inline-start" />
          <span className="min-w-0 truncate">{t('semanticSearchFor', { term })}</span>
        </Button>
      )}
      {data?.people?.map(({ personId, name, cover }) => (
        <Button
          type="button"
          key={personId}
          data-search-option
          variant="ghost"
          className="justify-start rounded-full"
          onClick={() => openCollection({ kind: 'person', id: personId, name })}
        >
          <FaceAvatar face={cover} className="size-7" />
          <span className="min-w-0 truncate">{name ?? common('people.unnamed')}</span>
          <span className="ms-auto text-xs text-muted-foreground">{common('people.title')}</span>
        </Button>
      ))}
      {data?.tags.map(({ tagId, name }) => (
        <Button
          type="button"
          key={tagId}
          data-search-option
          variant="ghost"
          className="justify-start rounded-full"
          onClick={() => openCollection({ kind: 'tag', id: tagId, name })}
        >
          <Tag data-icon="inline-start" />
          <span className="min-w-0 truncate">{name}</span>
          <span className="ms-auto text-xs text-muted-foreground">{t('tag')}</span>
        </Button>
      ))}
      {data?.albums.map(({ albumId, title }) => (
        <Button
          type="button"
          key={albumId}
          data-search-option
          variant="ghost"
          className="justify-start rounded-full"
          onClick={() => openCollection({ kind: 'album', id: albumId, name: title })}
        >
          <Images data-icon="inline-start" />
          <span className="min-w-0 truncate">{title}</span>
          <span className="ms-auto text-xs text-muted-foreground">{common('albums')}</span>
        </Button>
      ))}
    </>
  );
}
