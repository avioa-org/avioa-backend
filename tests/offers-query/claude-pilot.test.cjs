// Run with node --import tsx --test tests/offers-query/claude-pilot.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { OffersApiGuard } = require('../../src/modules/offers-query/offers-api.guard.ts');
const digest = value => createHash('sha256').update(value).digest('hex');
const [a,b,p,other] = Array.from({length:4}, () => randomBytes(32).toString('base64url'));
const env = process.env;
function reset() {
  Object.assign(env, {
    OFFERS_BOT_API_ENABLED: 'true',
    OFFERS_BOT_TOKEN_SHA256: digest(a),
    OFFERS_BOT_SECONDARY_TOKEN_SHA256: digest(b),
    OFFERS_CLAUDE_TOKEN_SHA256: digest(p),
    OFFERS_CLAUDE_EXPIRES_AT: '2099-01-01T00:00:00Z'
  });
  const guard = new OffersApiGuard();
  return token => guard.canActivate({switchToHttp: () => ({
    getRequest: () => ({headers: {authorization: 'Bearer ' + token}})
  })});
}
test('both existing keys and the separate pilot work, other keys fail', () => {
  const check = reset();
  for (const k of [a,b,p]) assert.equal(check(k),true);
  for (const k of [other,'']) assert.throws(() => check(k),{status:401});
});
test('expiry or invalid configuration disables only the pilot', () => {
  const check = reset();
  for (const value of ['2020-01-01T00:00:00Z','', 'invalid']) {
    env.OFFERS_CLAUDE_EXPIRES_AT = value;
    assert.throws(() => check(p),{status:401});
    assert.ok(check(b));
  }
});
test('revocation and malformed pilot hash leave both existing keys intact', () => {
  const check = reset();
  for (const value of ['', 'bad',digest(a)]) {
    env.OFFERS_CLAUDE_TOKEN_SHA256 = value;
    assert.throws(() => check(p),{status:401});
    assert.ok(check(a) && check(b));
  }
});
test('fail closed on global disable and broken primary configuration', () => {
  const check = reset();
  env.OFFERS_BOT_API_ENABLED = 'false';
  assert.throws(() => check(p),{status:503});
  env.OFFERS_BOT_API_ENABLED = 'true';
  env.OFFERS_BOT_TOKEN_SHA256 = '';
  assert.throws(() => check(p),{status:503});
});
test('separate budgets and minute rollover', t => {
  let now = 1800000000000;
  t.mock.method(Date,'now',() => now);
  const check = reset();
  for(let i=0;i<30;i++) assert.ok(check(p));
  assert.throws(() => check(p),{status:429});
  for(let i=0;i<120;i++) assert.ok(check(a));
  assert.throws(() => check(b),{status:429});
  now += 60000;
  assert.ok(check(p) && check(b));
});
