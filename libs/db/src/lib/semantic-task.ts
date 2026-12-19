import { randomBytes } from 'node:crypto';

import type { Prisma } from '../../generated/prisma/client.js';
import { libraryId } from './scope.js';
import { visiblePhotos } from './visibility.js';

export const SEMANTIC_MODEL = 'cn-clip-rn50-sm-i8-v1';

export async function pendingSemanticPhotos(client: Prisma.TransactionClient) {
  return {
    ...(await visiblePhotos(client)),
    OR: [{ Embedding: null }, { Embedding: { is: { model: { not: SEMANTIC_MODEL } } } }],
  };
}

export function activeSemanticTasks() {
  return {
    libraryId: libraryId(),
    type: 'semantic-index',
    status: { in: ['pending', 'running'] },
  };
}

export function newSemanticTask(download: boolean) {
  return {
    libraryId: libraryId(),
    type: 'semantic-index',
    taskId: randomBytes(6).toString('base64url'),
    phase: download ? 'downloading' : 'indexing',
  };
}
