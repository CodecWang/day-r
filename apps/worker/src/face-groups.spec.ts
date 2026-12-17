import { expect, it } from 'vitest';

import { FaceGroups } from './face-groups.ts';

it('keeps ambiguous faces and second appearances in a group photo separate', () => {
  const groups = new FaceGroups();
  const vector = Float32Array.of(1, 0);
  groups.add('a', { vector, quality: 1 });
  groups.add('b', { vector: Float32Array.of(0.8, 0.6), quality: 1 });
  const sample = { vector, quality: 1 };
  expect(groups.match(sample, new Set())).toBe('a');
  expect(groups.match(sample, new Set(['a']))).toBeUndefined();
  expect(
    groups.match({ ...sample, vector: Float32Array.of(0.95, 0.312) }, new Set()),
  ).toBeUndefined();
  expect(groups.match({ ...sample, vector: Float32Array.of(-1, 0) }, new Set())).toBeUndefined();
});

it('matches weaker detections without letting them seed new references', () => {
  const groups = new FaceGroups();
  const weak = { vector: Float32Array.of(1, 0), quality: 0.82 };
  groups.add('weak', weak);
  expect(groups.match(weak, new Set())).toBeUndefined();
  groups.add('known', { ...weak, quality: 0.95 });
  expect(groups.match(weak, new Set())).toBe('known');
  const vector = Float32Array.of(0.52, Math.sqrt(1 - 0.52 ** 2));
  expect(groups.match({ vector, quality: 0.82 }, new Set())).toBeUndefined();
  expect(groups.match({ vector, quality: 0.89 }, new Set())).toBe('known');
});

it('keeps a distinct view despite repeated higher-confidence portraits', () => {
  const groups = new FaceGroups();
  const profile = { vector: Float32Array.of(0, 1), quality: 0.91 };
  groups.add('known', profile);
  for (let i = 0; i < 10; i++)
    groups.add('known', { vector: Float32Array.of(1, 0), quality: 0.99 });
  expect(groups.match(profile, new Set())).toBe('known');
});
