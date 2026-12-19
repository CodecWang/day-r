import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function dynamicFiles(appDir) {
  const files = new Set();
  for (const path of readdirSync(appDir, { recursive: true })) {
    if (!path.endsWith('/react-loadable-manifest.json')) continue;
    const manifest = JSON.parse(readFileSync(join(appDir, path), 'utf8'));
    for (const entry of Object.values(manifest)) {
      assert(Array.isArray(entry.files), `Invalid dynamic import manifest: ${path}`);
      for (const file of entry.files) {
        if (file.endsWith('.js')) files.add(`/_next/${file}`);
      }
    }
  }
  return files;
}

// Only an explicit dynamic import can qualify. A request on any measured
// page (including prefetch) always takes precedence over the manifest.
export function deferredIndexes(jsUrls, dynamic, requested) {
  return jsUrls.flatMap((url, index) => (dynamic.has(url) && !requested.has(url) ? [index] : []));
}
