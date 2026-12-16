// pnpm dev:keys — 로컬 발급자의 서명 키를 dashboard/.dev/ 에 만든다(구조 문서 4-3).
// private.pem(권한 0600)과 jwks.json(공개 키만). 둘 다 있으면 덮어쓰지 않는다. --force 면 새로 만든다.
// 키 내용은 찍지 않는다. .dev/ 는 .gitignore 에 있다.

import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDevKeyPair } from '../lib/auth/dev-token';

export function writeDevKeys(dir: string, opts: { force?: boolean } = {}): { created: boolean } {
  const privateKeyPath = path.join(dir, 'private.pem');
  const jwksPath = path.join(dir, 'jwks.json');
  // 하나만 있으면 짝이 맞지 않으므로 둘 다 새로 만든다.
  if (opts.force !== true && existsSync(privateKeyPath) && existsSync(jwksPath)) {
    return { created: false };
  }

  const pair = generateDevKeyPair();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // 있던 파일을 지우고 0600 으로 새로 만든다(writeFileSync 의 mode 는 새 파일에만 듣는다).
  rmSync(privateKeyPath, { force: true });
  writeFileSync(privateKeyPath, pair.privateKeyPem, { mode: 0o600 });
  chmodSync(privateKeyPath, 0o600);
  writeFileSync(jwksPath, `${JSON.stringify(pair.jwks, null, 2)}\n`);
  return { created: true };
}

function main(argv: string[]): void {
  const dir = path.resolve(import.meta.dirname, '..', '.dev');
  const { created } = writeDevKeys(dir, { force: argv.includes('--force') });
  if (created) {
    console.log('created .dev/private.pem and .dev/jwks.json');
  } else {
    console.log('already exists: .dev/private.pem and .dev/jwks.json (pnpm dev:keys --force to replace)');
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
