// manifest 요건(기획서 2-2, 6-3). 확장 아이콘 배지('!')는 chrome.action 이 있어야 동작한다.
const test = require('node:test');
const assert = require('node:assert');
const m = require('../manifest.json');

test('item 1: manifest declares an action so chrome.action badge "!" works', () => {
  assert.ok(m.action && typeof m.action === 'object', 'action key missing');
  assert.equal(m.action.default_title, m.name);
  assert.equal(m.action.default_popup, undefined); // 팝업 없음(설정은 options 페이지)
});

test('permissions are exactly storage, alarms, clipboardWrite, identity', () => {
  assert.deepEqual([...m.permissions].sort(), ['alarms', 'clipboardWrite', 'identity', 'storage']);
  assert.deepEqual([...m.host_permissions].sort(), [
    'https://api-free.deepl.com/*', 'https://api.deepl.com/*', 'https://business.facebook.com/*', 'https://hooks.slack.com/*', 'https://inbound.invalid/*'
  ]);
});

test('item 6: options Slack menu carries the multi-install notice in its 운영 안내 card (spec 6-1, UI 수정 기획서 6-4)', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '../options/options.html'), 'utf8');
  const start = html.indexOf('id="card-ops"');
  assert.ok(start > html.indexOf('id="sec-slack"') && start < html.indexOf('id="sec-translate"'), '운영 안내 card must sit in the Slack menu');
  const sec = html.slice(start, html.indexOf('id="sec-translate"'));
  assert.match(sec, /여러 사람이 각자 설치하면 같은 알림이 사람 수만큼 게시됩니다/);
  assert.match(sec, /알림 담당 브라우저 1대에서만/);
});

test('the server host in the manifest is the address in lib/serverconfig.js', () => {
  assert.ok(m.host_permissions.includes(require('../lib/serverconfig.js').SERVER_ORIGIN_PATTERN));
  assert.deepEqual([...require('../lib/status.js').siteOrigins()].sort(), [...m.host_permissions].sort());
});

test('no key, oauth2 or extra permission; login files stay out of content scripts; every SW_EXTRA_FILES entry exists', () => {
  const fs = require('fs');
  const path = require('path');
  const ext = path.join(__dirname, '..');
  assert.equal(m.key, undefined);
  assert.equal(m.oauth2, undefined);
  for (const p of ['identity.email', 'clipboardRead']) assert.ok(!m.permissions.includes(p), p);
  // permissions·host_permissions 말고도 닿는 곳을 넓히는 키
  for (const k of ['optional_permissions', 'optional_host_permissions', 'externally_connectable', 'web_accessible_resources']) assert.equal(m[k], undefined, k);
  assert.deepEqual(m.content_scripts.map((c) => c.matches), [['https://business.facebook.com/*']]);
  const scripts = JSON.stringify(m.content_scripts);
  for (const s of ['serverconfig', 'authstate', 'pkce', 'sw/']) assert.ok(!scripts.includes(s), s);

  const found = /const SW_EXTRA_FILES = (\[[^\]]*\]);/.exec(fs.readFileSync(path.join(ext, 'background.js'), 'utf8'));
  assert.ok(found, 'SW_EXTRA_FILES line missing');
  const files = JSON.parse(found[1].replace(/'/g, '"'));
  assert.deepEqual(files, ['lib/serverconfig.js', 'lib/kst.js', 'lib/pkce.js', 'lib/authstate.js', 'sw/server.js', 'sw/auth.js', 'lib/inboundq.js', 'lib/unnamed.js', 'sw/inbound.js', 'sw/reservations.js', 'sw/prices.js']);
  for (const f of files) assert.ok(fs.existsSync(path.join(ext, f)), f);
});
