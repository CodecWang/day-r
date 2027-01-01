import { ChevronLeft, ChevronRight, RotateCw, Star } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';

import { IconButton } from '../icon-button';
import type { useViewerActions } from './use-viewer-actions';
import type { useViewerNavigation } from './use-viewer-navigation';

import styles from './photo-viewer.module.css';

export function ViewerNavigation({
  navigation,
  present,
  controlsHidden,
}: {
  navigation: ReturnType<typeof useViewerNavigation>;
  present: boolean;
  controlsHidden: boolean;
}) {
  const t = useTranslations();
  const { previous, next, canLoadNext, isFetchingNextPage, retryNextPage, navigate } = navigation;
  return (
    <>
      {previous && (
        <div
          data-slot="viewer-navigation"
          inert={controlsHidden}
          className={`${styles.navigation} absolute inset-y-0 left-0 z-10 flex items-center pl-[max(.75rem,env(safe-area-inset-left))] sm:pl-[max(1rem,env(safe-area-inset-left))]`}
        >
          <IconButton
            label={t('previous')}
            disabled={!present}
            tabIndex={-1}
            className="pointer-events-auto transition-opacity duration-150 motion-reduce:transition-none"
            onClick={() => navigate(-1)}
          >
            <span className="glass flex size-9 items-center justify-center">
              <ChevronLeft />
            </span>
          </IconButton>
        </div>
      )}
      {(next || canLoadNext) && (
        <div
          data-slot="viewer-navigation"
          inert={controlsHidden}
          className={`${styles.navigation} absolute inset-y-0 right-0 z-10 flex items-center justify-end pr-[max(.75rem,env(safe-area-inset-right))] sm:pr-[max(1rem,env(safe-area-inset-right))]`}
        >
          <IconButton
            label={retryNextPage ? t('retry') : t('next')}
            disabled={!present || (canLoadNext && isFetchingNextPage)}
            tabIndex={-1}
            className="pointer-events-auto transition-opacity duration-150 motion-reduce:transition-none"
            onClick={() => navigate(1)}
          >
            <span className="glass flex size-9 items-center justify-center">
              {retryNextPage ? <RotateCw /> : <ChevronRight />}
            </span>
          </IconButton>
        </div>
      )}
    </>
  );
}

export function ViewerCounter({
  actions,
  photoOffset,
  total,
  displayedId,
}: {
  actions: ReturnType<typeof useViewerActions>;
  photoOffset?: number;
  total?: number;
  displayedId: string;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const reduced = useReducedMotion();
  const { activeRatingFeedback, ratingMutation, finishRatingFeedback } = actions;
  return activeRatingFeedback ? (
    <m.output
      data-slot="viewer-rating"
      data-rating={activeRatingFeedback.rating ?? 0}
      data-visible={activeRatingFeedback.visible}
      aria-busy={ratingMutation.isPending}
      aria-hidden={!activeRatingFeedback.visible}
      className="glass flex items-center gap-1 px-3 py-1.5"
      initial={{ opacity: 0 }}
      animate={{ opacity: activeRatingFeedback.visible ? 1 : 0 }}
      transition={{
        duration: reduced ? 0 : activeRatingFeedback.visible ? 0.12 : 0.35,
        ease: activeRatingFeedback.visible ? 'easeOut' : 'easeInOut',
      }}
      onAnimationComplete={() => {
        if (!activeRatingFeedback.visible) {
          finishRatingFeedback();
        }
      }}
    >
      <span className="sr-only">
        {activeRatingFeedback.rating === null
          ? t('photoAttributes.unrated')
          : t('photoAttributes.stars', { count: activeRatingFeedback.rating })}
      </span>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          aria-hidden="true"
          className="size-4"
          fill={
            activeRatingFeedback.rating !== null && value <= activeRatingFeedback.rating
              ? 'currentColor'
              : 'none'
          }
        />
      ))}
    </m.output>
  ) : (
    <span
      data-slot="viewer-counter"
      className={`${styles.chrome} glass px-3 py-1.5 text-xs text-foreground tabular-nums`}
    >
      {photoOffset !== undefined && total !== undefined
        ? `${format.number(photoOffset + 1)} / ${format.number(total)}`
        : displayedId}
    </span>
  );
}
