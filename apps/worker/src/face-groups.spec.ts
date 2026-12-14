import { expect, it } from 'vitest';

import { FaceGroups } from './face-groups.ts';

it('keeps ambiguous faces and second appearances in a group photo separate', () => {
  const groups = new FaceGroups();
  const vector = Float32Array.of(1, 0);
  groups.add('a', { vector, quality: 1 });
  groups.add('b', { vector: Float32Array.of(0.8, 0.6), quality: 1 });
  expect(groups.match(vector, new Set())).toBe('a');
  expect(groups.match(vector, new Set(['a']))).toBeUndefined();
  expect(groups.match(Float32Array.of(0.95, 0.312), new Set())).toBeUndefined();
  expect(groups.match(Float32Array.of(-1, 0), new Set())).toBeUndefined();
});
