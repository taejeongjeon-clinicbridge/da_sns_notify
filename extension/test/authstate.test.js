const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/authstate.js');

const NOW = 1000000;
const jwt = (p) => 'h.' + Buffer.from(JSON.stringify(p), 'utf8').toString('base64url') + '.s';
const IN = (o) => Object.assign({
  state: 'in', idToken: 'i', refreshToken: 'r', expiresAt: 2000000,
  email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1,
}, o);

test('authStatus is out for anything that is not a stored login', () => {
  for (const v of [undefined, null, 'x', {}, { state: 'out' }, { state: 'weird' }]) {
    assert.equal(A.authStatus(v, NOW), 'out', JSON.stringify(v));
  }
});

test('authStatus stays in even after the expiry time has passed', () => {
  assert.equal(A.authStatus(IN(), NOW), 'in');
  assert.equal(A.authStatus(IN({ expiresAt: NOW - 1 }), NOW), 'in');
});

test('authStatus is out when a token or the expiry time is missing', () => {
  assert.equal(A.authStatus(IN({ idToken: '' }), NOW), 'out');
  assert.equal(A.authStatus(IN({ refreshToken: undefined }), NOW), 'out');
  assert.equal(A.authStatus(IN({ expiresAt: NaN }), NOW), 'out');
});

test('authStatus is expired whenever the stored state says so', () => {
  assert.equal(A.authStatus({ state: 'expired' }, NOW), 'expired');
  assert.equal(A.authStatus(IN({ state: 'expired', idToken: '', refreshToken: '' }), NOW), 'expired');
});

test('needsRefresh starts five minutes before the expiry and only while logged in', () => {
  assert.equal(A.REFRESH_BEFORE_MS, 300000);
  assert.equal(A.needsRefresh(IN({ expiresAt: NOW + 300001 }), NOW), false);
  assert.equal(A.needsRefresh(IN({ expiresAt: NOW + 300000 }), NOW), true);
  assert.equal(A.needsRefresh(IN({ expiresAt: NOW - 5 }), NOW), true);
  assert.equal(A.needsRefresh({ state: 'out' }, NOW), false);
  assert.equal(A.needsRefresh({ state: 'expired' }, NOW), false);
});

test('applyTokens builds the stored login from a first token response', () => {
  const idToken = jwt({ email: 'b@clinicbridge.co.kr', name: '김상담', 'cognito:groups': ['admin'] });
  const out = A.applyTokens({ state: 'out' }, { idToken, refreshToken: 'r1', expiresIn: 3600 }, NOW);
  assert.deepStrictEqual(out, {
    state: 'in', idToken, refreshToken: 'r1', expiresAt: NOW + 3600000,
    email: 'b@clinicbridge.co.kr', name: '김상담', role: 'admin', updatedAt: NOW,
  });
  assert.deepStrictEqual(Object.keys(out), ['state', 'idToken', 'refreshToken', 'expiresAt', 'email', 'name', 'role', 'updatedAt']);
});

test('applyTokens keeps the old refresh token unless a new one is given, and does not change its input', () => {
  const auth = IN({ refreshToken: 'old' });
  const before = { ...auth };
  const res = { idToken: jwt({ email: 'a@x' }), expiresIn: 60 };
  assert.equal(A.applyTokens(auth, res, NOW).refreshToken, 'old');
  assert.equal(A.applyTokens(auth, { ...res, refreshToken: 'new' }, NOW).refreshToken, 'new');
  assert.deepStrictEqual(auth, before);
});

test('applyTokens returns null when the response cannot be used', () => {
  const idToken = jwt({ email: 'a@x' });
  assert.strictEqual(A.applyTokens(IN(), null, NOW), null);
  assert.strictEqual(A.applyTokens(IN(), { expiresIn: 60 }, NOW), null);
  for (const expiresIn of [0, -1, '3600', NaN]) {
    assert.strictEqual(A.applyTokens(IN(), { idToken, expiresIn }, NOW), null, String(expiresIn));
  }
  // 하나씩은 유한해도 만료 시각이 유한하지 않으면 쓰지 않는다
  assert.strictEqual(A.applyTokens(IN(), { idToken, expiresIn: 1e306 }, NOW), null);
  assert.strictEqual(A.applyTokens(IN(), { idToken, expiresIn: 60 }, NaN), null);
  assert.strictEqual(A.applyTokens({ state: 'out' }, { idToken, expiresIn: 60 }, NOW), null);
});

test('claimsForDisplay reads the email, name and role', () => {
  const base = { email: 'b@clinicbridge.co.kr', name: '김상담' };
  assert.deepStrictEqual(
    A.claimsForDisplay(jwt({ ...base, 'cognito:groups': ['counselor', 'admin'] })),
    { email: 'b@clinicbridge.co.kr', name: '김상담', role: 'admin' },
  );
  assert.equal(A.claimsForDisplay(jwt(base)).role, 'counselor');
  assert.equal(A.claimsForDisplay(jwt({ ...base, 'cognito:groups': ['counselor'] })).role, 'counselor');
  assert.equal(A.claimsForDisplay(jwt({ ...base, 'cognito:groups': 'admin' })).role, 'counselor');
  assert.strictEqual(A.claimsForDisplay(jwt({ email: 'b@clinicbridge.co.kr' })).name, null);
});

test('claimsForDisplay falls back to an empty counselor when the token cannot be read', () => {
  const part = (bytes) => 'h.' + Buffer.from(bytes).toString('base64url') + '.s';
  const badUtf8 = part([...Buffer.from('{"email":"'), 0xff, ...Buffer.from('","cognito:groups":["admin"]}')]);
  for (const bad of ['', 'a.b', 'a.!!!.c', part('not json'), jwt('x'), undefined, jwt(null), badUtf8]) {
    assert.deepStrictEqual(A.claimsForDisplay(bad), { email: '', name: null, role: 'counselor' }, String(bad));
  }
});

test('loginKey is the sub of the token, or the email when the sub cannot be read', () => {
  assert.equal(A.loginKey({ idToken: jwt({ sub: 'u-1', email: 'a@x' }), email: 'b@x' }), 'sub:u-1');
  for (const idToken of ['ID1', jwt({ sub: '' }), jwt({ sub: 7 }), jwt(null), undefined]) {
    assert.equal(A.loginKey({ idToken, email: 'a@x' }), 'email:a@x', String(idToken));
  }
  for (const auth of [{ idToken: 'ID1' }, { idToken: 'ID1', email: 7 }, {}, null, undefined]) {
    assert.equal(A.loginKey(auth), 'email:', JSON.stringify(auth));
  }
});
