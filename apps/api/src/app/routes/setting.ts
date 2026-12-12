import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { settingsDtoSchema, settingsUpdateBodySchema, settingsSaveResultSchema } from '@day-r/dto';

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
        response: { 200: settingsSaveResultSchema, ...errorResponses },
      },
    },
    (request) => service.save(request.body),
  );
};
