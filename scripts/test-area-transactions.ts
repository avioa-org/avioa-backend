// Integration checks against local development only. No test mutations are committed.
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { vaultAccess } from '../src/modules/password-vault/vault-permissions';
import assert from 'node:assert/strict';

const url = new URL(parse(readFileSync('.env.development')).DATABASE_URL);
assert.equal(url.host, 'localhost:5432');
assert.equal(url.pathname, '/postgres');
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.href }),
});
const done = new Error('intentional rollback');
async function check() {
  try {
    await db.$transaction(
      async (tx) => {
        const ex = await tx.areaException.findFirstOrThrow({
          where: { revokedAt: null, user: { areaId: { not: null } } },
        });
        const { userId, vaultId, areaId } = ex;
        const { permission } = vaultAccess(userId, areaId);
        const inherited = () =>
          tx.passwordPermission.count({
            where: { AND: [permission, { areaId, vaultId }] },
          });
        const area = await tx.area.findUniqueOrThrow({
          where: { areaId },
          include: { _count: { select: { grants: true, users: true } } },
        });
        assert.equal(await inherited(), 0);
        await tx.area.update({
          where: { areaId },
          data: { name: 'PRUEBA DE RENOMBRE', isActive: false },
        });
        assert.equal(
          await tx.user.count({
            where: { areaId, area: 'PRUEBA DE RENOMBRE' },
          }),
          area._count.users,
        );
        assert.equal(
          await tx.passwordPermission.count({
            where: { areaId, department: 'PRUEBA DE RENOMBRE' },
          }),
          area._count.grants,
        );
        assert.equal(await inherited(), 0);
        await tx.passwordPermission.deleteMany({ where: { vaultId, userId } });
        await tx.passwordPermission.create({
          data: { userId, vaultId, canEdit: true },
        });
        assert.equal(
          await tx.passwordPermission.count({
            where: { AND: [permission, { vaultId, userId, canEdit: true }] },
          }),
          1,
        );
        await tx.areaException.update({
          where: { exceptionId: ex.exceptionId },
          data: { revokedAt: new Date() },
        });
        assert.equal(await inherited(), 1);
        await tx.area.update({ where: { areaId }, data: { isActive: true } });
        await tx.user.update({
          where: { userId },
          data: { area: '  prueba de   renombre  ' },
        });
        assert.equal(
          (await tx.user.findUniqueOrThrow({ where: { userId } })).areaId,
          areaId,
        );
        const created = await tx.area.create({
          data: { name: 'ÁREA DE ENSAYO', code: 'AREA_ENSAYO' },
        });
        const moved = await tx.user.update({
          where: { userId },
          data: { masterArea: { connect: { areaId: created.areaId } } },
        });
        assert.equal(moved.area, created.name);
        const grant = await tx.passwordPermission.create({
          data: { vaultId, areaId: created.areaId },
        });
        assert.equal(grant.department, created.name);
        await tx.user.update({
          where: { userId },
          data: { masterArea: { disconnect: true } },
        });
        assert.equal(
          (await tx.user.findUniqueOrThrow({ where: { userId } })).area,
          null,
        );
        throw done;
      },
      { timeout: 20000 },
    );
  } catch (e) {
    if (e !== done) throw e;
  }
  console.log(
    'OK: rename, deactivation, inherited exception, direct grant, revoke, legacy label, create, reassign, disconnect, rollback',
  );
}
check()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
