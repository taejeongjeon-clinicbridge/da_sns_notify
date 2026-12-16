// 시험이 개발·운영 DB 에 닿지 않게 하는 검사. 접속하기 전에 부른다.
// 오류 글에는 주소를 넣지 않는다(비밀번호가 든다). URL 해석 오류도 cause 로 달지 않는다(Node 의 오류가 입력값을 들고 있다).

export const DEFAULT_TEST_DATABASE_URL = 'postgres://postgres:postgres@localhost:54329/inbound_test';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function assertTestDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('시험 DB 주소가 올바른 URL 이 아닙니다.');
  }
  // pg 는 쿼리의 host·dbname 같은 키로 주소의 호스트와 DB 를 바꾼다. 그래서 쿼리가 있으면 막는다.
  if (parsed.search !== '') {
    throw new Error('시험 DB 주소에는 쿼리(?…)를 붙일 수 없습니다.');
  }
  const database = parsed.pathname.slice(1);
  if (!database.endsWith('_test') || !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error('시험 DB 는 호스트가 localhost 또는 127.0.0.1 이고 이름이 _test 로 끝나야 합니다.');
  }
}
