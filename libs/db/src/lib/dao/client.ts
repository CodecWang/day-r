import type { Prisma } from '../../../generated/prisma/client.js';

export type DaoClient = Pick<
  Prisma.TransactionClient,
  | 'album'
  | 'albumPhoto'
  | 'contentSource'
  | 'exif'
  | 'photo'
  | 'photoFile'
  | 'queueTask'
  | 'thumbnail'
  | 'tag'
  | 'photoTag'
  | '$queryRaw'
>;
