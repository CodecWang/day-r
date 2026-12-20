import { Prisma } from '../../generated/prisma/client.js';
import { libraryId } from './scope.js';

type SourceClient = Pick<Prisma.TransactionClient, 'contentSource'>;

export interface SourceRecord {
  id: number;
  path: string;
  managed?: boolean;
  enabled: boolean;
  revision: number;
  lastScannedAt: Date | null;
  lastScannedRevision: number | null;
  exclusions: string[];
}

export function reservedPath(path: string) {
  return /(?:^|[\\/])\.dayr-(?:private|trash)(?:[\\/]|$)/i.test(path);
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
      Library: { select: { managedPath: true } },
      enabled: true,
      revision: true,
      lastScannedAt: true,
      lastScannedRevision: true,
      Exclusions: { orderBy: { id: 'asc' }, select: { relativePath: true } },
    },
  });
  return rows
    .filter(({ path, Library }) => !reservedPath(path) || Library?.managedPath === path)
    .map(({ Exclusions, Library, ...row }) => ({
      ...row,
      ...(Library?.managedPath === row.path && { managed: true }),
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
  const reserved = ['.dayr-private/', '.dayr-trash/'].flatMap((segment) => [
    { relativePath: { startsWith: segment, mode: 'insensitive' as const } },
    { relativePath: { contains: '/' + segment, mode: 'insensitive' as const } },
  ]);
  return {
    OR: sources
      .filter((source) => source.enabled)
      .map(({ id, revision, exclusions }) => ({
        sourceId: id,
        // A concurrent change must not allow an outdated set of exclusions.
        Source: { libraryId: libraryId(), enabled: true, revision },
        NOT: [
          ...reserved,
          ...exclusions.map((path) => ({
            relativePath: { startsWith: path.replace(/[\\%_]/g, '\\$&') + '/' },
          })),
        ],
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

// Raw gallery queries use "Photo" p. Read enabled sources and exclusions in
// the same snapshot as the photos rather than transporting a list of IDs.
export function visibleFileSql(condition = Prisma.sql`TRUE`) {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM "PhotoFile" f JOIN "ContentSource" s ON s.id = f."sourceId"
    WHERE f."photoId" = p."photoId" AND s."libraryId" = p."libraryId" AND s.enabled
      AND f."relativePath" !~* '(^|/)[.]dayr-(private|trash)/'
      AND (s.path !~* '(^|/)[.]dayr-(private|trash)(/|$)' OR s.path = (
        SELECT "managedPath" FROM "Library" WHERE id = s."libraryId"
      ))
      AND NOT EXISTS (
        SELECT 1 FROM "ContentSourceExclusion" x
        WHERE x."sourceId" = s.id AND starts_with(f."relativePath", x."relativePath" || '/')
      ) AND ${condition}
  )`;
}

export function visiblePhotoSql() {
  return Prisma.sql`p."libraryId" = ${libraryId()} AND p."trashedAt" IS NULL AND ${visibleFileSql()}`;
}
