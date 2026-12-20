import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseEnv, styleText } from 'node:util';

const doctor = process.argv.includes('--doctor');
const file = '.env';
const schema = 'libs/db/prisma/schema.sql';
let warnings = 0;
let failures = 0;

function step(message) {
  console.log(`\n${styleText('cyan', '›')} ${styleText('bold', message)}`);
}

function result(name, detail, status = 'pass') {
  const [mark, color] = { pass: ['✓', 'green'], warn: ['!', 'yellow'], fail: ['✗', 'red'] }[status];
  const stream = status === 'pass' ? process.stdout : process.stderr;
  stream.write(`  ${styleText(color, mark, { stream })} ${name.padEnd(16)} ${detail}\n`);
}

const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' });
const output = (command, ...args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5000,
  }).trim();

async function confirm(message) {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      `  ${styleText('cyan', '?')} ${message} ${styleText('bold', '[y/N]')} `,
    );
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

function createConfig() {
  const password = randomBytes(24).toString('hex');
  const root = resolve('data/dev');
  if (/['$\r\n]/.test(root)) throw new Error('Configure storage paths manually in .env');
  const settings = [
    `DAYR_DEV_ID=${randomBytes(6).toString('hex')}`,
    `DAYR_DEV_PASSWORD=${password}`,
    `DAYR_DEV_ADMIN_PASSWORD=${randomBytes(24).toString('hex')}`,
    `DATABASE_URL=postgresql://dayr:${password}@127.0.0.1:15432/dayr`,
    'REDIS_URL=redis://127.0.0.1:16379',
    `LIBRARY_TIME_ZONE=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `APP_DATA_ROOT='${root}/appdata'`,
    `STORAGE_DIRS='${JSON.stringify([{ path: `${root}/photos` }])}'`,
  ];
  writeFileSync(file, `${settings.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
}

async function checkDatabase(env) {
  const { Client } = createRequire(resolve('libs/db/package.json'))('pg');
  const url = URL.parse(env.DATABASE_URL);
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) || url.pathname.length < 2)
    throw new Error('Use a PostgreSQL DATABASE_URL.');
  const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  await db.connect();
  try {
    const { rows } = await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    const tables = rows.map(({ tablename }) => tablename);
    if (!tables.length) {
      if (
        doctor ||
        process.exitCode ||
        !(await confirm(`Initialize empty database ${url.host}${url.pathname} with ${schema}?`))
      )
        throw new Error('Empty database. Run pnpm dev:setup interactively to initialize it.');
      await db.query(readFileSync(schema, 'utf8'));
    } else {
      const expected = readFileSync(schema, 'utf8').matchAll(/^CREATE TABLE "([^"]+)"/gm);
      const missing = Array.from(expected, (match) => match[1]).filter(
        (name) => !tables.includes(name),
      );
      if (missing.length)
        throw new Error(
          `Non-empty database missing ${missing.join(', ')}. No schema changes made.`,
        );
    }
    const vector = await db.query(`SELECT format_type(atttypid, atttypmod) AS type
      FROM pg_attribute WHERE attrelid = '"PhotoEmbedding"'::regclass AND attname = 'vector'`);
    if (vector.rows[0]?.type !== 'halfvec(1024)')
      throw new Error('Upgrade the PostgreSQL schema first. See libs/db/README.md.');
    const {
      rows: [admin],
    } = await db.query(
      `SELECT EXISTS(SELECT 1 FROM "AuthUser" WHERE "appUserId" = 1) AS claimed,
              EXISTS(SELECT 1 FROM "AdminSetup" WHERE "userId" = 1 AND "expiresAt" > CURRENT_TIMESTAMP) AS pending
       FROM "User" WHERE id = 1 AND "systemAdmin"`,
    );
    if (!admin) throw new Error('Missing default administrator. Check the development schema.');
    return admin;
  } finally {
    await db.end();
  }
}

async function checkRedis(env) {
  const { createClient } = createRequire(resolve('libs/queue/package.json'))('redis');
  if (!env.REDIS_URL) throw new Error('Missing REDIS_URL');
  const client = createClient({
    url: env.REDIS_URL,
    socket: { reconnectStrategy: false, connectTimeout: 5000 },
  });
  let connectionError;
  client.on('error', (error) => {
    connectionError = error;
  });
  await client.connect();
  try {
    await client.ping();
    const policy = await client.configGet('maxmemory-policy');
    if (connectionError) throw connectionError;
    if (policy['maxmemory-policy'] !== 'noeviction')
      throw new Error('Redis requires maxmemory-policy noeviction');
    return 'Connected · noeviction';
  } finally {
    if (client.isOpen) client.destroy();
  }
}

async function checkHeic(env) {
  const helper = env.DAYR_HEIC_PATH || 'dayr-heic';
  try {
    return output(helper, '--check');
  } catch (error) {
    if (doctor || env.DAYR_HEIC_PATH || error.code !== 'ENOENT') throw error;
  }
  const install =
    process.platform === 'darwin'
      ? ['brew', 'install', 'pkgconf', 'libheif']
      : [
          ...(process.getuid() === 0 ? [] : ['sudo', '-A']),
          'apt-get',
          'install',
          'gcc',
          'libc6-dev',
          'pkg-config',
          'libheif-dev',
          'libheif-plugin-libde265',
        ];
  try {
    output('cc', '--version');
    output('pkg-config', '--exists', 'libheif');
  } catch (error) {
    if (process.platform === 'linux' && !existsSync('/etc/debian_version')) throw error;
    if (!(await confirm(`Install optional HEIC dependencies using ${install.join(' ')}?`)))
      throw error;
    run(...install);
  }
  const flags = output('pkg-config', '--cflags', '--libs', 'libheif').split(/\s+/);
  step('Building the local HEIC decoder');
  run('cc', '-O2', 'apps/worker/tools/dayr-heic.c', '-o', 'node_modules/.bin/dayr-heic', ...flags);
  return output(helper, '--check');
}

async function check(name, action, optional = false) {
  try {
    const detail = await action();
    result(name, detail);
  } catch (error) {
    const reason =
      {
        ECONNREFUSED: `Connection refused · check ${name} is running`,
        ENOENT: `${error.path || 'Required file'} not found`,
        EACCES: 'Permission denied',
      }[error.code] ||
      error.code ||
      error.message;
    result(name, reason, optional ? 'warn' : 'fail');
    if (optional) {
      warnings++;
      console.error('    HEIC unavailable. Other formats still work. See apps/worker/README.md.');
    } else {
      failures++;
      process.exitCode = 1;
    }
  }
}

async function main() {
  const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
  if (
    !process.version.startsWith('v26.') ||
    !globalThis.Temporal ||
    !process.env.npm_config_user_agent?.startsWith(`${packageManager.replace('@', '/')} `)
  )
    throw new Error(`Use Node 26 and ${packageManager}`);
  if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Use macOS, Linux or WSL2');
  console.log(
    styleText(
      'dim',
      `  ${process.platform}/${process.arch} · Node ${process.version} · ${packageManager}`,
    ),
  );
  const existing = existsSync(file);
  if (!doctor) {
    step('Installing workspace dependencies');
    run('pnpm', 'install', '--frozen-lockfile');
    if (!existing) createConfig();
  }
  if (!existsSync(file)) throw new Error('Missing .env. Run pnpm dev:setup or copy .env.example.');
  const settings = parseEnv(readFileSync(file, 'utf8'));
  const env = { ...settings, ...process.env };
  if (settings.DAYR_DEV_ID) {
    for (const key of [
      'DAYR_DEV_ID',
      'DAYR_DEV_PASSWORD',
      'DAYR_DEV_ADMIN_PASSWORD',
      'DATABASE_URL',
      'REDIS_URL',
    ]) {
      if (settings[key] !== env[key])
        throw new Error(`Unset ${key} before using managed development services.`);
    }
    if (env.COMPOSE_PROJECT_NAME)
      throw new Error('Unset COMPOSE_PROJECT_NAME for development services.');
  }
  if (settings.DAYR_DEV_ID && !doctor) {
    step('Starting PostgreSQL and Redis with Docker Compose');
    run(
      'docker',
      'compose',
      '--env-file',
      file,
      '-f',
      'tools/dev/compose.yaml',
      'up',
      '-d',
      '--wait',
    );
  }
  if (!doctor) {
    step('Generating Prisma Client and building shared libraries');
    run('pnpm', '--filter', '@day-r/db', 'exec', 'prisma', 'generate');
    run('pnpm', 'nx', 'run-many', '-t', 'build', '-p', 'db', 'queue');
  }
  step('Environment checks');
  result(
    'Configuration',
    `${existing ? 'Using' : 'Created'} .env · ${settings.DAYR_DEV_ID ? 'Docker Compose' : 'external services'}`,
  );
  await check('Workspace', () => {
    accessSync('node_modules/.bin/nx', constants.X_OK);
    accessSync('libs/db/generated/prisma/client.ts');
    return 'Nx and Prisma Client available';
  });
  await check('Storage', async () => {
    const { storageEnvSchema } = await import('../../libs/queue/dist/index.js');
    const { appDataRoot, storageDirs } = storageEnvSchema.parse(env);
    const zone = new Intl.DateTimeFormat('en', {
      timeZone: env.LIBRARY_TIME_ZONE ?? 'Asia/Shanghai',
    }).resolvedOptions().timeZone;
    for (const dir of [appDataRoot, ...storageDirs]) {
      if (
        !doctor &&
        (dir === appDataRoot || (settings.DAYR_DEV_ID && dir === resolve('data/dev/photos')))
      )
        mkdirSync(dir, { recursive: true });
      if (!statSync(dir).isDirectory()) throw new Error(`Not a directory: ${dir}`);
      accessSync(dir, constants.R_OK | constants.X_OK | (dir === appDataRoot ? constants.W_OK : 0));
    }
    return `${storageDirs.length} photo ${storageDirs.length === 1 ? 'directory' : 'directories'} · ${zone}`;
  });
  await check('Redis', () => checkRedis(env));
  await check('HEIC', () => checkHeic(env), true);
  await check('PostgreSQL', async () => {
    const admin = await checkDatabase(env);
    if (admin.claimed) return 'Connected · administrator configured';
    if (admin.pending) return 'Setup code active · pnpm auth:setup replaces it';
    if (
      doctor ||
      process.exitCode ||
      (!settings.DAYR_DEV_ID &&
        !(await confirm('Issue a setup code for this development database?')))
    )
      return 'Administrator unclaimed · run pnpm auth:setup';
    step('Creating a one-time administrator code');
    run('pnpm', 'auth:setup');
    return 'Use the code above within 15 minutes';
  });
  console.log();
  if (failures) {
    console.error(
      styleText(
        'red',
        `  ${failures} required ${failures === 1 ? 'check failed' : 'checks failed'}.`,
        { stream: process.stderr },
      ),
    );
    console.error('  Fix the errors above, then run pnpm dev:setup.');
  } else {
    console.log(
      styleText(
        warnings ? 'yellow' : 'green',
        warnings ? '  Ready without HEIC.' : '  All checks passed.',
      ),
    );
    if (!doctor)
      console.log(
        `  Next: ${styleText('bold', 'pnpm dev')} → http://localhost:${env.WEB_PORT || 1224}`,
      );
  }
}

console.log(
  `\n  ${styleText(['bold', 'cyan'], 'DayR')}  ${doctor ? 'Development diagnostics' : 'Development setup'}`,
);
main().catch((error) => {
  result(doctor ? 'Diagnostics' : 'Setup stopped', error.message, 'fail');
  process.exitCode = 1;
});
