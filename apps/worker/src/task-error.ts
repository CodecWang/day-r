import { basename } from 'node:path';

import { SourceChangedError } from '@day-r/db';
import { StorageAccessError, type TaskErrorCode } from '@day-r/queue';

export class TaskFailure extends Error {
  readonly reason: TaskErrorCode;
  constructor(reason: TaskErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}

// Never send raw exception text (paths, connection strings, stacks) to clients.
export function taskErrorCode(error: unknown): TaskErrorCode | undefined {
  if (error instanceof TaskFailure) return error.reason;
  if (error instanceof SourceChangedError) return 'sourceChanged';
  if (!(error instanceof Error)) return;
  if ('code' in error) {
    switch (error.code) {
      case 'EACCES':
      case 'EPERM':
        return 'permission';
      case 'ENOSPC':
        return 'noSpace';
      case 'ENOENT':
      case 'ENOTDIR':
      case 'EIO':
      case 'EROFS':
        return 'storage';
    }
  }
  if (error.name.startsWith('PrismaClient')) return 'database';
  if (error instanceof AggregateError) return taskErrorCode(error.errors[0]);
  return (
    taskErrorCode(error.cause) ?? (error instanceof StorageAccessError ? 'storage' : undefined)
  );
}

export function taskIssue(error: unknown, fallback: TaskErrorCode, item: string) {
  return {
    errorCode: taskErrorCode(error) ?? fallback,
    errorItem: basename(item.replaceAll('\\', '/')).slice(0, 255),
  };
}
