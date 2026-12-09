import type { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';

export function createQueueTaskDao(client: Pick<DaoClient, 'queueTask'>) {
  return {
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
