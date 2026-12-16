import { AsyncLocalStorage } from 'node:async_hooks';

import type { PrismaClient } from '../../generated/prisma/client.js';

const bootstrapIdentity = { userId: 1, libraryId: 1 } as const;

export async function resolveMembership(
  client: PrismaClient,
  identity: { userId: number; libraryId: number } = bootstrapIdentity,
) {
  const { User, ...member } = await client.libraryMember.findUniqueOrThrow({
    where: { userId_libraryId: identity },
    select: { userId: true, libraryId: true, role: true, User: { select: { systemAdmin: true } } },
  });
  return { ...member, systemAdmin: User.systemAdmin };
}

export type MemberScope = Awaited<ReturnType<typeof resolveMembership>>;
const scope = new AsyncLocalStorage<MemberScope | { libraryId: number }>();

export function withMember<T>(member: MemberScope, work: () => T): T {
  return scope.run(member, work);
}

export function withLibrary<T>(id: number, work: () => T): T {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid library ID');
  return scope.run({ libraryId: id }, work);
}

export function libraryId() {
  const current = scope.getStore();
  if (!current) throw new Error('Library scope is required');
  return current.libraryId;
}

export function userId() {
  const current = scope.getStore();
  if (!current || !('userId' in current))
    throw new Error('Personal state requires a library member');
  return current.userId;
}
