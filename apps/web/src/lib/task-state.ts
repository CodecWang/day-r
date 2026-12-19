import type { TaskDto } from '@day-r/dto';

export const taskLabels = {
  scan: 'scan',
  preview: 'previewTask',
  upload: 'upload',
  'metadata-refresh': 'metadataRefresh',
  'face-recognition': 'faceRecognitionTask',
  'semantic-index': 'semanticIndexTask',
} as const satisfies Record<TaskDto['type'], string>;

export const taskHints = {
  scan: 'scanTaskHint',
  preview: 'previewTaskHint',
  upload: 'uploadTaskHint',
  'metadata-refresh': 'metadataRefreshTaskHint',
  'face-recognition': 'faceRecognitionTaskHint',
  'semantic-index': 'semanticIndexTaskHint',
} as const satisfies Record<TaskDto['type'], string>;

export function isTaskActive(task: Pick<TaskDto, 'status'>) {
  return task.status === 'pending' || task.status === 'running';
}

export function needsAcknowledgement(task: Pick<TaskDto, 'status'>) {
  return task.status === 'failed' || task.status === 'partial';
}

export function taskPercentage(
  task: Pick<TaskDto, 'status' | 'processed' | 'total'> & { phase?: string | null },
) {
  if (task.status === 'completed') return 100;
  if (task.status === 'pending' || task.total === 0 || task.phase === 'discovering') return null;
  const limit =
    task.status === 'running' &&
    ['indexing', 'reconciling', 'downloading'].includes(task.phase ?? '')
      ? 99
      : 100;
  return Math.min(limit, Math.floor((task.processed / task.total) * 100));
}
