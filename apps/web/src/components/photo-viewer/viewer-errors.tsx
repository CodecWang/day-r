import { useTranslations } from 'next-intl';

import { errorKey } from '@/lib/error-message';

import { ErrorNotice, MediaError } from '../feedback';
import type { useViewerActions } from './use-viewer-actions';
import type { useViewerControls } from './use-viewer-controls';
import type { useViewerData } from './use-viewer-data';

export function ViewerErrors({
  controls,
  actions,
  data,
  id,
  displayedId,
  actionsDisabled,
}: {
  controls: ReturnType<typeof useViewerControls>;
  actions: ReturnType<typeof useViewerActions>;
  data: ReturnType<typeof useViewerData>;
  id: string;
  displayedId: string;
  actionsDisabled: boolean;
}) {
  const t = useTranslations();
  const { download, favoriteMutation, ratingMutation } = actions;
  const { imageQuery, query, metadataQuery } = data;
  const { showDetails, fullscreenError, toggleFullscreen } = controls;
  const downloadError = download.errorPhotoId === id && !actionsDisabled ? download.error : null;
  return (
    (fullscreenError ||
      downloadError ||
      imageQuery.error ||
      query.error ||
      metadataQuery.error ||
      favoriteMutation.error ||
      ratingMutation.error) && (
      <div className="pointer-events-auto absolute right-4 bottom-4 left-4 z-30 space-y-2">
        {downloadError && (
          <ErrorNotice
            error={downloadError}
            message={download.errorMessage}
            retry={() => download.start([displayedId])}
          />
        )}
        {fullscreenError && (
          <ErrorNotice
            error={fullscreenError}
            message={t('fullscreenError')}
            retry={toggleFullscreen}
          />
        )}
        {favoriteMutation.error && (
          <ErrorNotice
            error={favoriteMutation.error}
            message={t('favorites.error', {
              photoId: favoriteMutation.variables.photoId,
              message: t(errorKey(favoriteMutation.error)),
            })}
            retry={() => favoriteMutation.mutate(favoriteMutation.variables)}
          />
        )}
        {ratingMutation.error && (
          <ErrorNotice
            error={ratingMutation.error}
            message={t('photoAttributes.ratingSaveError', {
              photoId: ratingMutation.variables.photoId,
              message: t(errorKey(ratingMutation.error)),
            })}
            retry={() => ratingMutation.mutate(ratingMutation.variables)}
          />
        )}
        {imageQuery.error && <MediaError retry={() => void imageQuery.refetch()} />}
        {query.error && !showDetails && (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        )}
        {metadataQuery.error && displayedId !== id && (
          <ErrorNotice error={metadataQuery.error} retry={() => void metadataQuery.refetch()} />
        )}
      </div>
    )
  );
}
