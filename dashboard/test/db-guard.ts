// 시험이 개발·운영 DB 에 닿지 않게 하는 검사. 접속하기 전에 부른다.
// 오류 글에는 주소를 넣지 않는다(비밀번호가 든다). URL 해석 오류도 cause 로 달지 않는다(Node 의 오류가 입력값을 들고 있다).

export const DEFAULT_TEST_DATABASE_URL = 'postgres://postgres:postgres@127.0.0.1:54329/inbound_test';

const SCHEMES = new Set(['postgres:', 'postgresql:']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function assertTestDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('시험 DB 주소가 올바른 URL 이 아닙니다.');
  }
  // pg 는 socket:// 같은 다른 scheme 을 unix socket 폴더로 읽는다.
  if (!SCHEMES.has(parsed.protocol)) {
    throw new Error('시험 DB 주소는 postgres:// 또는 postgresql:// 여야 합니다.');
  }
  // pg(pg-connection-string)는 쿼리의 host 키를 주소의 호스트보다 먼저 쓴다. 그러면 아래 호스트 검사를 비켜 간다.
  // 어느 키가 무엇을 바꾸는지 따지지 않고, 쿼리가 있으면 막는다.
  if (parsed.search !== '') {
    throw new Error('시험 DB 주소에는 쿼리(?…)를 붙일 수 없습니다.');
  }
  const database = parsed.pathname.slice(1);
  if (!database.endsWith('_test') || !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error('시험 DB 는 호스트가 localhost 또는 127.0.0.1 이고 이름이 _test 로 끝나야 합니다.');
  }
}
