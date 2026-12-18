import type { Prisma } from '../../generated/prisma/client.js';
import { libraryId } from './scope.js';

type SourceClient = Pick<Prisma.TransactionClient, 'contentSource'>;

export interface SourceRecord {
  id: number;
  path: string;
  enabled: boolean;
  allowFileDeletion?: boolean;
  revision: number;
  lastScannedAt: Date | null;
  lastScannedRevision: number | null;
  exclusions: string[];
}

export async function readSources(
  client: SourceClient,
  where?: Prisma.ContentSourceWhereInput,
): Promise<SourceRecord[]> {
  const rows = await client.contentSource.findMany({
    where: { ...where, libraryId: libraryId() },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      path: true,
      enabled: true,
      allowFileDeletion: true,
      revision: true,
      lastScannedAt: true,
      lastScannedRevision: true,
      Exclusions: { orderBy: { id: 'asc' }, select: { relativePath: true } },
    },
  });
  return rows.map(({ Exclusions, ...row }) => ({
    ...row,
    exclusions: Exclusions.map(({ relativePath }) => relativePath),
  }));
}

export type SourceVersion = Pick<SourceRecord, 'id' | 'revision'>;

export function sameSourceVersions(sources: SourceVersion[], versions: SourceVersion[]) {
  return (
    sources.length === versions.length &&
    sources.every((source) =>
      versions.some((item) => item.id === source.id && item.revision === source.revision),
    )
  );
}

export function fileScope(sources: SourceRecord[]): Prisma.PhotoFileWhereInput {
  return {
    OR: sources
      .filter((source) => source.enabled)
      .map(({ id, revision, exclusions }) => ({
        sourceId: id,
        // A concurrent change must not allow an outdated set of exclusions.
        Source: { libraryId: libraryId(), enabled: true, revision },
        NOT: exclusions.map((path) => ({
          relativePath: { startsWith: path.replace(/[\\%_]/g, '\\$&') + '/' },
        })),
      })),
  };
}

// Source eligibility is also used to check whether a trashed photo can be restored.
export async function visibleFiles(client: SourceClient): Promise<Prisma.PhotoFileWhereInput> {
  return fileScope(await readSources(client, { enabled: true }));
}

export async function visiblePhotos(client: SourceClient): Promise<Prisma.PhotoWhereInput> {
  return {
    libraryId: libraryId(),
    trashedAt: null,
    PhotoFile: { some: await visibleFiles(client) },
  };
}
