import { describe, expect, it } from 'vitest';
import { ingestionJobSchema, mediaPaths, resolveWithin } from '../index.js';

describe('job and storage contracts', () => {
  it('rejects upload path traversal and relative scan roots', () => {
    expect(
      ingestionJobSchema.safeParse({
        type: 'upload',
        taskId: 'task0001',
        files: [{ name: 'image.png', path: '../image' }],
        albumIds: [],
      }).success,
    ).toBe(false);
    expect(
      ingestionJobSchema.safeParse({
        type: 'scan',
        taskId: 'task0001',
        photoDirs: ['./photos'],
      }).success,
    ).toBe(false);
  });

  it('confines storage paths and requires a shared absolute media root', () => {
    expect(() => mediaPaths('./media')).toThrow('absolute path');
    expect(() => resolveWithin('/media/uploads', '../outside')).toThrow('inside');
    expect(() => resolveWithin('/media/uploads', '/elsewhere/file')).toThrow('inside');
    expect(resolveWithin('/media/uploads', 'task0001/file0001')).toBe(
      '/media/uploads/task0001/file0001',
    );
  });
});
