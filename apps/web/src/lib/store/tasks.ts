import type { TaskDto } from '@day-r/dto';

import type { AppSlice } from '../store';

export type TaskSlice = {
  taskNotifications: TaskDto[];
  notifyTasks: (tasks: TaskDto[]) => void;
  acknowledgeTasks: (ids: string[]) => void;
};

export const createTaskSlice: AppSlice<TaskSlice> = (set) => ({
  taskNotifications: [],
  notifyTasks: (tasks) =>
    set(({ taskNotifications }) => ({
      taskNotifications: [
        ...new Map([...taskNotifications, ...tasks].map((task) => [task.taskId, task])).values(),
      ],
    })),
  acknowledgeTasks: (ids) =>
    set((state) => {
      const remaining = state.taskNotifications.filter((task) => !ids.includes(task.taskId));
      return remaining.length === state.taskNotifications.length
        ? state
        : { taskNotifications: remaining };
    }),
});
