import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Readable } from 'node:stream';

import { Zip, ZipPassThrough } from 'fflate';

import { currentMember } from '@day-r/db';
import {
  maxDownloadBytes,
  maxDownloadPhotos,
  type PrepareDownloadInput,
  type PreparedDownload,
} from '@day-r/dto';

import type { ApiDaos } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';
import type { openOriginal } from './originals.ts';

type ResolveOriginal = (photoId: string) => ReturnType<typeof openOriginal>;
type Entry = { photoId: string; filename: string; hash: string; size: number };
type Ticket = {
  userId: number;
  libraryId: number;
  expires: number;
  filename: string;
  entries: Entry[];
};

export function safeName(name: string) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '');
  if (!clean) return 'Photo';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean) ? `_${clean}` : clean;
}

function uniqueName(name: string, used: Set<string>) {
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length);
  let candidate = name;
  for (let n = 2; used.has(candidate.normalize().toLowerCase()); n++) {
    candidate = `${stem} (${n})${extension}`;
  }
  used.add(candidate.normalize().toLowerCase());
  return candidate;
}

export async function reopen(resolve: ResolveOriginal, entry: Entry) {
  const file = await resolve(entry.photoId);
  if (!file || file.hash !== entry.hash || file.size !== entry.size) {
    await file?.handle.close();
    throw new NotFoundError('Original');
  }
  return file;
}

async function* archive(resolve: ResolveOriginal, entries: Entry[]) {
  // ZipPassThrough emits synchronously. Drain each chunk before reading more.
  const pending: Uint8Array[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    pending.push(data);
  });
  try {
    for (const entry of entries) {
      const { handle } = await reopen(resolve, entry);
      try {
        const file = new ZipPassThrough(entry.filename);
        zip.add(file);
        let bytes = 0;
        for await (const chunk of handle.createReadStream({ start: 0 })) {
          bytes += chunk.length;
          if (bytes > entry.size) throw new Error('Original grew during download');
          file.push(chunk);
          yield* pending.splice(0);
        }
        if (bytes !== entry.size) throw new Error('Incomplete original during download');
        file.push(new Uint8Array(), true);
        yield* pending.splice(0);
      } finally {
        await handle.close();
      }
    }
    zip.end();
    yield* pending;
  } finally {
    zip.terminate();
  }
}

export function streamArchive(resolve: ResolveOriginal, entries: Entry[]) {
  return Readable.from(archive(resolve, entries), { objectMode: false });
}

export function createDownloads(daos: ApiDaos) {
  const tickets = new Map<string, Ticket>();
  return {
    async prepare(
      { photoIds, albumId, timestamp }: PrepareDownloadInput,
      resolve: ResolveOriginal,
    ): Promise<PreparedDownload | 'limit' | 'busy'> {
      if (photoIds.length > maxDownloadPhotos) return 'limit';
      const { userId, libraryId } = currentMember();
      let title = 'Photos';
      if (albumId) {
        const album = await daos.album.findByAlbumId(albumId);
        if (!album) throw new NotFoundError('Album');
        title = safeName(album.title);
      }
      const entries: Entry[] = [];
      const names = new Set<string>();
      let totalBytes = 0;
      for (const photoId of photoIds) {
        const file = await resolve(photoId);
        if (!file) continue;
        await file.handle.close();
        totalBytes += file.size;
        if (totalBytes > maxDownloadBytes) return 'limit';
        entries.push({
          photoId,
          filename: uniqueName(safeName(file.filename), names),
          size: file.size,
          hash: file.hash,
        });
      }
      if (!entries.length) throw new NotFoundError('Originals');
      const now = Date.now();
      let owned = 0;
      for (const [id, ticket] of tickets) {
        if (ticket.expires <= now) tickets.delete(id);
        else if (ticket.userId === userId) owned++;
      }
      if (tickets.size >= 256 || owned >= 16) return 'busy';
      const expires = now + 5 * 60_000;
      const downloadId = randomUUID();
      const filename =
        entries.length === 1 ? entries[0].filename : `DayR-${title}-${timestamp}.zip`;
      tickets.set(downloadId, { userId, libraryId, expires, filename, entries });
      return {
        downloadId,
        filename,
        totalBytes,
        available: entries.length,
        unavailable: photoIds.length - entries.length,
        expiresAt: new Date(expires).toISOString(),
      };
    },
    get(id: string) {
      const { userId, libraryId } = currentMember();
      const ticket = tickets.get(id);
      if (
        !ticket ||
        ticket.expires <= Date.now() ||
        ticket.userId !== userId ||
        ticket.libraryId !== libraryId
      ) {
        throw new NotFoundError('Download');
      }
      return ticket;
    },
  };
}
