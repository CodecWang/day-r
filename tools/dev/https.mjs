import { execFileSync, spawnSync } from 'node:child_process';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseEnv } from 'node:util';

import { createCA, createCert } from 'mkcert';

import { getWebPort } from '../../apps/web/src/lib/server-config.mjs';

const addresses = Object.values(networkInterfaces())
  .flat()
  .filter(
    (entry) =>
      entry.family === 'IPv4' &&
      !entry.internal &&
      /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(entry.address),
  )
  .map((entry) => entry.address);
const host = process.argv[2] ?? addresses[0];
if (!addresses.includes(host) || process.argv.length > 3) {
  throw new Error(
    `Run pnpm dev:https <local IPv4>. Available: ${addresses.join(', ') || 'none; connect to a private network first'}`,
  );
}
const port = getWebPort({ ...parseEnv(readFileSync('.env', 'utf8')), ...process.env });
const origin = new URL(`https://${host}:${port}`).origin;
const dir = join(homedir(), '.dayr', 'dev-https');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const caFile = join(dir, 'dayr-ca.crt');
const keyFile = join(dir, 'dayr-ca.key');
if (!existsSync(caFile) && !existsSync(keyFile)) {
  const ca = await createCA({
    organization: 'DayR Local Development',
    countryCode: 'XX',
    state: 'Local',
    locality: 'Local',
    validity: 730,
  });
  writeFileSync(keyFile, ca.key, { mode: 0o600, flag: 'wx' });
  writeFileSync(caFile, ca.cert, { flag: 'wx' });
}
const ca = { cert: readFileSync(caFile, 'utf8'), key: readFileSync(keyFile, 'utf8') };
const root = new X509Certificate(ca.cert);
if (root.validToDate <= new Date() || !root.checkPrivateKey(createPrivateKey(ca.key))) {
  throw new Error(`Invalid development CA. Remove trust and regenerate the files in ${dir}.`);
}
const server = await createCert({ ca, domains: [host, 'localhost'], validity: 30 });
const prefix = join(dir, host);
writeFileSync(`${prefix}.key`, server.key, { mode: 0o600 });
writeFileSync(`${prefix}.crt`, server.cert);

if (process.platform === 'darwin') {
  const security = '/usr/bin/security';
  const verify = ['verify-cert', '-L', '-p', 'ssl', '-n', 'localhost', '-c', `${prefix}.crt`];
  const check = spawnSync(security, verify);
  if (check.error) throw check.error;
  if (check.status !== 0) {
    // Verify the leaf against our own CA before offering a persistent trust change.
    execFileSync(security, [...verify, '-r', caFile]);
    let approved = false;
    if (process.stdin.isTTY && !process.env.CI) {
      console.log(`DayR CA: ${caFile}\nSHA-256: ${root.fingerprint256}`);
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try {
        const answer = await prompt.question(
          'Trust certificates issued by this CA for SSL in your macOS login keychain? [y/N] ',
        );
        approved = /^y(es)?$/i.test(answer.trim());
      } finally {
        prompt.close();
      }
    }
    if (approved) {
      execFileSync(
        security,
        [
          'add-trusted-cert',
          '-r',
          'trustRoot',
          '-p',
          'ssl',
          '-k',
          join(homedir(), 'Library', 'Keychains', 'login.keychain-db'),
          caFile,
        ],
        { stdio: 'inherit' },
      );
      execFileSync(security, verify);
      console.log('DayR development certificate verified by macOS.');
    } else {
      console.warn('macOS does not trust the DayR CA. Trust it before using HTTPS on this Mac.');
    }
  }
}

console.log(`Trusted LAN only. Available IPs: ${addresses.join(', ')}`);
console.log(`Trust only ${caFile} on the test device. Never share .key files.`);
const cli = process.env.npm_execpath;
if (!cli) throw new Error('Run with pnpm dev:https.');
const script = /\.[cm]?js$/i.test(cli);
const result = spawnSync(script ? process.execPath : cli, script ? [cli, 'dev'] : ['dev'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    BETTER_AUTH_URL: origin,
    DAYR_DEV_TLS_PREFIX: prefix,
    WEB_PORT: String(port),
  },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
