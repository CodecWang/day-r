import { cpSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

// Follow pnpm's installed links rather than copying the entire virtual store.
// A store entry includes the package and its own dependency links.
const entries = new Set(['apps/api', 'apps/worker']);
const store = 'node_modules/.pnpm/';
const onnx = realpathSync('apps/worker/node_modules/onnxruntime-node/bin/napi-v6');
const prisma = realpathSync('libs/db/node_modules/@prisma/client/runtime');
const auth = realpathSync('apps/api/node_modules/better-auth');
const authPeers = JSON.parse(readFileSync(join(auth, 'package.json'), 'utf8')).peerDependenciesMeta;

function include(path) {
  const name = basename(path);
  if (name.endsWith('.map') || name.endsWith('.d.ts') || name.endsWith('.d.mts')) return false;
  if (path.startsWith(`${onnx}/`)) {
    const [os, arch] = relative(onnx, path).split('/');
    return os === 'linux' && (!arch || arch === process.arch);
  }
  if (path.startsWith(`${prisma}/`) && name.startsWith('query_compiler_')) {
    return name.includes('.postgresql.');
  }
  if (lstatSync(path).isSymbolicLink()) {
    // The API uses the Prisma adapter, not Better Auth's optional database or UI drivers.
    if (dirname(path) === dirname(auth) && authPeers[name]?.optional) return false;
    // Optional peers of Better Auth and Prisma Client, not backend runtime dependencies.
    if (path.startsWith(join(process.cwd(), store)) && (name === 'prisma' || name === 'next')) {
      return false;
    }
    const target = relative(process.cwd(), realpathSync(path));
    if (target.startsWith(store)) entries.add(target.slice(0, target.indexOf('/', store.length)));
    else if (target.startsWith('libs/')) entries.add(target);
    else throw new Error(`Unexpected dependency link: ${path} -> ${target}`);
  }
  return true;
}

for (const entry of entries) {
  cpSync(join(process.cwd(), entry), join('/runtime', entry), {
    recursive: true,
    verbatimSymlinks: true,
    filter: include,
  });
}
