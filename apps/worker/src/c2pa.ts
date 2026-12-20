import { createReadStream } from 'node:fs';

// Only read the main JPEG header, never entropy-coded pixels or appended images.
const headerLimit = 4 * 1024 * 1024;

async function jpegManifest(path: string) {
  let pending: Buffer = Buffer.alloc(0);
  let start = true;
  let instance: number | undefined;
  let expected = 0;
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(path, { end: headerLimit - 1 })) {
    pending = Buffer.concat([pending, chunk]);
    if (start) {
      if (pending.length < 2) continue;
      if (pending.readUInt16BE() !== 0xffd8) return;
      pending = pending.subarray(2);
      start = false;
    }
    while (pending.length >= 4) {
      if (pending[0] !== 0xff) return;
      const marker = pending[1];
      if (marker === 0xda || marker === 0xd9) return;
      if (marker === 0xff) {
        pending = pending.subarray(1);
        continue;
      }
      const end = pending.readUInt16BE(2) + 2;
      if (end < 4) return;
      if (end > pending.length) break;
      const segment = pending.subarray(4, end);
      pending = pending.subarray(end);
      if (marker !== 0xeb || segment.length < 16 || segment.readUInt16BE() !== 0x4a50) continue;
      const id = segment.readUInt16BE(2);
      const sequence = segment.readUInt32BE(4);
      const size = segment.readUInt32BE(8);
      if (instance === undefined) {
        if (
          sequence !== 1 ||
          segment.toString('ascii', 12, 16) !== 'jumb' ||
          segment.toString('ascii', 24, 28) !== 'c2pa'
        )
          continue;
        if (size > headerLimit) throw new RangeError('C2PA store exceeds the metadata limit');
        instance = id;
        expected = size;
      }
      if (id !== instance) continue;
      if (
        sequence !== chunks.length + 1 ||
        size !== expected ||
        segment.toString('ascii', 12, 16) !== 'jumb'
      )
        throw new RangeError('Invalid C2PA fragment sequence');
      // APP11 repeats the box length and type in every continuation fragment.
      const bytes = segment.subarray(sequence === 1 ? 8 : 16);
      chunks.push(bytes);
      length += bytes.length;
      if (length > expected) throw new RangeError('Invalid C2PA store length');
      if (length === expected) return Buffer.concat(chunks);
    }
  }
  if (instance !== undefined) throw new RangeError('Incomplete C2PA store');
  return undefined;
}

function* boxes(data: Buffer) {
  for (let i = 0; i < data.length;) {
    const size = data.readUInt32BE(i);
    if (size < 8 || size > data.length - i) throw new RangeError('Invalid JUMBF box size');
    yield { type: data.toString('ascii', i + 4, i + 8), data: data.subarray(i + 8, i + size) };
    i += size;
  }
}

function* children(parent: Buffer, label?: string) {
  for (const box of boxes(parent)) {
    if (box.type !== 'jumb') continue;
    const description = boxes(box.data).next().value;
    if (description?.type !== 'jumd') continue;
    if (label) {
      const bytes = description.data;
      if (!(bytes[16] & 2) || bytes.toString('utf8', 17, bytes.indexOf(0, 17)) !== label) continue;
    }
    yield box.data.subarray(8 + description.data.length);
  }
}

function* assertions(manifest: Buffer) {
  for (const store of children(manifest, 'c2pa')) {
    for (const claim of children(store)) {
      for (const group of children(claim, 'c2pa.assertions')) {
        yield* children(group, 'stds.exif');
      }
    }
  }
}

// Read metadata, not a signature/trust verdict. Multiple ingredients may
// describe different photos: don't guess when their original dates conflict.
export async function c2paOriginal(path: string) {
  const manifest = await jpegManifest(path);
  if (!manifest) return;
  let result: { date: string; offset?: string } | undefined;
  for (const exif of assertions(manifest)) {
    for (const box of boxes(exif)) {
      if (box.type !== 'json' || box.data.length > 256 * 1024) continue;
      const tags: unknown = JSON.parse(box.data.toString('utf8'));
      if (!tags || typeof tags !== 'object' || !('exif:DateTimeOriginal' in tags)) continue;
      const date = tags['exif:DateTimeOriginal'];
      const offset =
        'exif:OffsetTimeOriginal' in tags ? tags['exif:OffsetTimeOriginal'] : undefined;
      if (typeof date !== 'string') continue;
      if (result && (result.date !== date || result.offset !== offset)) return;
      result = { date, offset: typeof offset === 'string' ? offset : undefined };
    }
  }
  return result;
}
