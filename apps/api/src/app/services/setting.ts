import { settingsDtoSchema, storagePathContains, type SettingsDto } from '@day-r/dto';
import type { Database } from '../database.ts';
import type { StorageService } from './storage.ts';
import { BadRequestError } from '../http-errors.ts';

export function createSettingService(database: Database, storage: StorageService) {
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
      if ('photoDirs' in settings) {
        const photoDirs = await storage.validatePhotoDirs(settings.photoDirs);
        for (const [index, path] of photoDirs.entries()) {
          if (
            photoDirs
              .slice(0, index)
              .some((other) => storagePathContains(other, path) || storagePathContains(path, other))
          ) {
            throw new BadRequestError(
              'Content sources must not contain parent and child directories together',
            );
          }
        }
        settings = { ...settings, photoDirs };
      }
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
