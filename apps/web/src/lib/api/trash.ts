import {
  batchResultSchema,
  trashListSchema,
  deletionPreviewSchema,
  deletionHistorySchema,
  deletionProgressSchema,
  deletionResultSchema,
  emptyTrashPreviewSchema,
  type EmptyTrashRequest,
  type DeletionPreview,
  type DeletionRequest,
} from '@day-r/dto';

import { request, json } from './client';

export class DeletionTaskError extends Error {
  constructor(
    public failed: number | null,
    options?: ErrorOptions,
  ) {
    super(failed === null ? 'File deletion status unknown' : 'File deletion failed', options);
  }
}

async function deleteAndWait(path: string, body: unknown) {
  const { taskId } = await request(path, deletionResultSchema, json('POST', body));
  if (!taskId) return;
  // The worker runs asynchronously. Never repeat a submitted operation if polling fails.
  const signal = AbortSignal.timeout(90_000);
  for (;;) {
    const status = await request(`/deletions/${taskId}`, deletionProgressSchema, {
      signal,
      cache: 'no-store',
    }).catch((cause: unknown) => {
      throw new DeletionTaskError(null, { cause });
    });
    if (!status.pending) {
      if (status.failed) throw new DeletionTaskError(status.failed);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export const listTrash = (signal: AbortSignal) =>
  request('/trash/photos', trashListSchema, { signal });

export const getPurgePreview = (photoIds: string[] | undefined, signal: AbortSignal) =>
  request(
    photoIds ? '/trash/photos/purge-preview' : '/trash/photos/empty-preview',
    emptyTrashPreviewSchema,
    {
      ...json('POST', photoIds ? { photoIds } : {}),
      signal,
    },
  );

export const purgePhotos = (photoIds: string[] | undefined, { snapshot }: EmptyTrashRequest) =>
  deleteAndWait(
    photoIds ? '/trash/photos/purge' : '/trash/photos/empty',
    photoIds ? { photoIds, snapshot } : { snapshot },
  );

export const getTrashCount = (signal: AbortSignal) =>
  request('/trash/photos/count', batchResultSchema, { signal });

export const restorePhotos = (photoIds: string[]) =>
  request('/trash/photos/restore', batchResultSchema, json('POST', { photoIds }));

export const getDeletionPreview = (photoIds: string[], signal: AbortSignal) =>
  request('/trash/photos/deletion-preview', deletionPreviewSchema, {
    ...json('POST', { photoIds }),
    signal,
  });

export const deleteCopies = (photoIds: string[], files: DeletionPreview['files']) => {
  const sources = new Map(files.map((file) => [file.sourceId, file.revision]));
  return deleteAndWait('/photos/delete-copies', {
    photoIds,
    deleteFileIds: files.map((file) => file.id),
    sourceVersions: Array.from(sources, ([id, revision]) => ({ id, revision })),
  } satisfies DeletionRequest);
};

export const listDeletions = (signal: AbortSignal) =>
  request('/deletions', deletionHistorySchema, { signal });

export const retryDeletion = (taskId: string, fileId: number) =>
  deleteAndWait('/deletions/retry', { taskId, fileIds: [fileId] });
