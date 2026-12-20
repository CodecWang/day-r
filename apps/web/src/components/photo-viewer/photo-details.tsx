import { Aperture, Sun, Timer } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { lazy, Suspense, useContext, useId, useState } from 'react';

import { CaptureTime, DateTime } from '@/components/date-time';
import { queryString } from '@/lib/api';
import { formatExposureTime } from '@/lib/exposure';
import { formatFileSize } from '@/lib/file-size';
import { searchHref, SearchFilterContext } from '@/lib/photo-search';
import type { PhotoDetailDto } from '@day-r/dto';

import { FileLocation, FileWithLocation } from '../file-location';
import { SectionSkeleton } from '../loading';
import { cityLabel, MapLink } from '../map-link';
import { PhotoPeople } from '../person-actions';
import { PhotoAttributes } from '../photo-attributes';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';

const PhotoLocation = lazy(() =>
  import('../places').then(({ PhotoLocation }) => ({ default: PhotoLocation })),
);

const DeletionDialog = lazy(() =>
  import('../deletion-dialog').then(({ DeletionDialog }) => ({ default: DeletionDialog })),
);

const metadataLink =
  '-mx-1 block w-fit rounded-md px-1 py-0.5 wrap-anywhere hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 active:bg-accent';

function SearchValue({
  href,
  label,
  children,
}: {
  href?: string;
  label: string;
  children: React.ReactNode;
}) {
  const navigation = useContext(SearchFilterContext);
  if (!href) return children;
  return (
    <Link
      href={href}
      prefetch={false}
      onNavigate={navigation?.markSearchEntry}
      className={metadataLink}
      aria-label={label}
    >
      {children}
    </Link>
  );
}

function PhotoFiles({ files }: Pick<PhotoDetailDto, 'files'>) {
  const t = useTranslations();
  const [expanded, setExpanded] = useState(false);
  const listId = useId();

  if (files.length <= 1) {
    return (
      <dl className="flex flex-col gap-6 text-sm wrap-anywhere">
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('fileName')}</dt>
          <dd className="truncate select-text" title={files[0]?.name}>
            {files[0]?.name ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('fileLocation')}</dt>
          <dd>{files[0] ? <FileLocation key={files[0].fullPath} file={files[0]} /> : '—'}</dd>
        </div>
      </dl>
    );
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
      <p className="text-xs text-muted-foreground">{t('photoFiles', { count: files.length })}</p>
      <ul id={listId} className="flex w-full flex-col gap-3 wrap-anywhere">
        {(expanded ? files : files.slice(0, 3)).map((file, index) => (
          <li key={file.fullPath ?? index} className="min-w-0">
            <FileWithLocation file={file} />
          </li>
        ))}
      </ul>
      {files.length > 3 && (
        <Button
          variant="link"
          size="sm"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? 'collapseFiles' : 'showAllFiles')}
        </Button>
      )}
    </div>
  );
}

