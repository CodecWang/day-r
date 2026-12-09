import { settingsDtoSchema, settingsUpdateBodySchema } from '@day-r/dto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponses } from '../http-errors.ts';
import type { SettingService } from '../services/setting.ts';

export const settingRoutes: FastifyPluginAsyncZod<{ service: SettingService }> = async (
  api,
  { service },
) => {
  api.get(
    '/',
    {
      schema: { response: { 200: settingsDtoSchema, ...errorResponses } },
    },
    () => service.list(),
  );

  api.put(
    '/',
    {
      schema: {
        body: settingsUpdateBodySchema,
        response: { 200: settingsDtoSchema, ...errorResponses },
      },
    },
    (request) => service.save(request.body),
  );
};
