// Run with Docker Desktop (Linux containers), Git Bash on Windows, or sh on Linux.
// Uses only local images, synthetic rows and an internal Docker network.
const { execFileSync: run, spawnSync } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avioa-rollout-'));
const prefix = 'qa-rollout-' + randomBytes(5).toString('hex');
const app = prefix + '-app',
  db = prefix + '-pg',
  network = prefix + '-net',
  image = prefix + ':test';
const subnet = '10.233.' + randomBytes(1)[0],
  ip = subnet + '.10';
const shell =
  process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'sh';
const opts = {
  cwd: dir,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, MSYS_NO_PATHCONV: '1' },
};
const docker = (...args) => run('docker', args, opts).trim();
const sql = (statement) =>
  docker(
    'exec',
    db,
    'psql',
    '-XAt',
    '-U',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    statement,
  );
const status = (id) =>
  docker(
    'inspect',
    '-f',
    '{{.State.Status}}:{{.HostConfig.RestartPolicy.Name}}',
    id,
  );
const write = (p, s) => {
  const dest = path.join(dir, p);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, s.replace(/\r\n/g, '\n'));
};
const wait = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const pass = randomBytes(18).toString('hex');
function fixture() {
  const base = process.env.QA_NODE_IMAGE || 'avioa-backend-app:latest';
  assert(/^[a-zA-Z0-9._:/-]+$/.test(base));
  docker('image', 'inspect', base, '--format', '{{.Id}}');
  for (const f of [
    'scripts/deploy-backend.sh',
    'scripts/check-deploy-schema.cjs',
    'scripts/check-deploy-connector.cjs',
    'entrypoint.prod.sh',
    'prisma.config.mjs',
    'prisma/migrations/migration_lock.toml',
    'prisma/migrations/20261223153000_master_areas/migration.sql',
  ])
    write(f, fs.readFileSync(path.join(root, f), 'utf8'));
  write(
    'prisma/schema.prisma',
    'datasource db {\n provider = "postgresql"\n}\n',
  );
  write(
    'prisma/migrations/000_setup/migration.sql',
    `
 DO $$ BEGIN IF EXISTS(SELECT FROM pg_stat_activity WHERE application_name='qa-old') THEN RAISE EXCEPTION 'old backend connected'; END IF; END $$;
 CREATE TABLE users(user_id text PRIMARY KEY,area text);
 CREATE TABLE password_vault(password_vault_id text PRIMARY KEY);
 CREATE TABLE cesantias_request(area text);
 CREATE TABLE password_permission(password_permission_id text PRIMARY KEY,vault_id text,user_id text,department text,can_view boolean,can_edit boolean,can_delete boolean,can_admin boolean);
 INSERT INTO users VALUES ('one','TECNOLOGÍA'),('two','Tecnología');
 INSERT INTO password_vault VALUES ('sample');
 INSERT INTO password_permission VALUES ('1','sample',null,'TECNOLOGÍA',true,false,false,false);
 DO $$ BEGIN IF current_database()='broken' THEN RAISE EXCEPTION 'intentional migration failure'; END IF; END $$;
 `,
  );
  write(
    'old.cjs',
    `process.on('SIGTERM',()=>process.exit(0));const c=new (require('pg').Client)({connectionString:process.env.DATABASE_URL,application_name:'qa-old'});c.connect().then(()=>setInterval(()=>c.query('SELECT 1'),200));`,
  );
  write(
    'dist/src/main.js',
    `if(process.env.FAIL_MODE==='exit')process.exit(1);require('fs').writeFileSync('/tmp/qa-ready','1');process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},10000)`,
  );
  write(
    'Dockerfile',
    `FROM ${base}
USER root
WORKDIR /usr/src/app
RUN rm -rf ./prisma/migrations
COPY . .
USER node
ENTRYPOINT []
HEALTHCHECK --interval=1s --timeout=2s --retries=3 CMD test "$FAIL_MODE" != unhealthy && test -f /tmp/qa-ready
CMD ["sh","entrypoint.prod.sh"]
`,
  );
  docker('build', '--network=none', '--pull=false', '-q', '-t', image, '.');
  fs.mkdirSync(path.join(dir, 'logs'));
  docker(
    'network',
    'create',
    '--internal',
    '--subnet',
    subnet + '.0/24',
    network,
  );
  docker(
    'run',
    '-d',
    '--pull=never',
    '--name',
    db,
    '--network',
    network,
    '--tmpfs',
    '/var/lib/postgresql/data:rw,size=256m',
    '-e',
    'POSTGRES_PASSWORD=' + pass,
    'postgres:16-alpine',
  );
  for (let i = 0; i < 40; i++) {
    try {
      docker('exec', db, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres');
      break;
    } catch {
      wait(500);
    }
  }
  for (const name of ['broken', 'fresh', 'health', 'startup', 'connector'])
    sql('CREATE DATABASE ' + name);
}
function env(name, mode = 'ok') {
  write(
    '.env.production',
    'DATABASE_URL=postgresql://postgres:' +
      pass +
      '@' +
      db +
      ':5432/' +
      name +
      '\nFAIL_MODE=' +
      mode +
      '\nCAZADOR_SYNC_ENABLED=' +
      (mode === 'connector') +
      '\nCAZADOR_API_URL=\nCAZADOR_API_TOKEN=\n',
  );
}
const query = (database, s) =>
  docker(
    'exec',
    db,
    'psql',
    '-XAt',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'postgres',
    '-d',
    database,
    '-c',
    s,
  );
function legacy() {
  const id = docker(
    'run',
    '-d',
    '--restart=unless-stopped',
    '--name',
    app,
    '--network',
    network,
    '--ip',
    ip,
    '--env-file',
    '.env.production',
    image,
    'node',
    'old.cjs',
  );
  for (let i = 0; i < 20; i++) {
    if (
      sql(
        "select count(*) from pg_stat_activity where application_name='qa-old'",
      ) === '1'
    )
      return id;
    wait(200);
  }
  throw Error('Legacy fixture failed to start');
}
function deploy(success, match) {
  const res = spawnSync(
    shell,
    ['scripts/deploy-backend.sh', image, app, network, ip, '127.0.0.1:'],
    opts,
  );
  const log = res.stdout + '\n' + res.stderr;
  if (res.error || res.status !== (success ? 0 : 1) || !match.test(log))
    throw Error(log.replaceAll(pass, '***').slice(-1900));
}
function check() {
  fixture();
  env('broken');
  const initial = legacy();
  fs.mkdirSync(path.join(dir, '.deploy-' + app + '.lock'));
  deploy(false, /bloqueo/);
  fs.rmdirSync(path.join(dir, '.deploy-' + app + '.lock'));
  assert.equal(status(initial), 'running:unless-stopped');
  console.log('PASS exclusive lock');
  const replica = docker(
    'run',
    '-d',
    '--network',
    network,
    '--name',
    app + '-replica',
    image,
    'sleep',
    '300',
  );
  deploy(false, /réplica/);
  assert.equal(status(initial), 'running:unless-stopped');
  docker('rm', '-f', replica);
  console.log('PASS additional replica blocked');
  deploy(false, /intentional migration failure|P3018/);
  assert.equal(status(initial), 'exited:no');
  deploy(false, /Migración incompleta/);
  console.log('PASS failed migration and blocked retry');
  for (const [name, mode, pattern] of [
    ['startup', 'exit', /salud/],
    ['health', 'unhealthy', /salud/],
    ['connector', 'connector', /API privada/],
  ]) {
    env(name, mode);
    const old = legacy();
    deploy(false, pattern);
    assert.equal(status(old), 'exited:no');
    assert.equal(
      query(name, 'SELECT count(*) FROM password_permission_exceptions'),
      '1',
    );
    assert.equal(docker('ps', '-q', '--filter', 'name=^/' + app + '$'), '');
    console.log('PASS migrated schema stays offline after ' + mode);
    if (mode === 'connector') {
      env(name);
      deploy(true, /Backend verificado/);
      assert.equal(status(old), 'exited:no');
      assert.equal(status(app), 'running:unless-stopped');
      docker('rm', '-f', app);
      console.log('PASS safe retry after committed migration');
    }
  }
  env('fresh');
  const old = legacy();
  deploy(true, /Backend verificado/);
  assert.equal(status(old), 'exited:no');
  assert.equal(status(app), 'running:unless-stopped');
  assert.equal(
    query('fresh', 'SELECT user_id FROM password_permission_exceptions'),
    'two',
  );
  const good = docker('inspect', '-f', '{{.Id}}', app);
  console.log('PASS migration and protected start');
  env('fresh', 'unhealthy');
  deploy(false, /Reversión sin migración completada/);
  assert.equal(docker('inspect', '-f', '{{.Id}}', app), good);
  assert.equal(status(old), 'exited:no');
  assert.equal(status(good), 'running:unless-stopped');
  console.log('PASS same-schema rollback to guarded version');
  query(
    'fresh',
    "UPDATE _prisma_migrations SET checksum='changed' WHERE migration_name LIKE '%master_areas'",
  );
  deploy(false, /SQL aplicado/);
  assert.equal(status(good), 'running:unless-stopped');
  const startup = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      network,
      '--env-file',
      '.env.production',
      image,
    ],
    { ...opts, timeout: 15000 },
  );
  assert.equal(startup.status, 1);
  assert.match(startup.stderr, /SQL aplicado/);
  console.log('PASS incompatible schema blocks deployment and direct startup');
}
try {
  check();
} catch (error) {
  console.error(
    String(error.stderr || error.message)
      .replaceAll(pass, '***')
      .slice(-2000),
  );
  process.exitCode = 1;
} finally {
  const ids = docker('ps', '-aq', '--filter', 'name=^/' + prefix + '-')
    .split(/\s+/)
    .filter(Boolean);
  if (ids.length) docker('rm', '-f', ...ids);
  for (const args of [
    ['network', 'rm', network],
    ['image', 'rm', image],
  ])
    spawnSync('docker', args, opts);
  if (
    path.dirname(dir) === path.resolve(os.tmpdir()) &&
    path.basename(dir).startsWith('avioa-rollout-')
  )
    fs.rmSync(dir, { recursive: true, force: true });
}
