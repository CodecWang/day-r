import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export function mediaPaths(root: string) {
  if (!isAbsolute(root)) {
    throw new Error('MEDIA_ROOT must be an absolute path shared by API and worker');
  }
  return {
    root: resolve(root),
    uploads: join(root, 'uploads'),
    originals: join(root, 'originals'),
    thumbnails: join(root, 'thumbnails'),
  };
}

export function resolveWithin(root: string, filePath: string) {
  const resolved = resolve(root, filePath);
  const child = relative(resolve(root), resolved);
  if (!child || child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    throw new Error('File path must remain inside its storage directory');
  }
  return resolved;
}