export default function PhotoDetails({
  photo,
  selection,
  canDeleteCopies,
  actionsDisabled,
  tagTriggerProps,
}: {
  photo: PhotoDetailDto;
  selection: boolean;
  canDeleteCopies: boolean;
  actionsDisabled: boolean;
  tagTriggerProps: React.ComponentProps<typeof PhotoAttributes>['tagTriggerProps'];
}) {
  const t = useTranslations();
  const format = useFormatter();
  const day = photo.exif?.shotTime ? photo.timelineLocal.slice(0, 10) : undefined;
  const make = photo.exif?.cameraMake;
  const model = photo.exif?.cameraModel;
  const camera = [make, model].filter(Boolean).join(' ');
  const city = photo.place && cityLabel(photo.place);
  const location = [city, photo.place?.district].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-6">
      <PhotoFiles key={`files-${photo.photoId}`} files={photo.files} />
      {canDeleteCopies && photo.files.length > 1 && (
        <Suspense fallback={null}>
          <DeletionDialog
            key={`copies-${photo.photoId}`}
            photoIds={[photo.photoId]}
            disabled={actionsDisabled}
          />
        </Suspense>
      )}
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('fileSize')}</dt>
          <dd className="tabular-nums">
            {photo.fileSize === null ? '—' : formatFileSize(photo.fileSize, format)}
          </dd>
        </div>
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('originalDimensions')}</dt>
          <dd className="tabular-nums">
            {photo.width && photo.height ? `${photo.width} × ${photo.height}` : '—'}
          </dd>
        </div>
      </dl>
      <dl className="flex flex-col gap-6 text-sm wrap-break-word">
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('timelineAt')}</dt>
          <dd className="[&_time]:tabular-nums">
            {photo.exif?.shotTime && day ? (
              <SearchValue
                label={t('photosOnDay', { day })}
                href={
                  selection
                    ? undefined
                    : searchHref(queryString({ timelineFrom: day, timelineTo: day }))
                }
              >
                <CaptureTime
                  value={photo.exif.shotTime}
                  local={photo.timelineLocal}
                  offsetMinutes={photo.exif.shotOffsetMinutes}
                />
              </SearchValue>
            ) : (
              t('missingShotTime')
            )}
            {photo.exif?.shotTime &&
              photo.exif.captureTimeSource &&
              photo.exif.captureTimeSource !== 'exif' &&
              photo.exif.captureTimeSource !== 'modified' && (
                <p className="text-xs text-muted-foreground">
                  {t(`captureSource.${photo.exif.captureTimeSource}`)}
                </p>
              )}
          </dd>
        </div>
        {photo.exif ? (
          <>
            <div>
              <dt className="mb-1 text-xs text-muted-foreground">{t('camera')}</dt>
              <dd>
                <SearchValue
                  label={t('photosWithCamera', { camera })}
                  href={
                    !selection && model?.trim()
                      ? searchHref(
                          queryString({
                            cameraMake: make?.trim() ? make : undefined,
                            cameraModel: model,
                          }),
                        )
                      : undefined
                  }
                >
                  {camera || '—'}
                </SearchValue>
              </dd>
            </div>
            <div>
              <dt className="sr-only">
                {t('photoFilters.fields.fNumber')} / {t('photoFilters.fields.exposureTime')} / ISO
              </dt>
              <dd
                data-slot="photo-exposure"
                className="flex w-fit max-w-full flex-wrap items-center gap-2 text-xs"
              >
                {[
                  {
                    label: t('photoFilters.fields.fNumber'),
                    Icon: Aperture,
                    value:
                      photo.exif.fNumber === null
                        ? '—'
                        : `f/${format.number(photo.exif.fNumber, { maximumFractionDigits: 2, useGrouping: false })}`,
                  },
                  {
                    label: t('photoFilters.fields.exposureTime'),
                    Icon: Timer,
                    value:
                      photo.exif.exposureTime === null
                        ? '—'
                        : formatExposureTime(photo.exif.exposureTime),
                  },
                  { label: 'ISO', Icon: Sun, value: photo.exif.iso ?? '—' },
                ].map(({ label, Icon, value }, index) => (
                  <div key={label} className="flex shrink-0 items-center gap-2">
                    {index > 0 && (
                      <Separator
                        orientation="vertical"
                        className="data-[orientation=vertical]:h-4"
                      />
                    )}
                    <dl className="flex shrink-0 items-center gap-1.5" title={label}>
                      <dt className="shrink-0">
                        <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                        <span className="sr-only">{label}</span>
                      </dt>
                      <dd className="whitespace-nowrap tabular-nums">{value}</dd>
                    </dl>
                  </div>
                ))}
              </dd>
            </div>
            {photo.exif.gpsLatitude !== null && photo.exif.gpsLongitude !== null && (
              <div>
                <dt className="mb-1 text-xs text-muted-foreground">{t('location')}</dt>
                <dd className="flex flex-col gap-2">
                  {city && !selection ? (
                    <MapLink
                      className={metadataLink}
                      city={city}
                      aria-label={t('photosInCity', { city: location })}
                    >
                      {location}
                    </MapLink>
                  ) : (
                    location
                  )}
                  <Suspense fallback={<SectionSkeleton />}>
                    <PhotoLocation
                      key={photo.photoId}
                      photoId={photo.photoId}
                      lat={photo.exif.gpsLatitude}
                      lng={photo.exif.gpsLongitude}
                    />
                  </Suspense>
                </dd>
              </div>
            )}
          </>
        ) : (
          <div>
            <dd className="text-muted-foreground">{t('noExif')}</dd>
          </div>
        )}
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('modified')}</dt>
          <dd className="text-foreground tabular-nums">
            <DateTime value={photo.modifiedTime} />
          </dd>
        </div>
        {!!photo.thumbnails.length && (
          <div>
            <dt className="mb-1 text-xs text-muted-foreground">{t('dimensions')}</dt>
            {photo.thumbnails.map((thumb) => (
              <dd key={thumb.type} className="flex justify-between gap-2 py-1">
                <span className="text-muted-foreground">{thumb.type}</span>
                <span className="text-foreground tabular-nums">
                  {thumb.width} × {thumb.height} · {thumb.format}
                </span>
              </dd>
            ))}
          </div>
        )}
      </dl>
      {!selection && (
        <>
          <Separator />
          <PhotoAttributes
            key={photo.photoId}
            photo={photo}
            linkSelectedTags
            tagTriggerProps={tagTriggerProps}
          />
          {!!photo.people?.length && <PhotoPeople faces={photo.people} />}
        </>
      )}
    </div>
  );
}
