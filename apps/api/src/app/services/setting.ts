import { settingsDtoSchema, storagePathContains, type SettingsDto } from '@day-r/dto';
import { cleanupResources } from '@day-r/queue';

import type { Database } from '../database.ts';
import { BadRequestError } from '../http-errors.ts';
import type { StorageService } from './storage.ts';

export function createSettingService(
  database: Database,
  storage: StorageService,
  dataRoot: string,
  warn: (error: unknown, message: string) => void,
) {
  return {
    async list(): Promise<SettingsDto> {
      const settings = await database.daos.setting.list();
      return settingsDtoSchema.parse(
        Object.fromEntries(
          settings.map(({ key, value }) => [key, value === null ? null : JSON.parse(value)]),
        ),
      );
    },

    async save(settings: SettingsDto) {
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

      return database.library.exclusive(async () => {
        if ('photoDirs' in settings) {
          const paths = await storage.validatePhotoDirs(settings.photoDirs);
          const sources = await Promise.all(
            paths.map(async (path) => ({
              path,
              runtimePath: await storage.source(path),
            })),
          );
          await database.library.configureSources(
            sources,
            Object.fromEntries(
              Object.entries(settings).map(([key, value]) => [key, JSON.stringify(value)]),
            ),
            storage.runtimePath,
          );
        } else {
          await database.transaction(async (dao) => {
            for (const [key, value] of Object.entries(settings))
              await dao.setting.setValue(key, JSON.stringify(value));
          });
        }
        const cleanupPending = await cleanupResources(database.library, dataRoot, warn);
        return { settings, cleanupPending };
      });
    },
  };
}

export type SettingService = ReturnType<typeof createSettingService>;
