import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { connect, createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { getApiOrigin, getWebPort } from '../src/lib/server-config.mjs';

const port = getWebPort();
getApiOrigin();
const [command, ...args] = process.argv.slice(2);
if (command !== 'dev' && command !== 'start') {
  throw new Error('Use dev or start to launch the web service');
}
const prefix = command === 'dev' && process.env.DAYR_DEV_TLS_PREFIX;
if (prefix) {
  const host = basename(prefix);
  // Forward TLS unchanged (including HMR) without listening on unrelated interfaces.
  const loopback = createServer((socket) => {
    const upstream = connect({ host, port });
    socket.unref();
    upstream.unref();
    pipeline(socket, upstream, socket, (error) => {
      if (error && !['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'].includes(error.code)) {
        console.error('Local HTTPS connection failed', error);
      }
    });
  });
  loopback.listen(port, '127.0.0.1');
  await once(loopback, 'listening');
  loopback.unref();
  args.push(
    '--hostname',
    host,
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
  {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    stdio: ['inherit', prefix ? 'pipe' : 'inherit', 'inherit'],
  },
);
if (child.stdout && prefix) {
  // Next only knows the LAN listener, not the loopback forwarder.
  const networkUrl = `https://${basename(prefix)}:${port}`;
  createInterface({ input: child.stdout }).on('line', (line) => {
    console.log(
      line.startsWith('- Local:') ? line.replace(networkUrl, `https://localhost:${port}`) : line,
    );
  });
}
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
