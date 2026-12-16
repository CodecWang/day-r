import type { FastifyRequest } from 'fastify';

import {
  createDaos,
  createLibrary,
  type MemberScope,
  type Library,
  type PrismaClient,
} from '@day-r/db';

import { createPeopleService } from './services/people.ts';

export type ApiDaos = Pick<ReturnType<typeof createDaos>, 'album' | 'photo' | 'tag'>;

export interface Database {
  membership(request: FastifyRequest): Promise<MemberScope | null | 'forbidden'>;
  people: ReturnType<typeof createPeopleService>;
  daos: ApiDaos;
  library: Library;
  transaction<T>(work: (daos: ApiDaos) => Promise<T>): Promise<T>;
}

export function createDatabase(client: PrismaClient, membership: Database['membership']): Database {
  return {
    membership,
    people: createPeopleService(client),
    daos: createDaos(client),
    library: createLibrary(client),
    transaction(work) {
      return client.$transaction((tx) => work(createDaos(tx)));
    },
  };
}
