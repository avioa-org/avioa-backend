// A web process must never migrate its database on startup.
const { readdirSync, existsSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { Client } = require('pg');

const boundary = '20261223153000_master_areas';
const plan = process.argv[2] === '--plan';
const directory = join(__dirname, '..', 'prisma', 'migrations');

async function check() {
  if (!process.env.DATABASE_URL) throw Error('DATABASE_URL ausente');
  const expected = readdirSync(directory).filter((name) =>
    existsSync(join(directory, name, 'migration.sql')),
  );
  if (!expected.includes(boundary)) throw Error('Falta la migración de áreas');
  const db = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  try {
    await db.connect();
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const {
      rows: [state],
    } = await db.query(`
      SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS history,
        to_regclass('public.areas') IS NOT NULL AS areas,
        to_regclass('public.password_permission_exceptions') IS NOT NULL AS exceptions,
        EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
          AND table_name='users' AND column_name='area_id') AS linked`);
    const applied = new Set();
    if (state.history) {
      const { rows } =
        await db.query(`SELECT migration_name, finished_at, checksum
        FROM public._prisma_migrations WHERE rolled_back_at IS NULL`);
      for (const row of rows) {
        const name = row.migration_name;
        if (!row.finished_at)
          throw Error(
            'Migración incompleta. Revisar Prisma antes de continuar',
          );
        if (!expected.includes(name))
          throw Error(
            'La base tiene migraciones desconocidas para esta imagen',
          );
        if (name >= boundary) {
          const data = readFileSync(
            join(directory, name, 'migration.sql'),
            'utf8',
          );
          const variants = [
            data,
            data.replace(/\r\n/g, '\n'),
            data.replace(/\r?\n/g, '\r\n'),
          ];
          if (
            !variants.some(
              (s) =>
                createHash('sha256').update(s).digest('hex') === row.checksum,
            )
          )
            throw Error('El SQL aplicado no coincide con el de la imagen');
        }
        applied.add(name);
      }
    }
    if (
      [state.areas, state.exceptions, state.linked].some(
        (v) => v !== applied.has(boundary),
      )
    )
      throw Error('El esquema de áreas no coincide con el historial');
    const pending = expected.some((name) => !applied.has(name));
    if (pending && !plan)
      throw Error('El esquema requiere migraciones antes de arrancar');
    if (applied.has(boundary)) {
      await db.query(`SELECT u.area_id,p.area_id,e.user_id,e.area_id,e.vault_id,e.revoked_at,
        a.name,a.is_active,c.area_id,h.actor FROM public.users u, public.password_permission p,
        public.password_permission_exceptions e, public.areas a, public.cesantias_request c,
        public.area_audit h LIMIT 0`);
    }
    if (plan) console.log(pending ? 'migrate' : 'ready');
  } finally {
    await db.end();
  }
}
check().catch((err) => {
  console.error(
    'Arranque bloqueado:',
    err.code ||
      (err instanceof Error && !err.stack?.includes('node_modules')
        ? err.message
        : 'error al verificar el esquema'),
  );
  process.exitCode = 1;
});
