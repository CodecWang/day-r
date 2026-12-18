import type { Prisma } from '../../../generated/prisma/client.js';

export type DaoClient = Pick<
  Prisma.TransactionClient,
  | 'album'
  | 'albumPin'
  | 'albumPhoto'
  | 'contentSource'
  | 'exif'
  | 'photo'
  | 'photoRating'
  | 'photoFile'
  | 'queueTask'
  | 'thumbnail'
  | 'tag'
  | 'photoTag'
  | '$queryRaw'
  | '$executeRaw'
>;
