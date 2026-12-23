// Run with tsx scripts/check-area-access.ts before | after <digest>
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parse } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { vaultAccess } from '../src/modules/password-vault/vault-permissions';
import assert from 'node:assert/strict';

const url = new URL(parse(readFileSync('.env.development')).DATABASE_URL);
assert.equal(url.host, 'localhost:5432');
assert.equal(url.pathname, '/postgres');
const before = process.argv[2] === 'before';
if (!before) assert(process.argv[2] === 'after' && process.argv[3]);
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.href }),
});
async function audit() {
  await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const users = await tx.user.findMany({
        select: {
          userId: true,
          area: true,
          status: true,
          role: true,
          ...(!before ? { areaId: true } : {}),
        },
        orderBy: { userId: 'asc' },
      });
      const vaults = await tx.passwordVault.findMany({
        select: { passwordVaultId: true, ownerId: true, deletedAt: true },
        orderBy: { passwordVaultId: 'asc' },
      });
      const flags = {
        vaultId: true,
        userId: true,
        canView: true,
        canEdit: true,
        canAdmin: true,
        canDelete: true,
      } as const;
      const raw = await tx.passwordPermission.findMany({
        select: { ...flags, department: true },
      });
      const hash = createHash('sha256');
      let visible = 0;
      for (const u of users) {
        const { userId } = u;
        const { permission, accessOr } = vaultAccess(userId, u.areaId ?? null);
        const grants = before
          ? raw.filter(
              (g) =>
                g.userId === userId ||
                (u.area !== null && g.department === u.area),
            )
          : await tx.passwordPermission.findMany({
              where: permission,
              select: flags,
            });
        const allowed = before
          ? null
          : new Set(
              (
                await tx.passwordVault.findMany({
                  where: { OR: accessOr },
                  select: { passwordVaultId: true },
                })
              ).map((v) => v.passwordVaultId),
            );
        for (const v of vaults) {
          const own = v.ownerId === userId;
          const rows = grants.filter((g) => g.vaultId === v.passwordVaultId);
          const view = own || rows.length > 0;
          if (allowed) assert.equal(allowed.has(v.passwordVaultId), view);
          if (view && !v.deletedAt) visible++;
          const rights = rows.map((g) =>
            [!!g.userId, g.canView, g.canEdit, g.canDelete, g.canAdmin].join(
              '/',
            ),
          );
          hash.update(
            JSON.stringify([
              userId,
              u.status,
              u.role,
              v.passwordVaultId,
              v.deletedAt,
              own,
              view,
              [...new Set(rights)].sort(),
            ]),
          );
        }
      }
      const digest = hash.digest('hex');
      console.log({
        users: users.length,
        vaults: vaults.length,
        pairs: users.length * vaults.length,
        visible,
        digest,
      });
      if (!before) {
        assert.equal(digest, process.argv[3], 'Permission difference detected');
        console.log({
          areas: await tx.area.count(),
          exceptions: await tx.areaException.count(),
          direct: raw.filter((g) => g.userId).length,
          inherited: raw.filter((g) => g.department).length,
        });
      }
    },
    { isolationLevel: 'RepeatableRead', timeout: 60000 },
  );
}
audit()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
