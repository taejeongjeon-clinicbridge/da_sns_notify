// tools/make-dev-build.mjs. 시험은 임시 폴더에만 쓴다(dist/ 에 쓰지 않는다).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const EXT = path.join(__dirname, '..');
const TOOL = path.join(__dirname, '../tools/make-dev-build.mjs'); // --out 은 늘 임시 폴더 안. EXT 나 그 윗폴더를 주지 않는다.
const MARKER = '.mbx-dev-build';

function run(args, tool) {
  // 사본의 도구는 사본 저장소에서 돌린다. 값이 빠진 --out 이 진짜 저장소를 가리킬 길이 없다.
  const cwd = tool ? path.join(path.dirname(tool), '../..') : undefined;
  return spawnSync(process.execPath, [tool || TOOL, ...args], { encoding: 'utf8', cwd });
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

function withTmp(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbx-dev-'));
  try { fn(tmp, path.join(tmp, 'out')); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function built(args) {
  const r = run(args);
  assert.equal(r.status, 0, r.stderr);
  return r;
}

// 예외로 죽어도 1로 끝나므로, 이유 한 줄을 적고 거절한 것인지까지 본다.
function refused(args, tool) {
  const r = run(args, tool);
  assert.equal(r.status, 1, args.join(' ') + ': ' + r.stdout + r.stderr);
  assert.match(r.stderr, /^[^\n]+\n$/, args.join(' '));
  return r;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

// 사본의 도구로 돌린다. 도구가 틀려도 원본 extension/ 은 다치지 않는다.
function cloneRepo(tmp) {
  const ext = path.join(tmp, 'repo', 'extension');
  fs.cpSync(EXT, ext, { recursive: true });
  return { repo: path.dirname(ext), ext, tool: path.join(ext, 'tools', 'make-dev-build.mjs') };
}

function swExtraFiles(dir) {
  const src = fs.readFileSync(path.join(dir, 'background.js'), 'utf8');
  return JSON.parse(/const SW_EXTRA_FILES = (\[[^\]]*\]);/.exec(src)[1].replace(/'/g, '"'));
}

test('the default build points at http://localhost:3000 and changes nothing else in the manifest', () => withTmp((tmp, out) => {
  const r = built(['--out', out]);
  assert.ok(r.stdout.includes(out));
  assert.match(r.stdout, /chrome:\/\/extensions 에서 이 폴더를 불러온 뒤 확장 ID를 서버의 EXT_REDIRECT_URIS 에 넣으세요/);
  assert.equal(r.stderr, '');

  const src = readJson(path.join(EXT, 'manifest.json'));
  const text = fs.readFileSync(path.join(out, 'manifest.json'), 'utf8');
  const m = JSON.parse(text);
  assert.deepEqual(m.host_permissions, [
    'https://business.facebook.com/*', 'https://hooks.slack.com/*', 'https://api.deepl.com/*', 'https://api-free.deepl.com/*', 'http://localhost/*'
  ]);
  assert.deepEqual(m.permissions, src.permissions);
  assert.deepEqual(m.content_scripts, src.content_scripts);
  assert.equal(m.name, src.name);
  assert.deepEqual({ ...m, host_permissions: null }, { ...src, host_permissions: null });
  assert.equal(text, JSON.stringify(m, null, 2) + '\n');

  const C = require(path.join(out, 'lib/serverconfig.js'));
  assert.equal(C.SERVER_BASE_URL, 'http://localhost:3000');
  assert.equal(C.SERVER_ORIGIN_PATTERN, 'http://localhost/*');
  assert.equal(fs.readFileSync(path.join(out, MARKER), 'utf8'), '{"server":"http://localhost:3000"}\n');
}));

test('--server sets the address, and the host pattern leaves the port out', () => withTmp((tmp, out) => {
  built(['--server', 'https://staging.example.com', '--out', out]);
  assert.equal(require(path.join(out, 'lib/serverconfig.js')).SERVER_BASE_URL, 'https://staging.example.com');
  assert.equal(readJson(path.join(out, 'manifest.json')).host_permissions[4], 'https://staging.example.com/*');

  const out2 = path.join(tmp, 'out2');
  built(['--out', out2, '--server', 'http://127.0.0.1:8080']);
  assert.equal(require(path.join(out2, 'lib/serverconfig.js')).SERVER_BASE_URL, 'http://127.0.0.1:8080');
  assert.equal(readJson(path.join(out2, 'manifest.json')).host_permissions[4], 'http://127.0.0.1/*');
}));

test('the build has every file the extension loads and leaves out test/, tools/ and dot files', () => withTmp((tmp, out) => {
  built(['--out', out]);
  const has = (f) => assert.ok(fs.existsSync(path.join(out, f)), f);
  assert.ok(!fs.existsSync(path.join(out, 'test')));
  assert.ok(!fs.existsSync(path.join(out, 'tools')));
  assert.deepEqual(walk(out).map((f) => path.basename(f)).filter((n) => n.startsWith('.')), [MARKER]);

  const m = readJson(path.join(EXT, 'manifest.json'));
  [m.background.service_worker, m.options_ui.page, ...Object.values(m.icons), ...m.content_scripts[0].js, ...m.content_scripts[0].css].forEach(has);
  swExtraFiles(out).forEach(has);
  const first = fs.readFileSync(path.join(out, 'background.js'), 'utf8').split('\n')[0];
  const imported = [...first.matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.ok(first.startsWith('importScripts(') && imported.length > 0);
  imported.forEach(has);
  has('options/server.js');

  // 개인 키는 어디에 있어도 싣지 않는다.
  const { ext, tool } = cloneRepo(tmp);
  for (const f of ['x.pem', 'lib/y.PEM']) fs.writeFileSync(path.join(ext, f), 'fake');
  const out2 = path.join(tmp, 'out2');
  assert.equal(run(['--out', out2], tool).status, 0);
  assert.deepEqual(walk(out2).filter((f) => /\.pem$/i.test(f)), []);
}));

test('no placeholder address is left in the build, and the source files are not touched', () => withTmp((tmp, out) => {
  const sources = ['manifest.json', 'lib/serverconfig.js'].map((f) => path.join(EXT, f));
  const before = sources.map((f) => fs.readFileSync(f, 'utf8'));
  built(['--out', out]);
  const texts = walk(out).filter((f) => /\.(js|json|html|css)$/.test(f));
  assert.ok(texts.length > 0);
  for (const f of texts) assert.ok(!fs.readFileSync(f, 'utf8').includes('inbound.invalid'), f);
  assert.deepEqual(sources.map((f) => fs.readFileSync(f, 'utf8')), before);
  for (const text of before) assert.ok(text.includes('inbound.invalid'));

  // 자리 표시가 정한 두 곳에 한 번씩 있지 않으면 만들지 않고, 만들다 만 폴더도 남기지 않는다.
  const { ext, tool } = cloneRepo(tmp);
  const bad = path.join(tmp, 'bad');
  const spoil = (file, change) => {
    const p = path.join(ext, file);
    const text = fs.readFileSync(p, 'utf8');
    fs.writeFileSync(p, change(text));
    refused(['--out', bad], tool);
    assert.ok(!fs.existsSync(bad), file);
    fs.writeFileSync(p, text);
  };
  spoil('options/options.css', (t) => t + '/* inbound.invalid */\n');
  spoil('lib/serverconfig.js', (t) => t + '// https://inbound.invalid\n');
  spoil('lib/serverconfig.js', (t) => t.replace('https://inbound.invalid', 'https://elsewhere.example'));
  spoil('manifest.json', (t) => t.replace('https://inbound.invalid/*', 'https://elsewhere.example/*'));
  spoil('manifest.json', (t) => t.replace('"https://inbound.invalid/*"', '"https://inbound.invalid/*", "https://inbound.invalid/*"'));
  assert.equal(run(['--out', bad], tool).status, 0);

  // 원본에 링크가 있으면 거절한다. 링크째 복사하면 사본을 고치는 일이 링크 너머의 원본을 고친다.
  const config = path.join(ext, 'lib/serverconfig.js');
  const real = path.join(tmp, 'serverconfig.js');
  fs.renameSync(config, real);
  fs.symlinkSync(real, config);
  refused(['--out', bad], tool);
  assert.ok(!fs.existsSync(bad));
  assert.equal(fs.readFileSync(real, 'utf8'), before[1]);
}));

test('a wrong --server, a missing value or an unknown argument builds nothing', () => withTmp((tmp, out) => {
  const { tool } = cloneRepo(tmp);
  const before = walk(tmp).sort();
  const servers = [
    'localhost:3000', 'http://localhost:3000/', 'http://localhost:3000/x', 'ftp://x', '',
    // 모든 사이트 권한이 되거나 깨진 파일이 되는 값
    'http://*', 'https://*', 'http://*:3000', 'http://*.com', 'http://user@host', 'http://a b', "http://a'b",
    'http://localhost\n', 'http://localhost:3000\n', ' http://localhost', 'http://localhost '
  ];
  for (const args of [
    ...servers.map((server) => ['--server', server, '--out', out]),
    ['--out', out, '--server'], ['--server', '--out', out], ['--out', out, '--nope'], ['--out'], ['--out', '']
  ]) {
    assert.match(refused(args, tool).stderr, /모양이어야 합니다|값이 없습니다|모르는 인자입니다/);
    assert.deepEqual(walk(tmp).sort(), before, JSON.stringify(args));
  }
}));

test('a folder the tool did not make is never deleted; an empty folder or an earlier build is replaced', () => withTmp((tmp, out) => {
  const keep = path.join(out, 'keep.txt');
  fs.mkdirSync(out);
  fs.writeFileSync(keep, 'mine');
  const kept = () => {
    assert.equal(fs.readFileSync(keep, 'utf8'), 'mine');
    assert.deepEqual(fs.readdirSync(out), ['keep.txt']);
  };
  for (const same of [out, out + path.sep, out + '/../out', path.join(tmp, 'OUT')]) {
    if (!fs.existsSync(same)) continue; // 대소문자를 가리는 디스크에서는 OUT 이 다른 폴더다
    refused(['--out', same]);
    kept();
  }
  fs.mkdirSync(path.join(tmp, 'a'));
  fs.symlinkSync(tmp, path.join(tmp, 'a', 'up'));
  refused(['--out', path.join(tmp, 'a', 'up', 'out')]);
  kept();
  refused(['--out', keep]);
  refused(['--out', path.join(keep, 'sub')]);
  kept();

  const empty = path.join(tmp, 'empty');
  fs.mkdirSync(empty);
  built(['--out', empty]);

  // 한 번 만든 폴더는 통째로 갈아 끼운다. 그 안의 링크가 가리키는 폴더는 건드리지 않는다.
  fs.writeFileSync(path.join(empty, 'stale.txt'), 'old');
  fs.symlinkSync(out, path.join(empty, 'elsewhere'));
  built(['--out', empty]);
  assert.ok(!fs.existsSync(path.join(empty, 'stale.txt')));
  assert.ok(!fs.existsSync(path.join(empty, 'elsewhere')));
  kept();

  // --out 자신이 링크면 표시 파일이 있어도 거절한다. 끊긴 링크도 같다.
  fs.writeFileSync(path.join(empty, 'stale.txt'), 'old');
  const link = path.join(tmp, 'link');
  fs.symlinkSync(empty, link);
  for (const l of [link, link + path.sep]) assert.match(refused(['--out', l]).stderr, /링크입니다/);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.ok(fs.existsSync(path.join(empty, 'stale.txt')) && fs.existsSync(path.join(empty, MARKER)));
  const broken = path.join(tmp, 'broken');
  fs.symlinkSync(path.join(tmp, 'nowhere'), broken);
  for (const l of [broken, path.join(broken, 'sub')]) refused(['--out', l]);
  assert.ok(!fs.existsSync(path.join(tmp, 'nowhere')));
}));

test('the tool never builds into, or over, the extension source', () => withTmp((tmp) => {
  // 원본 자리에 표시 파일이 있어도(지워도 되는 폴더처럼 보여도), 어떤 길로 가리켜도 거절한다.
  const { repo, ext, tool } = cloneRepo(tmp);
  fs.writeFileSync(path.join(repo, MARKER), '{}\n');
  fs.writeFileSync(path.join(ext, MARKER), '{}\n');
  fs.mkdirSync(path.join(ext, 'empty'));
  fs.symlinkSync(ext, path.join(tmp, 'to-ext'));
  fs.symlinkSync(repo, path.join(tmp, 'to-repo'));
  fs.symlinkSync(tmp, path.join(tmp, 'to-tmp'));
  fs.symlinkSync(path.join(ext, 'lib'), path.join(tmp, 'to-lib'));
  const before = walk(tmp).sort();
  const outs = [
    ext, repo, tmp, path.join(ext, 'empty'), path.join(ext, 'lib'), path.join(ext, 'new', 'deep'), path.join(ext, 'tools', 'x-devbuild-test'),
    ext + '/', repo + '/', ext + '/lib/..', ext + '/../extension/', ext + '/../../repo', ext + '/x/../tools/../new/',
    tmp + '/to-ext', tmp + '/to-ext/', tmp + '/to-ext/new', tmp + '/to-ext/empty', tmp + '/to-repo', tmp + '/to-repo/extension', tmp + '/to-repo/extension/new',
    tmp + '/to-tmp/repo', tmp + '/to-tmp/repo/extension/', tmp + '/to-lib/new'
  ];
  // 대소문자만 다른 경로. 대소문자를 가리는 디스크에는 그런 폴더가 없어 건너뛴다.
  if (fs.existsSync(path.join(tmp, 'REPO', 'EXTENSION'))) {
    outs.push(tmp + '/REPO', tmp + '/REPO/', repo + '/EXTENSION', tmp + '/Repo/Extension/', repo + '/EXTENSION/new', repo + '/EXTENSION/EMPTY', tmp + '/TO-REPO/Extension');
  }
  for (const out of outs) {
    // 복사하다 실패한 것이 아니라 손대기 전에 거절한 것이어야 한다.
    assert.match(refused(['--out', out], tool).stderr, /원본 extension 폴더와 겹칩니다|링크입니다/);
    assert.deepEqual(walk(tmp).sort(), before, out);
  }
  assert.ok(fs.existsSync(path.join(ext, 'empty')));
  assert.ok(!fs.existsSync(path.join(ext, 'new')));
}));
