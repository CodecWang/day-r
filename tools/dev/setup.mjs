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
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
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

const windows = process.platform === 'win32';
function run(command, ...args) {
  // Invoke the active pnpm CLI directly, not a Windows .cmd shim through a shell.
  if (windows && command === 'pnpm') {
    const cli = process.env.npm_execpath;
    if (!cli) throw new Error('Run setup with pnpm dev:setup.');
    if (/\.[cm]?js$/i.test(cli)) {
      args.unshift(cli);
      command = process.execPath;
    } else {
      command = cli;
    }
  }
  execFileSync(command, args, { stdio: 'inherit' });
}
const output = (command, ...args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5000,
  }).trim();

async function ask(message, fallback = '', hidden = false) {
  const suffix = fallback ? ` ${styleText('bold', `[${fallback}]`)}` : '';
  const label = `  ${styleText('cyan', '?')} ${message}${suffix} `;
  // Keep readline's terminal editing, but never echo a password or its redraws.
  const prompt = createInterface({
    input: process.stdin,
    output: hidden
      ? new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
        })
      : process.stdout,
    terminal: true,
  });
  const controller = new AbortController();
  prompt.once('SIGINT', () => controller.abort());
  prompt.once('close', () => controller.abort());
  try {
    if (hidden) process.stdout.write(label);
    const answer = await prompt.question(hidden ? '' : label, { signal: controller.signal });
    return hidden ? answer : answer.trim() || fallback;
  } finally {
    prompt.close();
    if (hidden) console.log();
  }
}

async function confirm(message) {
  return process.stdin.isTTY && /^y(es)?$/i.test(await ask(message, 'y/N'));
}

async function serviceUrl(postgres) {
  step(
    postgres ? 'PostgreSQL · existing development database' : 'Redis · dedicated development queue',
  );
  const host = await ask('Host', '127.0.0.1');
  const ip = isIP(host);
  if (!ip && !/^[a-z0-9_][a-z0-9_.-]*$/i.test(host))
    throw new Error('Enter a hostname or IP address without a scheme or port.');
  const port = await ask('Port', postgres ? '5432' : '6379');
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
    throw new Error('Use a port from 1 to 65535.');
  const address = ip === 6 ? `[${host}]` : host;
  const database = postgres ? await ask('Database', 'dayr') : '';
  if (database === '.' || database === '..' || database.includes('/'))
    throw new Error('Invalid database name.');
  const user = postgres ? await ask('Username', 'dayr') : await ask('Username (optional)');
  const password = await ask('Password (hidden, Enter for none)', '', true);
  const encode = (value) => encodeURIComponent(value).replaceAll("'", '%27');
  const credentials = user || password ? `${encode(user)}:${encode(password)}@` : '';
  return `${postgres ? 'postgresql' : 'redis'}://${credentials}${address}:${port}/${encode(database)}`;
}

async function configureServices() {
  let choice = '1';
  if (process.stdin.isTTY) {
    step('Choose development services');
    console.log('    1  Start dedicated Docker Compose services (recommended)');
    console.log('    2  Connect to existing PostgreSQL and Redis');
    console.log('    3  Create .env from .env.example and edit it manually');
    do {
      choice = await ask('Choose 1, 2 or 3', '1');
    } while (!['1', '2', '3'].includes(choice));
  }
  if (choice === '3') {
    writeFileSync(file, readFileSync('.env.example'), { flag: 'wx', mode: 0o600 });
    console.log('  Edit .env, then rerun pnpm dev:setup. No services started.');
    return;
  }
  if (process.env.DATABASE_URL || process.env.REDIS_URL)
    throw new Error('Unset DATABASE_URL and REDIS_URL or configure .env manually before setup.');
  if (choice === '2') {
    console.log('  Use development services only. Never share a production database or queue.');
    console.log('  For containers, enter ports published to this host. For TLS, use manual setup.');
    const database = await serviceUrl(true);
    const redis = await serviceUrl(false);
    return [`DATABASE_URL=${database}`, `REDIS_URL=${redis}`];
  }
  const password = randomBytes(24).toString('hex');
  return [
    `DAYR_DEV_ID=${randomBytes(6).toString('hex')}`,
    `DAYR_DEV_PASSWORD=${password}`,
    `DAYR_DEV_ADMIN_PASSWORD=${randomBytes(24).toString('hex')}`,
    `DATABASE_URL=postgresql://dayr:${password}@127.0.0.1:15432/dayr`,
    'REDIS_URL=redis://127.0.0.1:16379',
  ];
}

