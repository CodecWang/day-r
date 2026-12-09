import { settingsDtoSchema, type SettingsDto } from '@day-r/dto';
import type { Database } from '../database.ts';

export function createSettingService(database: Database) {
  return {
    async list(): Promise<SettingsDto> {
      const settings = await database.daos.setting.list();
      return settingsDtoSchema.parse(
        Object.fromEntries(
          settings.map(({ key, value }) => [key, value === null ? null : JSON.parse(value)]),
        ),
      );
    },

    async save(settings: SettingsDto): Promise<SettingsDto> {
      await database.transaction(async (dao) => {
        for (const [key, value] of Object.entries(settings)) {
          await dao.setting.setValue(key, JSON.stringify(value));
        }
      });
      return settings;
    },
  };
}

export type SettingService = ReturnType<typeof createSettingService>;
