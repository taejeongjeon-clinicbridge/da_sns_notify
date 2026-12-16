const test = require('node:test');
const assert = require('node:assert');
const nodeCrypto = require('node:crypto');
const P = require('../lib/pkce.js');

const REDIRECT = 'https://extid.chromiumapp.org/auth';

test('base64url uses the URL alphabet without padding', () => {
  assert.equal(P.base64url([251, 255, 254]), '-__-');
  assert.equal(P.base64url([]), '');
  assert.equal(P.base64url([0]), 'AA');
  assert.equal(P.base64url(new Uint8Array([251, 255, 254])), '-__-');
});

test('makeVerifier asks for 32 bytes and encodes them as 43 characters', () => {
  const asked = [];
  assert.equal(P.makeVerifier((n) => { asked.push(n); return new Uint8Array(n); }), 'A'.repeat(43));
  assert.deepEqual(asked, [32]);
  assert.equal(P.makeVerifier((n) => new Uint8Array(n).fill(255)), '_'.repeat(42) + '8');
});

test('makeVerifier with real random bytes fits the server shape and differs each time', () => {
  const a = P.makeVerifier((n) => nodeCrypto.randomBytes(n));
  const b = P.makeVerifier((n) => nodeCrypto.randomBytes(n));
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.match(b, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test('makeVerifier throws when the random source does not return 32 bytes', () => {
  assert.throws(() => P.makeVerifier(() => new Uint8Array(31)), /32/);
  assert.throws(() => P.makeVerifier(() => 'x'), /32/);
  const notBytes = {
    'a 32-character string': 'x'.repeat(32),
    'an array of empty slots': new Array(32),
    'an array of NaN': Array(32).fill(NaN),
    'an object with only a length': { length: 32 },
    'one value above 255': Array(32).fill(0).with(31, 256),
    'one negative value': Array(32).fill(0).with(31, -1),
    'one fraction': Array(32).fill(0).with(31, 1.5),
  };
  for (const [what, value] of Object.entries(notBytes)) assert.throws(() => P.makeVerifier(() => value), /32/, what);
});

test('challengeOf matches the RFC 7636 appendix B example', async () => {
  const sha = async (b) => nodeCrypto.createHash('sha256').update(Buffer.from(b)).digest();
  assert.equal(
    await P.challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', sha),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('challengeOf hands the hash a byte array and accepts an ArrayBuffer back', async () => {
  let got = null;
  const out = await P.challengeOf('dBjf', async (b) => { got = b; return new ArrayBuffer(32); });
  assert.ok(got instanceof Uint8Array);
  assert.deepEqual(Array.from(got), [100, 66, 106, 102]);
  assert.equal(out, 'A'.repeat(43));
});

test('buildStartUrl encodes the three values in a fixed order', () => {
  assert.equal(
    P.buildStartUrl('https://inbound.invalid', { redirectUri: REDIRECT, codeChallenge: 'c-_1', state: 's-_2' }),
    'https://inbound.invalid/api/auth/extension/start?redirect_uri=https%3A%2F%2Fextid.chromiumapp.org%2Fauth&code_challenge=c-_1&state=s-_2',
  );
});

test('parseRedirect returns the decoded code when the state matches', () => {
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=abc&state=S1', 'S1'), { ok: true, code: 'abc' });
  assert.equal(P.parseRedirect(REDIRECT + '?code=a%2Bb&state=S1', 'S1').code, 'a+b');
});

test('parseRedirect reports why a redirect is not usable, checking the state first', () => {
  const fail = (reason) => ({ ok: false, reason });
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=abc&state=S2', 'S1'), fail('state'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=abc', 'S1'), fail('state'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=abc', null), fail('state'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=abc&state=', ''), fail('state'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?error=access_denied&state=S1', 'S1'), { ok: false, reason: 'error', error: 'access_denied' });
  assert.deepEqual(P.parseRedirect(REDIRECT + '?error=x&state=S2', 'S1'), fail('state'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?state=S1', 'S1'), fail('no_code'));
  assert.deepEqual(P.parseRedirect(REDIRECT + '?code=&state=S1', 'S1'), fail('no_code'));
  for (const bad of ['not a url', undefined, 123]) assert.deepEqual(P.parseRedirect(bad, 'S1'), fail('bad_url'));
});
