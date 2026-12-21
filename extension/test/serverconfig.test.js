const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../lib/serverconfig.js');

test('the server address and its origin pattern are the placeholder values', () => {
  assert.equal(C.SERVER_BASE_URL, 'https://inbound.invalid');
  assert.equal(C.SERVER_ORIGIN_PATTERN, 'https://inbound.invalid/*');
});

test('serverOriginPattern keeps the scheme and host and drops the port', () => {
  assert.equal(C.serverOriginPattern('http://localhost:3000'), 'http://localhost/*');
  assert.equal(C.serverOriginPattern('https://a.example.com'), 'https://a.example.com/*');
  assert.equal(C.serverOriginPattern('https://a.example.com:8443'), 'https://a.example.com/*');
});

test('serverOriginPattern returns null for anything that is not a bare http(s) origin', () => {
  for (const bad of ['https://a.example.com/', 'https://a.example.com/x', 'ftp://a.example.com', 'a.example.com', '', undefined]) {
    assert.strictEqual(C.serverOriginPattern(bad), null, String(bad));
  }
});

test('timeouts, the redirect path and the server paths', () => {
  assert.equal(C.SERVER_TIMEOUT_MS, 10000);
  assert.equal(C.PARSE_TIMEOUT_MS, 65000);
  assert.equal(C.LOGOUT_TIMEOUT_MS, 3000);
  assert.equal(C.AUTH_REDIRECT_PATH, 'auth');
  assert.deepEqual(C.SERVER_PATHS, {
    passwordSession: '/api/auth/temporary/session',
    authPassword: '/api/auth/temporary',
    authToken: '/api/auth/extension/token',
    authRefresh: '/api/auth/extension/refresh',
    authLogout: '/api/auth/extension/logout',
    me: '/api/me',
    health: '/api/health',
    inboundBatch: '/api/inbound/batch',
    inboundHeartbeat: '/api/inbound/heartbeat',
    reservations: '/api/reservations',
    reservationsByThread: '/api/reservations/by-thread',
    translate: '/api/translate',
    reservationParse: '/api/reservations/parse',
    priceItems: '/api/price-items',
    priceMatch: '/api/price-items/match',
  });
});

test('the server address is written exactly once in the source file', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'serverconfig.js'), 'utf8');
  assert.equal(src.split('https://inbound.invalid').length - 1, 1);
});
