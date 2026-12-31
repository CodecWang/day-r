import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ThumbnailDto } from '@day-r/dto';

import { FaceAvatar } from '../src/components/people/face-avatar';
import { selectPreview } from '../src/lib/photo-previews';

it('falls back once to the small thumbnail when the medium tier was deduplicated', () => {
  const face = {
    personId: 'person01',
    faceId: 'face0001',
    photoId: 'photo001',
    name: null,
    x: 0.1,
    y: 0.2,
    width: 0.2,
    height: 0.3,
  };
  const view = render(<FaceAvatar face={face} />);
  const image = view.container.querySelector('img')!;
  expect(image.src).toContain('photo001/thumbnails?type=md');
  fireEvent.error(image);
  expect(image.src).toContain('photo001/thumbnails?type=sm');
  fireEvent.error(image);
  expect(image.src).toContain('photo001/thumbnails?type=sm');
  view.rerender(<FaceAvatar face={{ ...face, photoId: 'photo002' }} />);
  expect(image.src).toContain('photo002/thumbnails?type=md');
  view.unmount();
});

describe('preview selection', () => {
  const thumbnails: ThumbnailDto[] = [320, 640, 1280, 2560].map((size, index) => ({
    type: (['sm', 'md', 'lg', 'xl'] as const)[index],
    width: size * 0.75,
    height: size,
    size: 100,
    format: 'avif',
    version: '0123456789abcdef',
  }));
  it('uses rendered dimensions, DPR and contain/cover cropping for portrait images', () => {
    expect(selectPreview(thumbnails, { width: 220, height: 220, dpr: 2 }, 'contain')?.type).toBe(
      'md',
    );
    expect(selectPreview(thumbnails, { width: 220, height: 220, dpr: 3 }, 'contain')?.type).toBe(
      'lg',
    );
    expect(selectPreview(thumbnails, { width: 300, height: 220, dpr: 2 }, 'cover')?.type).toBe(
      'lg',
    );
  });
  it('uses the maximum available preview for insufficient resolution, including small originals', () => {
    const small = [{ ...thumbnails[0], width: 90, height: 180 }];
    expect(selectPreview(small, { width: 1920, height: 1080, dpr: 2 }, 'contain')).toBe(small[0]);
    expect(selectPreview(thumbnails, { width: 3840, height: 2160, dpr: 2 }, 'contain')?.type).toBe(
      'xl',
    );
    expect(selectPreview([], { width: 100, height: 100, dpr: 1 }, 'cover')).toBeUndefined();
  });
});
