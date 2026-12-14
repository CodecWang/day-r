import type { TaskDto } from '@day-r/dto';

export const taskLabels = {
  scan: 'scan',
  upload: 'upload',
  'metadata-refresh': 'metadataRefresh',
  'face-recognition': 'recognition.title',
} as const satisfies Record<TaskDto['type'], string>;

export const taskHints = {
  scan: 'scanTaskHint',
  upload: 'uploadTaskHint',
  'metadata-refresh': 'metadataRefreshTaskHint',
  'face-recognition': 'faceRecognitionTaskHint',
} as const satisfies Record<TaskDto['type'], string>;

export function isTaskActive(task: Pick<TaskDto, 'status'>) {
  return task.status === 'pending' || task.status === 'running';
}

export function taskPercentage(task: Pick<TaskDto, 'status' | 'processed' | 'total'>) {
  if (task.status === 'completed') return 100;
  if (task.status === 'pending' || task.total === 0) return null;
  return Math.min(100, Math.floor((task.processed / task.total) * 100));
}
