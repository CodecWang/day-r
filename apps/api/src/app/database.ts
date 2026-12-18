import type { FastifyRequest } from 'fastify';

import {
  createDaos,
  createLibrary,
  type MemberScope,
  type Library,
  type PrismaClient,
} from '@day-r/db';
import type { StorageConfig } from '@day-r/queue';

import { createDeletionService } from './services/deletion.ts';
import { createPeopleService } from './services/people.ts';

export type ApiDaos = Pick<ReturnType<typeof createDaos>, 'album' | 'photo' | 'tag'>;

export interface Database {
  membership(request: FastifyRequest): Promise<MemberScope | null | 'forbidden'>;
  people: ReturnType<typeof createPeopleService>;
  deletion: ReturnType<typeof createDeletionService>;
  daos: ApiDaos;
  library: Library;
  transaction<T>(work: (daos: ApiDaos) => Promise<T>): Promise<T>;
}

export function createDatabase(
  client: PrismaClient,
  membership: Database['membership'],
  storage: StorageConfig,
): Database {
  const library = createLibrary(client);
  return {
    membership,
    deletion: createDeletionService(client, library, storage),
    people: createPeopleService(client),
    daos: createDaos(client),
    library,
    transaction(work) {
      return client.$transaction((tx) => work(createDaos(tx)));
    },
  };
}
