import { useIsMutating } from '@tanstack/react-query';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { usePhotoAttributesMutation } from '@/hooks/use-library';
import type { Rating } from '@day-r/dto';

import { useSingleFavorite } from '../gallery/use-gallery-favorites';
import { usePhotoDownload } from '../photo-download';

export function useViewerActions(id: string, displayedId: string) {
  const reduced = useReducedMotion();
  const download = usePhotoDownload();
  const ratingMutation = usePhotoAttributesMutation();
  const favoriteMutation = useSingleFavorite();
  const attributesPending = useIsMutating({ mutationKey: ['photo-attributes'] }) > 0;
  const [ratingFeedback, setRatingFeedback] = useState<{
    photoId: string;
    rating: Rating;
    visible: boolean;
  } | null>(null);
  const ratingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (ratingFeedback && ratingFeedback.photoId !== id) setRatingFeedback(null);
  useEffect(() => () => clearTimeout(ratingTimerRef.current), []);
  const activeRatingFeedback =
    ratingFeedback && ratingFeedback.photoId === id && displayedId === id && !ratingMutation.isError
      ? ratingFeedback
      : null;
  const cancelRatingTimer = useCallback(() => clearTimeout(ratingTimerRef.current), []);
  function rate(rating: Rating, previous: Rating) {
    setRatingFeedback({ photoId: displayedId, rating, visible: true });
    clearTimeout(ratingTimerRef.current);
    ratingTimerRef.current = setTimeout(() => {
      setRatingFeedback((current) => (current && !reduced ? { ...current, visible: false } : null));
    }, 1500);
    if (previous === rating) return;
    ratingMutation.mutate(
      { photoId: displayedId, body: { rating } },
      { onError: () => setRatingFeedback(null) },
    );
  }
  function finishRatingFeedback() {
    setRatingFeedback((current) => (current?.visible === false ? null : current));
  }
  return {
    download,
    favoriteMutation,
    ratingMutation,
    attributesPending,
    activeRatingFeedback,
    rate,
    cancelRatingTimer,
    finishRatingFeedback,
    hideRating: () => setRatingFeedback(null),
  };
}
