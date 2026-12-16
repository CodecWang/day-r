import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { z } from 'zod';

import { PrismaClient, utcDatabaseUrl } from '@day-r/db';

const url = z.url().startsWith('mysql://').parse(process.env.DATABASE_URL);
const reset = process.argv.includes('--reset');
const db = new PrismaClient({ adapter: new PrismaMariaDb(utcDatabaseUrl(url)) });
try {
  const owner = {
    id: 1,
    systemAdmin: true,
    Memberships: { some: { libraryId: 1, role: 'OWNER' } },
  } as const;
  const admin = await db.user.findUnique({
    where: owner,
    select: { Identity: { select: { id: true, username: true } } },
  });
  if (!admin) throw new Error('Default administrator is unavailable');
  const identity = admin.Identity;
  if (reset) {
    if (!identity) throw new Error('Administrator is unclaimed. Run pnpm auth:setup instead.');
    const target = new URL(url);
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = await prompt.question(
        `Reset ${identity.username} on ${target.host}${target.pathname} and sign out all its devices? Library data will be preserved. Type RESET to confirm: `,
      );
      if (answer !== 'RESET') throw new Error('Reset cancelled. No changes made.');
    } finally {
      prompt.close();
    }
  } else if (identity) {
    throw new Error('Administrator is already claimed. Use pnpm auth:reset for local recovery.');
  }
  const code = randomBytes(16).toString('hex');
  const setup = {
    digest: createHash('sha256').update(code).digest('hex'),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  };
  await db.$transaction(async (tx) => {
    if (identity) {
      // Delete only the confirmed identity. Its accounts and sessions cascade, not the app user.
      await tx.authUser.delete({ where: { id: identity.id, appUser: owner } });
    } else {
      await tx.user.findUniqueOrThrow({
        where: { ...owner, Identity: null },
        select: { id: true },
      });
    }
    await tx.adminSetup.upsert({
      where: { userId: 1 },
      create: { userId: 1, ...setup },
      update: setup,
    });
  });
  console.log(`DayR setup code (valid for 15 minutes): ${code}`);
} finally {
  await db.$disconnect();
}
