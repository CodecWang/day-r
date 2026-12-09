import type { DaoClient } from './client.js';

export function createSettingDao(client: Pick<DaoClient, 'setting'>) {
  return {
    list() {
      return client.setting.findMany();
    },

    findByKey(key: string) {
      return client.setting.findUnique({
        where: { key },
        select: { key: true, value: true },
      });
    },

    setValue(key: string, value: string | null) {
      return client.setting.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
    },
  };
}
