import { z } from 'zod';

export const settingKeySchema = z.string().min(1).max(32);
export const settingsDtoSchema = z.record(settingKeySchema, z.json());
export const settingsUpdateBodySchema = settingsDtoSchema.refine(
  (settings) => {
    const count = Object.keys(settings).length;
    return count >= 1 && count <= 100;
  },
  { message: 'Provide between 1 and 100 settings' },
);

export type SettingsDto = z.infer<typeof settingsDtoSchema>;
export const settingsSaveResultSchema = z.strictObject({
  settings: settingsDtoSchema,
  cleanupPending: z.number().int().nonnegative(),
});
