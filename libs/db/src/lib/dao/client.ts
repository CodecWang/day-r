import type { Prisma } from '../../../generated/prisma/client.js';

export type DaoClient = Pick<
  Prisma.TransactionClient,
  | 'album'
  | 'albumPhoto'
  | 'exif'
  | 'photo'
  | 'photoFile'
  | 'queueTask'
  | 'setting'
  | 'thumbnail'
  | 'tag'
  | 'photoTag'
  | '$queryRaw'
>;