function createConfig(services) {
  const root = windows ? resolve('data/dev').replaceAll('\\', '/') : resolve('data/dev');
  if (/['$\r\n]/.test(root)) throw new Error('Configure storage paths manually in .env');
  const settings = [
    ...services,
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
    const {
      rows: [server],
    } = await db.query(`SELECT current_setting('server_version_num')::int AS version,
      (SELECT COALESCE(installed_version, default_version) FROM pg_available_extensions WHERE name='vector') AS vector`);
    if (server.version < 170000) throw new Error('PostgreSQL 17 or newer is required.');
    const [major, minor] = (server.vector ?? '').split('.').map(Number);
    if (!(major >= 1 || (major === 0 && minor >= 8)))
      throw new Error('Install pgvector 0.8 or newer on the PostgreSQL server.');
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
      throw new Error(
        'Expected PhotoEmbedding.vector to be halfvec(1024). Check the database schema.',
      );
    const {
      rows: [admin],
    } = await db.query(
      `SELECT EXISTS(SELECT 1 FROM "AuthUser" WHERE "appUserId" = 1) AS claimed,
              EXISTS(SELECT 1 FROM "AdminSetup" WHERE "userId" = 1 AND "expiresAt" > CURRENT_TIMESTAMP) AS pending
       FROM "User" WHERE id = 1 AND "systemAdmin"`,
    );
    if (!admin) throw new Error('Missing default administrator. Check the development schema.');
    return {
      ...admin,
      server: `${Math.floor(server.version / 10000)} · pgvector ${server.vector}`,
    };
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
  const helper = env.DAYR_HEIC_PATH || (windows ? 'dayr-heic.exe' : 'dayr-heic');
  try {
    return output(helper, '--check');
  } catch (error) {
    if (windows || doctor || env.DAYR_HEIC_PATH || error.code !== 'ENOENT') throw error;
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
  if (!process.version.startsWith('v26.') || !globalThis.Temporal)
    throw new Error('Use Node 26 with native Temporal.');
  const recommended = packageManager.split('@')[1];
  const major = recommended.split('.')[0];
  const version = process.env.npm_config_user_agent?.match(/^pnpm\/(\d+\.\d+\.\d+)(?:\s|$)/)?.[1];
  if (!version?.startsWith(`${major}.`))
    throw new Error(`Use pnpm ${major}.x (recommended: ${packageManager}).`);
  if (version !== recommended)
    result('pnpm', `Using ${version}. Recommended: ${packageManager}.`, 'warn');
  if (!['darwin', 'linux', 'win32'].includes(process.platform))
    throw new Error('Use Windows, macOS or Linux.');
  console.log(
    styleText(
      'dim',
      `  ${process.platform}/${process.arch} · Node ${process.version} · pnpm@${version}`,
    ),
  );
  const existing = existsSync(file);
  if (!doctor) {
    const services = existing ? undefined : await configureServices();
    if (!existing && !services) return;
    step('Installing workspace dependencies');
    run('pnpm', 'install', '--frozen-lockfile');
    if (services) createConfig(services);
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
    accessSync(windows ? 'node_modules/.bin/nx.cmd' : 'node_modules/.bin/nx', constants.X_OK);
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
      if (!doctor && (dir === appDataRoot || dir === resolve('data/dev/photos')))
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
    if (admin.claimed) return `${admin.server} · administrator configured`;
    if (admin.pending) return `${admin.server} · setup code active · pnpm auth:setup replaces it`;
    if (
      doctor ||
      process.exitCode ||
      (!settings.DAYR_DEV_ID &&
        !(await confirm('Issue a setup code for this development database?')))
    )
      return `${admin.server} · administrator unclaimed · run pnpm auth:setup`;
    step('Creating a one-time administrator code');
    run('pnpm', 'auth:setup');
    return `${admin.server} · use the code above within 15 minutes`;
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
    if (!doctor) {
      console.log(
        `  Next: ${styleText('bold', 'pnpm dev')} → http://localhost:${env.WEB_PORT || 1224}`,
      );
      console.log(`  HTTPS on a trusted LAN: ${styleText('bold', 'pnpm dev:https')}`);
    }
  }
}

console.log(
  `\n  ${styleText(['bold', 'cyan'], 'DayR')}  ${doctor ? 'Development diagnostics' : 'Development setup'}`,
);
main().catch((error) => {
  result(doctor ? 'Diagnostics' : 'Setup stopped', error.message, 'fail');
  process.exitCode = 1;
});
