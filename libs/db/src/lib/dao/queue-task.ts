import type { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';

export function createQueueTaskDao(client: Pick<DaoClient, 'queueTask'>) {
  return {
    list(options: Pick<Prisma.QueueTaskFindManyArgs, 'where' | 'orderBy' | 'skip' | 'take'> = {}) {
      return client.queueTask.findMany(options);
    },

    count(where: Prisma.QueueTaskWhereInput = {}) {
      return client.queueTask.count({ where });
    },

    findByTaskId(taskId: string) {
      return client.queueTask.findUnique({ where: { taskId } });
    },

    create(data: Prisma.QueueTaskCreateInput) {
      return client.queueTask.create({ data });
    },

    update(taskId: string, data: Prisma.QueueTaskUpdateInput) {
      return client.queueTask.update({
        where: { taskId },
        data: { ...data, updatedAt: new Date() },
      });
    },
  };
}
