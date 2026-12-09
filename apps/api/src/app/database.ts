import { createDaos, type PrismaClient } from '@day-r/db';

export type ApiDaos = Pick<ReturnType<typeof createDaos>, 'album' | 'photo' | 'setting'>;

export interface Database {
  daos: ApiDaos;
  transaction<T>(work: (daos: ApiDaos) => Promise<T>): Promise<T>;
}

export function createDatabase(client: PrismaClient): Database {
  return {
    daos: createDaos(client),
    transaction(work) {
      return client.$transaction((tx) => work(createDaos(tx)));
    },
  };
}
