import type { Prisma } from '../../../generated/prisma/client.js';
import { libraryId } from '../scope.js';
import type { DaoClient } from './client.js';

export function createQueueTaskDao(client: Pick<DaoClient, 'queueTask'>) {
  return {
    list(options: Pick<Prisma.QueueTaskFindManyArgs, 'where' | 'orderBy' | 'skip' | 'take'> = {}) {
      return client.queueTask.findMany({
        ...options,
        where: { ...options.where, libraryId: libraryId() },
      });
    },

    count(where: Prisma.QueueTaskWhereInput = {}) {
      return client.queueTask.count({ where: { ...where, libraryId: libraryId() } });
    },

    findByTaskId(taskId: string) {
      return client.queueTask.findUnique({ where: { taskId, libraryId: libraryId() } });
    },

    create(data: Omit<Prisma.QueueTaskUncheckedCreateInput, 'libraryId'>) {
      return client.queueTask.create({ data: { ...data, libraryId: libraryId() } });
    },

    update(taskId: string, data: Omit<Prisma.QueueTaskUncheckedUpdateInput, 'libraryId'>) {
      return client.queueTask.update({
        where: { taskId, libraryId: libraryId() },
        data: { ...data, libraryId: libraryId(), updatedAt: new Date() },
      });
    },
  };
}
