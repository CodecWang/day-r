import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const semanticModelFolder = 'chinese-clip-rn50';

// Pinned exporter output, not a manifest supplied alongside the weights.
export const semanticFiles = {
  'vocab.txt': [109540, '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'],
  'image.onnx': [153561606, '4344ea5b94096c3719f2987e22463b724688a42b45643cfffd9fe3697c0e7123'],
  'text.onnx': [154746869, '3e83740a05a9ce46f5b106c016f17bea6392a8780afa46b2f72aa91a8eca7731'],
} as const;
type Name = keyof typeof semanticFiles;
const names = Object.keys(semanticFiles) as Name[];
export class InvalidSemanticModel extends Error {}

async function filePath(directory: string, name: Name) {
  const path = join(directory, semanticModelFolder, name);
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!stat) throw new InvalidSemanticModel(`Missing semantic model: ${name}`);
  if (!stat.isFile() || stat.size !== semanticFiles[name][0])
    throw new InvalidSemanticModel(`Invalid semantic model: ${name}`);
  return path;
}

// Status polling only checks file metadata. Activation and inference verify the bytes.
export async function semanticFilesPresent(directory: string) {
  try {
    for (const name of names) await filePath(directory, name);
    return true;
  } catch (error) {
    if (error instanceof InvalidSemanticModel) return false;
    throw error;
  }
}

export function checkedSemanticFile(
  directory: string,
  name: Name,
  load: true,
): Promise<Buffer<ArrayBuffer>>;
export function checkedSemanticFile(directory: string, name: Name, load: false): Promise<undefined>;
export async function checkedSemanticFile(directory: string, name: Name, load: boolean) {
  const path = await filePath(directory, name);
  const hash = createHash('sha256');
  const bytes = load ? await readFile(path) : undefined;
  if (bytes) hash.update(bytes);
  else for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== semanticFiles[name][1])
    throw new InvalidSemanticModel(`Invalid semantic model: ${name}`);
  return bytes;
}

export async function verifySemanticModel(directory: string) {
  for (const name of names) await checkedSemanticFile(directory, name, false);
}
