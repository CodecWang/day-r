import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getApiOrigin, getWebPort } from '../src/lib/server-config.mjs';

const port = getWebPort();
getApiOrigin();
const [command, ...args] = process.argv.slice(2);
if (command !== 'dev' && command !== 'start') {
  throw new Error('Use dev or start to launch the web service');
}
const prefix = process.env.DAYR_DEV_TLS_PREFIX;
if (command === 'dev' && prefix) {
  args.push(
    '--hostname',
    basename(prefix),
    '--experimental-https',
    '--experimental-https-key',
    `${prefix}.key`,
    '--experimental-https-cert',
    `${prefix}.crt`,
    '--experimental-https-ca',
    join(dirname(prefix), 'dayr-ca.crt'),
  );
}
const require = createRequire(import.meta.url);
const child = spawn(
  process.execPath,
  [require.resolve('next/dist/bin/next'), command, '--port', String(port), ...args],
  { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' },
);
const signals = new Map(['SIGINT', 'SIGTERM'].map((signal) => [signal, () => child.kill(signal)]));
for (const [signal, handler] of signals) process.on(signal, handler);
child.once('error', (error) => {
  console.error('Web service could not start', error);
  process.exitCode = 1;
});
child.once('close', (code, signal) => {
  for (const [name, handler] of signals) process.off(name, handler);
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
