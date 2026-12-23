// Local integration test. Run once with the development frontend and backend running.
import { readFileSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { parse } from 'dotenv';
import { hash } from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

const url = new URL(parse(readFileSync('.env.development')).DATABASE_URL);
assert.equal(url.host, 'localhost:5432');
assert.equal(url.pathname, '/postgres');
assert.equal(
  parse(readFileSync('../avioa-frontend/.env')).NEXT_PUBLIC_API_URL,
  'http://localhost:3001/api/v1',
);
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.href }),
});
const run = randomUUID().toUpperCase();
const areas = [randomUUID(), randomUUID()];
const accounts = ['owner', 'member', 'excepted', 'other'].map((name, i) => ({
  name: 'QA ' + name + ' ' + run,
  userId: randomUUID(),
  email: name + '-' + run + '@example.invalid',
  documentNumber: Date.now().toString() + i,
  areaId: areas[i === 1 || i === 2 ? 0 : 1],
  login: randomBytes(24).toString('hex'),
  token: '',
}));
const [owner, member, excepted, other] = accounts;
const secret = randomBytes(32).toString('hex');
const pv = '/password-vault/';
let checks = 0;
let stage = 'prepare';
async function request(
  user: typeof owner,
  path: string,
  method = 'GET',
  body?: unknown,
  status?: number,
) {
  const res = await fetch('http://localhost:3000/api' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(user.token ? { Authorization: 'Bearer ' + user.token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (status ? res.status !== status : !res.ok)
    throw Error(
      method +
        ' ' +
        path.split('/').slice(0, 3).join('/') +
        ' expected ' +
        (status ?? 'success') +
        ' got ' +
        res.status,
    );
  checks++;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function test() {
  for (const origin of [
    'http://localhost:3000/api',
    'http://localhost:3001/api/v1',
  ]) {
    const res = await fetch(origin + '/areas', { redirect: 'error' });
    assert.equal(res.status, 401, 'Local API must be ready and protected');
  }
  const initial = await db.$transaction(async (tx) => {
    for (const [i, areaId] of areas.entries())
      await tx.area.create({
        data: {
          areaId,
          name: 'QA ' + i + ' ' + run,
          code: 'QA_' + i + '_' + run,
        },
      });
    for (const { login, token, ...a } of accounts) {
      await tx.user.create({
        data: {
          ...a,
          password: await hash(login, 10),
          mustChangePassword: false,
          isUserTest: true,
          role: a.userId === owner.userId ? 'ADMIN' : 'EMPLOYEE',
        },
      });
    }
    return true;
  });
  assert(initial);
  stage = 'login';
  for (const a of accounts) {
    const auth = await request(a, '/auth/login', 'POST', {
      documentNumber: a.documentNumber,
      password: a.login,
    });
    assert(
      auth.accessToken && auth.user.id === a.userId,
      'Unexpected test session',
    );
    a.token = auth.accessToken;
  }
  console.log('OK four local test sessions');
  stage = 'create';
  async function create(label: string) {
    const result = await request(owner, pv + 'create', 'POST', {
      title: run + ' ' + label,
      password: secret,
      username: 'qa',
    });
    assert(result.passwordVaultId);
    return result.passwordVaultId as string;
  }
  const first = await create('A'),
    second = await create('B');
  const flags = { canView: true, canEdit: false, canAdmin: false };
  const reveal = async (a: typeof owner, allowed: boolean) => {
    const value = await request(
      a,
      pv + 'reveal/' + first,
      'POST',
      { loginPassword: a.login },
      allowed ? undefined : 403,
    );
    if (allowed)
      assert(value.password === secret, 'Unexpected synthetic value');
  };
  const list = async (a: typeof owner, ids: string[]) => {
    const result = await request(a, pv + 'find-all?scope=shared');
    assert.deepEqual(
      result.items.map((v: any) => v.passwordVaultId).sort(),
      [...ids].sort(),
      stage + ' shared list',
    );
    assert.equal(result.total, ids.length);
    const summary = await request(a, pv + 'dashboard');
    assert.equal(summary.total, ids.length, stage + ' dashboard');
    return result.items;
  };
  const grant = () =>
    request(owner, pv + 'sharing/' + first, 'POST', {
      department: areas[0],
      ...flags,
    });
  const revoke = (id: string) =>
    request(owner, pv + 'permissions/' + id, 'DELETE');
  await list(member, []);
  await list(excepted, []);
  stage = 'area share';
  const inherited = await grant();
  assert.equal(inherited.areaId, areas[0]);
  await list(member, [first]);
  await list(excepted, [first]);
  await list(other, []);
  await reveal(member, true);
  console.log('OK area share, confirmed secret, unrelated area');
  stage = 'exception';
  const exception = await db.areaException.create({
    data: {
      userId: excepted.userId,
      vaultId: first,
      areaId: areas[0],
      reason: run,
      createdBy: owner.userId,
    },
  });
  await list(excepted, []);
  await list(member, [first]);
  await reveal(excepted, false);
  await request(
    excepted,
    pv + 'update/' + first,
    'PATCH',
    { notes: 'QA' },
    403,
  );
  await request(excepted, pv + 'soft-delete/' + first, 'PATCH', {}, 403);
  await request(
    excepted,
    pv + 'sharing/' + first,
    'POST',
    { ...flags, userId: other.userId },
    403,
  );
  await request(
    excepted,
    '/areas/exceptions/' + exception.exceptionId + '/revoke',
    'PATCH',
    {},
    403,
  );
  await request(member, pv + 'update/' + first, 'PATCH', { notes: 'QA' }, 403);
  console.log(
    'OK exception: list, dashboard, reveal, edit, delete, share and lifting restricted',
  );
  stage = 'direct grant';
  const direct = await request(owner, pv + 'sharing/' + first, 'POST', {
    ...flags,
    userId: excepted.userId,
    canEdit: true,
  });
  const [item] = await list(excepted, [first]);
  assert(item.canEdit && !item.canAdmin && item.sharedVia === 'direct');
  await reveal(excepted, true);
  await request(excepted, pv + 'update/' + first, 'PATCH', { notes: 'QA' });
  stage = 'edit permission';
  const visibleGrants = await request(owner, pv + 'list-shared/' + first);
  assert.equal(visibleGrants.length, 2);
  await request(
    owner,
    pv + 'permissions/' + direct.passwordPermissionId,
    'PATCH',
    { canEdit: false },
  );
  const [readOnly] = await list(excepted, [first]);
  assert(!readOnly.canEdit && !readOnly.canAdmin);
  await request(
    excepted,
    pv + 'update/' + first,
    'PATCH',
    { notes: 'QA denied' },
    403,
  );
  stage = 'direct revoke';
  await revoke(direct.passwordPermissionId);
  await list(excepted, []);
  console.log(
    'OK explicit edit survives exclusion, removal restores exclusion',
  );
  stage = 'revoke and bulk share';
  await revoke(inherited.passwordPermissionId);
  await list(member, []);
  await request(owner, pv + 'bulk-sharing', 'POST', {
    ...flags,
    vaultIds: [first, second],
    departments: [areas[0]],
  });
  await list(member, [first, second]);
  await list(excepted, [second]);
  await list(other, []);
  await reveal(excepted, false);
  console.log('OK re-share, bulk sharing, exception scoped to one record');
  stage = 'rename';
  await request(owner, '/areas/' + areas[0], 'PATCH', {
    name: 'QA RENAMED ' + run,
  });
  await list(excepted, [second]);
  await list(member, [first, second]);
  stage = 'lift';
  await request(
    owner,
    '/areas/exceptions/' + exception.exceptionId + '/revoke',
    'PATCH',
    {},
  );
  await list(excepted, [first, second]);
  await reveal(excepted, true);
  assert.equal(
    await db.areaAudit.count({
      where: {
        areaId: areas[0],
        action: 'REVOKE_EXCEPTION',
        actor: owner.userId,
      },
    }),
    1,
  );
  assert.equal(
    await db.passwordAudit.count({
      where: { userId: excepted.userId, vaultId: first, action: 'VIEWED' },
    }),
    2,
  );
  console.log(
    'OK rename, audited lifting, restored viewing. HTTP checks:',
    checks,
  );
}
async function cleanup() {
  const ids = accounts.map((a) => a.userId);
  await db.$transaction(async (tx) => {
    const rows = await tx.user.findMany({
      where: { userId: { in: ids } },
      select: { isUserTest: true, name: true },
    });
    assert(rows.every((u) => u.isUserTest && u.name.endsWith(run)));
    const vaults = await tx.passwordVault.findMany({
      where: { ownerId: owner.userId },
      select: { passwordVaultId: true, title: true },
    });
    assert(vaults.every((v) => v.title.startsWith(run)));
    const where = { vaultId: { in: vaults.map((v) => v.passwordVaultId) } };
    await tx.areaException.deleteMany({ where: { ...where, reason: run } });
    await tx.passwordAudit.deleteMany({ where });
    await tx.passwordVersion.deleteMany({ where });
    await tx.passwordPermission.deleteMany({ where });
    await tx.passwordVault.deleteMany({ where: { ownerId: owner.userId } });
    await tx.areaAudit.deleteMany({
      where: { areaId: { in: areas }, actor: owner.userId },
    });
    await tx.user.deleteMany({
      where: { userId: { in: ids }, isUserTest: true },
    });
    await tx.area.deleteMany({
      where: { areaId: { in: areas }, code: { endsWith: run } },
    });
    assert.equal(await tx.user.count({ where: { userId: { in: ids } } }), 0);
    assert.equal(await tx.area.count({ where: { areaId: { in: areas } } }), 0);
  });
  console.log('OK cleanup');
}
test()
  .catch((e) => {
    console.error(
      stage,
      e.code ?? e.message,
      e.code === 'ERR_ASSERTION' ? e.message.split('\n')[0] : '',
    );
    process.exitCode = 1;
  })
  .finally(cleanup)
  .catch((e) => {
    console.error('cleanup failure', run, e.code ?? e.name);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
