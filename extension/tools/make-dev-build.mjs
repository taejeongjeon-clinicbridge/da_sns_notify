// 서버 주소를 로컬로 바꾼 개발용 사본을 만든다. 원본 extension/ 은 읽기만 한다.
//   node extension/tools/make-dev-build.mjs [--server http://localhost:3000] [--out dist/extension-dev]
// 끝나는 값: 0 = 만들었다, 1 = 만들지 않았다(이유를 stderr 한 줄로).
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER = 'https://inbound.invalid'; // 원본에 적힌 서버 주소. 주소를 바꾸면 여기도 바꾼다.
const MARKER = '.mbx-dev-build';               // 이 파일이 있는 폴더만 지우고 다시 만든다.
const SERVER_RE = /^(https?):\/\/([^\/:?#]+)(?::\d+)?$/;
const HOST_RE = /^[A-Za-z0-9.-]+$/;            // '*'가 들면 모든 사이트 권한이 되고, 따옴표나 줄바꿈이 들면 사본이 깨진다.
const TEXT_RE = /\.(js|json|html|css)$/;

const SRC = fs.realpathSync.native(fileURLToPath(new URL('..', import.meta.url)));
const REPO = path.dirname(SRC);

function parseArgs(argv) {
  const opts = { '--server': 'http://localhost:3000', '--out': path.join(REPO, 'dist', 'extension-dev') };
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (!Object.hasOwn(opts, name)) throw new Error('모르는 인자입니다: ' + name);
    if (!value || value.startsWith('--')) throw new Error(name + ' 의 값이 없습니다');
    opts[name] = value;
  }
  const m = SERVER_RE.exec(opts['--server']);
  if (!m || !HOST_RE.test(m[2])) throw new Error('--server 는 http://호스트[:포트] 모양이어야 합니다(끝의 / 와 경로 없이): ' + opts['--server']);
  return { server: opts['--server'], hostPattern: m[1] + '://' + m[2] + '/*', out: path.resolve(opts['--out']) };
}

const lstat = (p) => fs.lstatSync(p, { throwIfNoEntry: false });

// 링크를 모두 푼 경로. 아직 없는 부분은 있는 윗폴더까지만 풀고 뒤에 그대로 붙인다.
function realPath(p) {
  return lstat(p) ? fs.realpathSync.native(p) : path.join(realPath(path.dirname(p)), path.basename(p));
}

// 글자가 아니라 디스크의 폴더 번호로 견준다(대소문자만 다른 경로도 같은 폴더다).
function sameFolder(a, b) {
  const [s, t] = [a, b].map((p) => fs.statSync(p, { bigint: true, throwIfNoEntry: false }));
  return !!s && !!t && s.dev === t.dev && s.ino === t.ino;
}

// inner 가 outer 자신이거나 그 안인가. 둘 다 realPath 를 거친 경로여야 한다.
function isWithin(outer, inner) {
  for (let p = inner; ; p = path.dirname(p)) {
    if (sameFolder(outer, p)) return true;
    if (p === path.dirname(p)) return false;
  }
}

// 지우고 만들어도 되는 폴더인지 보고 실제 경로를 돌려준다. 여기까지는 디스크를 바꾸지 않는다.
function checkOut(out) {
  const st = lstat(out);
  if (st && st.isSymbolicLink()) throw new Error('--out 이 링크입니다: ' + out);
  const real = realPath(out);
  if (isWithin(SRC, real) || isWithin(real, SRC)) throw new Error('--out 이 원본 extension 폴더와 겹칩니다: ' + out);
  if (st && !st.isDirectory()) throw new Error('--out 이 폴더가 아닙니다: ' + out);
  if (st && fs.readdirSync(real).length > 0 && !lstat(path.join(real, MARKER))?.isFile()) {
    throw new Error('이 도구가 만든 폴더가 아니어서 지우지 않았습니다: ' + out);
  }
  return real;
}

// test/, tools/, 이름이 '.'으로 시작하는 것, 개인 키(*.pem)는 싣지 않는다.
function shipped(src) {
  const rel = path.relative(SRC, src);
  if (rel === '') return true;
  if (rel === 'test' || rel === 'tools' || path.basename(rel).startsWith('.') || /\.pem$/i.test(rel)) return false;
  // 링크째 복사하면 아래에서 사본을 고칠 때 원본이 바뀐다.
  if (lstat(src).isSymbolicLink()) throw new Error('원본에 링크가 있습니다: ' + rel);
  return true;
}

function setAddress(dir, server, hostPattern) {
  const config = path.join(dir, 'lib', 'serverconfig.js');
  const parts = fs.readFileSync(config, 'utf8').split(PLACEHOLDER);
  if (parts.length !== 2) throw new Error('lib/serverconfig.js 에 ' + PLACEHOLDER + ' 가 한 번이 아니라 ' + (parts.length - 1) + '번 있습니다');
  fs.writeFileSync(config, parts.join(server));

  const file = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  // 운영 사본은 설치 폴더가 달라져도 같은 로그인 반환 주소를 사용한다.
  if (server === 'https://dadashboard-ivory.vercel.app' || server === 'https://da-dashboard-phi.vercel.app') {
    manifest.key = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtCxGlWBuuluGHb7IJQNsrjetcfKT+1NKmlkdAvlWTxwdxRwlSwZNE6Zd+TadVP42c0JY9mDPE+NIUOuvMfAWpPdzesM/xDpmhVc8Cqp1Qrh03biFEtQfVB+a2BbED9DdKmwq+lntknY7N/aH+ajBuk8s/+Qr8rN7T0C1ozxKwwrSH2Lu5Xcx+hZMJ8rWlhJooVvjEpJWhnqaTNF6YJPr22p15ZTWgzG/i+9mQdzTdzQjkhGu9aJhKu41vnaT/PvlZHL7sOJbidAQ5MNrVCsR4RzmNnXTH1BN5+uUiNKScJPHktVF+Q9X75FmACaXuxm3MuyocbQKTH9j3gPvGzOTawIDAQAB';
  }
  const hosts = manifest.host_permissions;
  const count = hosts.filter((h) => h === PLACEHOLDER + '/*').length;
  if (count !== 1) throw new Error('manifest.json 의 host_permissions 에 ' + PLACEHOLDER + '/* 가 한 번이 아니라 ' + count + '번 있습니다');
  hosts[hosts.indexOf(PLACEHOLDER + '/*')] = hostPattern;
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
}

function checkNoPlaceholder(dir) {
  const host = new URL(PLACEHOLDER).host;
  const left = fs.readdirSync(dir, { recursive: true })
    .filter((f) => TEXT_RE.test(f) && fs.readFileSync(path.join(dir, f), 'utf8').includes(host));
  if (left.length) throw new Error(host + ' 가 다른 파일에도 있습니다: ' + left.join(', '));
}

function build({ server, hostPattern, out }) {
  const dir = checkOut(out);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir); // 그사이 같은 이름이 생겼으면 여기서 멈춘다
  try {
    fs.cpSync(SRC, dir, { recursive: true, filter: shipped });
    setAddress(dir, server, hostPattern);
    checkNoPlaceholder(dir);
    fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ server }) + '\n');
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

try {
  const opts = parseArgs(process.argv.slice(2));
  build(opts);
  console.log(opts.out);
  console.log('chrome://extensions 에서 이 폴더를 불러온 뒤 확장 ID를 서버의 EXT_REDIRECT_URIS 에 넣으세요');
} catch (e) {
  console.error(String(e.message).replace(/\s*\n\s*/g, ' '));
  process.exitCode = 1;
}
