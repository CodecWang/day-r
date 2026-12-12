import { createDaos, createLibrary, type Library, type PrismaClient } from '@day-r/db';

export type ApiDaos = Pick<ReturnType<typeof createDaos>, 'album' | 'photo' | 'setting' | 'tag'>;

export interface Database {
  daos: ApiDaos;
  library: Library;
  transaction<T>(work: (daos: ApiDaos) => Promise<T>): Promise<T>;
}

export function createDatabase(client: PrismaClient): Database {
  return {
    daos: createDaos(client),
    library: createLibrary(client),
    transaction(work) {
      return client.$transaction((tx) => work(createDaos(tx)));
    },
  };
}
