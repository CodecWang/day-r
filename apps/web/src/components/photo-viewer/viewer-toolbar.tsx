import {
  ArrowLeft,
  Circle,
  CircleCheck,
  Download,
  Ellipsis,
  Heart,
  ImageIcon,
  Info,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';

import { useButtonShortcut } from '@/hooks/use-shortcut';
import { invalidateLibraryQueries } from '@/lib/query-invalidation';
import { DELETE_SHORTCUTS, DOWNLOAD_SHORTCUT } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';
import type { PhotoDto } from '@day-r/dto';

import { AddToAlbumDialog, useAlbumCover } from '../albums/album-dialogs';
import { ConfirmDialog } from '../confirm-dialog';
import { IconButton } from '../icon-button';
import { ActionIcon } from '../loading';
import { ActionToolbar } from '../ui/action-toolbar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { useViewerActions } from './use-viewer-actions';
import type { useViewerControls } from './use-viewer-controls';
import type { useViewerNavigation } from './use-viewer-navigation';

import styles from './photo-viewer.module.css';

export function ViewerToolbar({
  controls,
  actions,
  navigation,
  albumId,
  coverId,
  displayedId,
  present,
  actionsDisabled,
  canEdit,
  restricted,
  trash,
  downloadBlocked,
  photo,
  selection,
  playback,
}: {
  controls: ReturnType<typeof useViewerControls>;
  actions: ReturnType<typeof useViewerActions>;
  navigation: ReturnType<typeof useViewerNavigation>;
  albumId?: string;
  coverId?: string | null;
  displayedId: string;
  present: boolean;
  actionsDisabled: boolean;
  canEdit: boolean;
  restricted: boolean;
  trash: boolean;
  downloadBlocked: boolean;
  photo?: PhotoDto;
  selection: {
    visible: boolean;
    compact: boolean;
    count: React.ReactNode;
    picking: boolean;
    checked?: boolean;
    enabled: boolean;
    toggle: () => void;
  };
  playback?: { playing: boolean; toggle: () => void };
}) {
  const t = useTranslations();
  const reduced = useReducedMotion();
  const {
    idle,
    wakeHeader,
    detailsDesktop,
    detailsId,
    showDetails,
    detailsTriggerRef,
    detailsShortcut,
    changeDetails,
  } = controls;
  const { favoriteMutation, download, attributesPending } = actions;
  const { close, moveToTrash, onTrashComplete } = navigation;
  const { visible: showSelection, compact, count: selectionCount, picking, checked } = selection;
  const cover = useAlbumCover();
  const back = useButtonShortcut('viewer', 'b');
  const deleteShortcut = useButtonShortcut('viewer', DELETE_SHORTCUTS, wakeHeader);
  const downloadShortcut = useButtonShortcut('viewer', DOWNLOAD_SHORTCUT, wakeHeader);
  const albumShortcut = useButtonShortcut('viewer', 'a', wakeHeader);
  const favoriteShortcut = useButtonShortcut('viewer', 'h', wakeHeader);
  return (
    <m.div
      className="pointer-events-none absolute inset-x-0 top-0 z-30"
      initial={{ opacity: 0 }}
      animate={{ opacity: present ? 1 : 0 }}
      transition={{ duration: reduced ? 0 : 0.15 }}
    >
      <header
        data-slot="viewer-header"
        data-idle={!showSelection && idle}
        className={`${styles.chrome} ${styles.header} flex items-center justify-between bg-linear-to-b from-background/50 to-transparent`}
      >
        <IconButton
          label={t('back')}
          {...back}
          className="glass"
          onClick={close}
          disabled={!present}
        >
          <ArrowLeft />
        </IconButton>
        {!compact && selectionCount}
        <ActionToolbar
          disabled={actionsDisabled}
          className={cn(picking && 'min-w-0 max-sm:gap-0 max-sm:[&_button]:shrink')}
        >
          {showSelection && (
            <m.div
              initial={reduced ? false : { width: 0, opacity: 0, overflow: 'hidden' }}
              animate={{
                width: 'auto',
                opacity: 1,
                transitionEnd: { overflow: 'visible' },
              }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
            >
              <IconButton
                label={t(checked ? 'photoSelected' : 'select')}
                variant={checked ? 'secondary' : 'ghost'}
                size={compact ? 'icon' : 'default'}
                aria-pressed={checked}
                aria-keyshortcuts="Space"
                disabled={!selection.enabled}
                onClick={selection.toggle}
              >
                {checked ? <CircleCheck /> : <Circle />}
                {!compact && (
                  <span className="grid">
                    <span className={cn('col-start-1 row-start-1', checked && 'invisible')}>
                      {t('select')}
                    </span>
                    <span className={cn('col-start-1 row-start-1', !checked && 'invisible')}>
                      {t('photoSelected')}
                    </span>
                  </span>
                )}
              </IconButton>
            </m.div>
          )}
          {!restricted && !trash && (
            <IconButton
              label={t(photo?.favorite ? 'favorites.remove' : 'favorites.add')}
              {...favoriteShortcut}
              className="[--bar-selected:transparent] hover:[--bar-selected:var(--bar-hover)]"
              aria-pressed={!!photo?.favorite}
              aria-busy={favoriteMutation.isPending}
              disabled={!photo || attributesPending}
              onClick={() =>
                favoriteMutation.mutate({
                  photoId: displayedId,
                  body: { favorite: !photo?.favorite },
                })
              }
            >
              <Heart fill={photo?.favorite ? 'currentColor' : 'none'} />
            </IconButton>
          )}
          {playback && (
            <IconButton
              label={t(playback.playing ? 'stopAnimation' : 'playAnimation')}
              onClick={playback.toggle}
            >
              {playback.playing ? <Square /> : <Play />}
            </IconButton>
          )}
          {canEdit && (
            <AddToAlbumDialog
              triggerProps={albumShortcut}
              photoIds={[displayedId]}
              onDone={() => undefined}
              iconOnly
              alignToolbar={detailsDesktop}
            />
          )}
          {!restricted && (
            <IconButton
              {...downloadShortcut}
              label={t('downloads.original')}
              disabled={downloadBlocked || download.isPending}
              aria-busy={download.isPending}
              onClick={() => download.start([displayedId])}
            >
              <ActionIcon busy={download.isPending} icon={Download} />
            </IconButton>
          )}
          {canEdit && (
            <ConfirmDialog
              triggerProps={deleteShortcut}
              label={t('trash.move')}
              description={t('deletePhotosHint')}
              action={moveToTrash}
              refresh={invalidateLibraryQueries}
              onDone={onTrashComplete}
              icon={<Trash2 />}
              iconOnly
              alignToolbar={detailsDesktop}
            />
          )}
          {!trash && (
            <IconButton
              ref={detailsTriggerRef}
              {...detailsShortcut}
              label={t(showDetails ? 'hideDetails' : 'details')}
              variant={showDetails ? 'secondary' : 'ghost'}
              aria-pressed={showDetails}
              aria-expanded={showDetails}
              aria-controls={showDetails ? detailsId : undefined}
              onClick={() => changeDetails(!showDetails)}
            >
              <Info />
            </IconButton>
          )}
          {canEdit && albumId && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label={t('more')} aria-busy={cover.isPending}>
                  <ActionIcon busy={cover.isPending} icon={Ellipsis} />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    disabled={actionsDisabled || cover.isPending || coverId === displayedId}
                    onSelect={() => cover.setCover(albumId, displayedId)}
                  >
                    <ImageIcon />
                    {t(coverId === displayedId ? 'currentCover' : 'cover')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </ActionToolbar>
      </header>
    </m.div>
  );
}
