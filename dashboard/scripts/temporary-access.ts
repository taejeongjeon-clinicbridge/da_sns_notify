// 표준출력은 Vercel의 비밀 환경 변수 입력으로만 전달한다.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { passwordHash } from '../lib/auth/temporary';

const role = process.argv[2];
if (process.stdout.isTTY || !['admin', 'counselor'].includes(role)) {
  throw new Error('권한을 지정하고 출력을 비밀 환경 변수 입력으로 연결하세요.');
}
const { TEMP_ACCESS_PASSWORD: password } = parseEnv(readFileSync('.env.local', 'utf8'));
if (!password?.trim() || password.length > 512) throw new Error('TEMP_ACCESS_PASSWORD 값을 확인하세요.');
const salt = randomBytes(16).toString('hex');
const hash = await passwordHash(password, salt);
process.stdout.write(['v1', role, salt, hash.toString('hex'), randomBytes(32).toString('hex')].join('.'));
