import {
  createDaos,
  createLibrary,
  resolveMembership,
  type Library,
  type PrismaClient,
} from '@day-r/db';

import { createPeopleService } from './services/people.ts';

export type ApiDaos = Pick<ReturnType<typeof createDaos>, 'album' | 'photo' | 'tag'>;

export interface Database {
  membership(): ReturnType<typeof resolveMembership>;
  people: ReturnType<typeof createPeopleService>;
  daos: ApiDaos;
  library: Library;
  transaction<T>(work: (daos: ApiDaos) => Promise<T>): Promise<T>;
}

export function createDatabase(client: PrismaClient): Database {
  return {
    membership: () => resolveMembership(client),
    people: createPeopleService(client),
    daos: createDaos(client),
    library: createLibrary(client),
    transaction(work) {
      return client.$transaction((tx) => work(createDaos(tx)));
    },
  };
}
