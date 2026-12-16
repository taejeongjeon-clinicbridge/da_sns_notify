# 03. 3단계 인입 구현 계획

작성일 2026-12-17 · 기준 `00-architecture.md`(이하 "구조 문서"), 기획서 `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md` §4·§5·§10·§13, 코드는 커밋 `3e02fab` 상태(1단계와 2단계의 Task 11까지 들어옴)

**목표.** 익스텐션이 감지한 새 문의(이름 있는 인입, 이름 미확인 인입, 감지 신호)를 서버로 보내 DB에 쌓고, 날짜별 인입 표를 웹에서 확인한다. 서버나 로그인이 없으면 익스텐션이 72시간까지 보관했다가 보내고, 설정 화면이 무엇을 보냈고 무엇이 남았는지 보인다.

**확인한 범위.** 이 계획의 시험은 저장소 밖 임시 폴더에 코드를 만들어 모두 돌려 본 것이다(2026-12-17, Node 24.22.1, Postgres 17). 아래의 시험 수와 기대값은 그때의 실제 값이다. 구현 전 점검(`.superpowers/sdd/03-inbound/preflight.md`)에서 나온 것을 넣은 뒤 같은 방법으로 다시 돌렸다. **실제 Chrome·실제 Meta 화면·실제 서버 주소에서는 확인하지 않았다**(사람이 확인할 것, 미룬 D1).

## Global Constraints

모든 작업의 구현 세션과 검토 세션이 지킨다. 각 작업의 "먼저 읽을 것"이 이 절을 가리킨다.

1. **서버가 죽거나 로그인이 없어도 Slack 알림, 번역, 번역 전송은 그대로 돈다. 직렬 큐(`runSerial`) 안에서 `fetch`를 부르지 않는다. 로그인한 적 없는 상태에서는 배지와 Slack 동작이 지금과 완전히 같고 `sw/*.js`는 `fetch`를 한 번도 부르지 않는다. 상담사가 누르지 않은 말풍선을 읽지 않고, 대화를 자동으로 열거나 누르거나 스크롤하지 않고, Meta DOM을 바꾸지 않는다. 외부 요청은 service worker만 한다. 서버 로그에 이름·전화번호·폼 원문을 남기지 않는다. 데이터는 `/api/**`의 `route()`로만 나간다(page는 서버에서 데이터를 그리지 않는다). 로컬 커밋만 하고 푸시하지 않는다.**
2. 답과 보고는 한국어. 화면 글자는 작업 글에 적힌 것을 그대로 쓴다. 식별자·경로·명령·커밋 글은 영어.
3. 작업의 "쪽"이 D면 `dashboard/`만, E면 `extension/`만 고친다(Task 17은 `dashboard/`를 고치고 `extension/`은 읽기만 한다). 두 쪽의 작업은 같은 폴더에서 함께 돌 수 있다(Task 17만 E 작업과 함께 돌지 않는다). 다른 쪽에 보이는 변경은 남의 것이니 올리거나 되돌리지 않고, `git status`·`git diff`에는 늘 경로를 붙인다. D 작업 둘이 함께 돌 때는 `typecheck`·`lint`·`test`·`build`가 상대의 쓰다 만 파일로도 실패한다. 자기 파일의 실패가 아니면 고치지 말고 상대가 커밋한 뒤 다시 돌린다. `app/`, `web/`, `chrome-extension/`, `mac/`(저장소 최상위)은 동결된 옛 코드라 건드리지 않는다.
4. **시험을 먼저 쓰고 실패하는 것을 본다.** "먼저 쓸 시험"의 번호 하나가 `test()`·`it()` 하나다(`it.each`는 줄 수만큼 센다). 더 넣거나 합치지 않는다. 더 필요한 확인은 같은 시험 안에 넣는다. 시험 이름은 번호 뒤에 무엇을 보는지 적는다(익스텐션은 영어, `dashboard/`는 한국어. 옆 파일과 같게).
5. 기존 시험은 작업 글이 적은 곳만 고친다. 그 밖의 기존 시험은 한 줄도 고치지 않고 통과해야 한다.
6. 익스텐션 모듈은 지금 모양 그대로다: 번들러·`import`·`package.json` 없음, `(function (root) { … })(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));`. `lib/*.js`는 순수 함수다(DOM·`chrome`·`fetch`·`Date.now()`·난수 없음. 시각과 번호는 인자로 받는다). `sw/*.js`는 `const sw = root.sw; if (!sw) return;`으로 시작한다.
7. **직렬 큐 규칙**(구조 문서 7-5). `background.js`의 처리 안에서 불리는 함수(`inbound.onCandidate`, `inbound.onBadge`)는 이미 큐 안이다. `loadState`·`saveState`와 그것만 쓰는 `slackReady`·`liveInboxPaths`·`readFullSettings`만 부른다. `fetch`, `sw.server.*`, `sw.auth.*`, `runSerial`을 부르면 교착되거나 Slack이 10초씩 밀린다. `onHandled`·`onTick`에 건 함수는 큐 밖이다. 저장소를 만질 때만 `runSerial`을 짧게 쓴다.
8. 배선 시험은 `extension/test/swenv.js`의 `makeEnv`를 쓰고 베끼지 않는다. service worker는 `vm` 안에서 돌므로 거기서 온 객체는 `node:assert`의 `deepEqual`·`equal`로 견준다(`node:assert/strict`는 컨텍스트가 달라 실패한다). 그 `deepEqual`은 **배열 안에서 기대값이 `null`이면 무엇이든 통과시킨다**(Node 24.22.1에서 확인: `deepEqual(['S'], [null])`이 통과). `null`을 기대하는 값은 배열에 넣지 말고 `assert.equal(값, null)`로 따로 본다(객체의 속성이면 괜찮다). 가짜 시계가 없다: 72시간, 5분, 재시도 간격은 지난 시각을 저장소에 심어 시험한다. `crypto.randomUUID`는 uuid가 아닌 `'id-…'`를 주므로 uuid 모양을 단언하지 않는다. 직렬 큐 안에서 보내기를 기다리면(7번을 어기면) 시험이 실패하지 않고 끝없이 멈춘다. 배선 시험은 `--test-timeout=60000`을 붙여 돌려 어느 시험인지 본다.
9. 로그에는 고정된 글자와 허용된 열쇠만 쓴다. 익스텐션은 `console.debug('짧은 고정 글자')`, 서버는 `lib/log.ts`(`code`, `count`, `userId` 등). 이름·계정 번호·토큰·요청 본문을 넣지 않는다. DB 오류의 글에는 값이 들 수 있으니 `log.debugError(err)`로만 넘긴다(개발에서만 찍힌다).
10. **서버 핸들러는 일을 한 뒤 401을 던지지 않는다**(익스텐션과 웹은 401이면 갱신하고 같은 요청을 다시 보낸다). 성공이 200이 아니면 `created()`·`noContent()`(`server/reply.ts`)를 쓴다. 핸들러가 `Response`를 돌려주면 `route()`가 던진다.
11. 새 의존을 더하지 않는다. `dashboard/package.json`과 `pnpm-lock.yaml`은 이 단계에서 바뀌지 않는다. 설치 명령도 돌리지 않는다.
12. DB 시험은 `dashboard/`에서 `pnpm test:db`(기본 DB `inbound_test`). DB 시험을 쓰는 다른 세션과 함께 돌면 한쪽은 `DATABASE_URL_TEST`의 DB 이름만 `inbound_b_test`로 바꾼다. `.env*`와 `.dev/`의 내용을 열거나 커밋하지 않는다(`.env.example`은 괜찮다). 프로세스를 이름으로 끄지 않는다.
13. 커밋은 `feat/meta-inbox-extension`에 로컬로만. 자기 파일만 `git add <경로…>`하고 `git commit -m "…" -- <같은 경로…>`로 남긴다(다른 세션이 같은 index를 쓴다). 커밋 뒤 `git show --stat HEAD`로 자기 파일만 있는지 본다. 커밋 하나, 영어 명령문 한 줄, 끝에 자기 세션의 attribution 줄. 푸시 금지.
14. 줄 번호는 `3e02fab` 기준이고 앞 작업이 고치면 밀린다. 늘 함께 적힌 함수·시험 이름으로 찾는다. `background.js`(955줄), `options/options.js`(1,119줄), `server/boundaries.test.ts`, 구조 문서는 통째로 읽지 않는다.
15. 작업 글에 없는 것을 정해야 하면 구조 문서를 따르고, 거기에도 없으면 더 막는 쪽을 골라 보고에 적는다. 두 문서는 같아야 한다(아래 "구조 문서에 함께 넣은 것"). 다른 곳을 찾으면 작업 글을 따르고 보고에 적는다.
16. context를 절반 가까이 썼으면 통과하는 상태까지만 커밋하고 한 일과 남은 일을 적어 `PARTIAL`로 끝낸다.

### 이 계획이 정한 것과 근거

| 정한 것 | 근거 |
| --- | --- |
| 로그인한 사람은 `lib/authstate.js`의 `loginKey(auth)`로 견준다: 토큰의 `sub`, 읽을 수 없으면 이메일. `auth`에 `sub`를 저장하지 않는다 | 저장하면 2단계의 저장 모양과 시험을 고쳐야 하고 얻는 것이 없다. 토큰은 이미 저장돼 있어 그때 읽으면 된다 |
| DB 오류의 분류. **접속 실패**(남은 항목을 시도하지 않음): SQLSTATE가 없는 오류, 08·57P 계열, 53300. **값 탓**(`INVALID`): 22 계열. 23 계열은 `retry` | 접속 거절·시간 초과·끊긴 연결은 SQLSTATE가 없다(`ECONNREFUSED`, `EPIPE`, pg의 `timeout exceeded when trying to connect`). 57P01–03은 서버가 내려가거나 뜨는 중, 53300은 접속이 가득 참이다. 23 계열(빈 값·제약·외래 열쇠)은 값 탓이 아니다: 표의 제약은 zod 스키마가 먼저 보므로 여기까지 왔으면 서버나 migration의 잘못이고(23503은 `reported_by`가 가리키는 `users` 행이 없는 것), `INVALID`로 답하면 모든 브라우저가 대기열을 지운다. 치르는 값: 늘 실패하는 항목은 72시간 남고, 그동안 그 브라우저의 보내기가 최대 1시간 간격으로 늘어진다 |
| `db/client.ts`의 5초 제한은 그대로 둔다(빈자리를 기다리는 시간에도 걸린다) | 묶음 저장은 항목마다 한 문씩 **차례로** 보내므로 요청 하나가 접속을 하나만, 그것도 몇 ms씩 쓴다. 여섯째 요청이 5초를 기다리려면 다섯 접속이 모두 오래 걸리는 질의를 하고 있어야 하는데, 저장에는 그런 질의가 없다. 예외 둘은 검토에서 나왔다: 잠긴 표나 끊긴 망(질의 시간 제한으로 막는다. 구조 문서 3장. Task 5의 수정), 그리고 긴 기간의 분석 읽기가 여럿 겹칠 때(366일 동시 11건이면 2건이 500. 이 단계의 화면은 30일만 읽고, 7단계가 긴 기간을 열기 전에 푼다). 그래도 넘으면 위 규칙대로 `retry`라 잃지 않는다. Task 2는 주석만 더한다 |
| `GET /api/analytics/inbound-daily`의 기간은 최대 366일, 날짜는 2000–2099년 | 한도가 없으면 요청 하나가 끝없이 읽는다. 9999년은 날짜 더하기가 깨져 400이 아니라 500이 된다(확인함) |
| zod의 날짜 검사에 `abort: true` | zod 4는 앞 검사가 실패해도 뒤의 `refine`을 돌린다. 없으면 `from=bad`가 500이 된다(확인함) |
| `.tsx` 시험은 새 의존 없이 node에서 돈다: `react-dom/server`의 `renderToStaticMarkup`, `next/headers`는 `vi.mock`, 상태를 읽는 일은 순수 함수로 뺀다 | 임시 폴더에서 확인. `vitest.config.ts`에 `oxc: { jsx: { runtime: 'automatic' } }`만 넣으면 된다(없으면 `.tsx` 시험이 import 분석에서 실패한다). 누르고 입력하는 시험이 많아지는 5단계에서 DOM 도구를 정한다. 그때의 후보 `jsdom` 31.3.0은 Node `^22.22.2 \|\| ^24.15`를 요구해 지금의 `engines`(`>=22.12.0`)보다 좁다 |
| 규약 대조 시험을 하나 둔다(Task 17): 실제 익스텐션 코드가 만든 요청을 실제 경로 함수에 넣는다 | 3단계는 두 쪽을 따로 만든다. 열쇠 하나, 시각 모양 하나가 어긋나면 모든 항목이 `INVALID`가 되어 **버려진다** |

### 구조 문서에 함께 넣은 것

이 계획을 쓰며 정한 것은 2026-12-17에 구조 문서에도 그대로 넣었다(두 문서가 같다). 무엇을 어디에 넣었는지만 적는다.

| 구조 문서 | 넣은 것 | 까닭 |
| --- | --- | --- |
| 5-2 | DB 접속 실패로 보는 오류(SQLSTATE 없음, 08·57P 계열, 53300), 23 계열은 `retry`, `clockSkewMs`의 쓰임 | 위 표 · 아래 7-6 |
| 7-3 | `inboundState.sentDate`, `pending`의 `assetId`, 기록의 `names`와 `pending`의 `name`(수가 아니라 이름) | 화면은 "오늘 보낸 인입"이다 · 알림 대상 계정을 바꾼 직후의 이름이 다른 계정의 배지에 붙는다 · 한 고객이 이어서 여러 번 쓰면 후보가 여러 번 온다. 수만 세면 이름 미확인이 사라진다(+3에 이름 하나가 세 번 → 0건. 기획서 §5-2는 2건) |
| 7-4 | `GET_SERVER_STATUS`에 `lastBeatOkAt`, `channelsOpen`(16개), 오늘이 아닌 `sent…`는 0 | 목업의 "감지 신호" 줄을 그릴 값이 없다 |
| 7-5 | 고쳐야 하는 기존 시험에 `sw-refresh.test.js`, `sw-auth.test.js` | Task 10, 11, 12 |
| 7-6 | 한 이름은 기록 하나에서 한 번만 센다 · 500건이 넘으면 나눠 넣는다 · PC 시계가 서버보다 빠르면 서버 시각으로도 오늘일 때만 `seen`에 적는다 · 오늘이 아닌 `seen`은 비운다 · 먼저 온 이름은 건수까지 모두 뺀다 · 감지 신호가 서버 끊김과 회복을 적고 기다리던 묶음을 깨운다 · 로그인하면 기다림을 버린다 · PC 시계가 뒤로 가면 기다리지 않는다 · 72시간은 로그인과 상관없이 버린다 | 위 줄 · 서버의 한도가 500이라 자르면 나머지를 잃는다 · 자정 직전에 온 고객의 다음 날 인입이 하루 종일 막힌다 · 로그아웃한 브라우저에 고객 이름이 남는다 · 기획서 §5-2의 규칙은 "증가 건수에서 이름 수를 뺀 나머지" · 보낼 인입이 없는 동안 서버가 꺼지면 칩이 "로그인됨"으로 남는다 · 돌아온 뒤 최대 1시간을 기다리지 않게 |
| 8장 1.15·1.16, 3.7, 7.5 | 배포 순서(migration → 서버 → 익스텐션) · 새 DOM 시험 의존 없음(5단계에서 다시 정한다) · 분석 화면 도움말의 동명이인 글 | 옛 서버는 모르는 열쇠를 `INVALID`로 답한다 · 위 표 · 기획서 §5-1의 글을 맡은 작업이 없었다 |
| 9장 Q21 | 느린 PC의 자정 직후 문의는 전날 것이 된다 | 빠른 시계만 적혀 있었다 |

구조 문서의 3.1–3.7과 "먼저 할 일"은 여기서 17개로 나눴다(작업 목록. Task 2는 1단계 재검토의 몫).

## 사람이 확인할 것

작업의 완료 조건이 아니다. 3단계가 끝난 뒤 사람이 본다.

1. 먼저 `dashboard/`에서 `pnpm db:migrate`(표가 없으면 모든 인입이 `ITEM_RETRY`이고 분석 화면은 오류다). 로컬 서버와 개발용 사본(`node extension/tools/make-dev-build.mjs`)으로 한 바퀴: 설정 화면에서 로그인하고 수신함을 열어 둔 뒤, 새 문의가 오면 `http://localhost:3000/analytics`의 오늘 줄이 1 늘어나는지. 같은 고객이 또 보내도 그대로인지.
2. 그 상태에서 서버를 끈다. 알림 담당 브라우저는 늦어도 5–6분 안에 서버 칩이 "연결 안 됨"이 되고, 그동안에도 Slack 알림과 번역이 되는지. 서버를 다시 켜면 5–6분 안에 칩이 돌아오고 보관한 인입이 **감지한 날짜로** 들어가는지(알림 담당이 아닌 브라우저는 감지 신호가 없어 다음 시도까지 최대 1시간이 걸린다). 로그아웃했다가 다시 로그인하면 보관한 인입이 바로 나가는지.
3. 설정 화면 "로그인·기록" 메뉴의 카드 세 개가 목업과 같아 보이는지, 480px 이하의 좁은 창에서 넘치지 않는지.
4. 웹의 없는 주소(`/nope`)와 오류 화면. 오류 화면은 브라우저에서 그려지므로 HTML만 받아서는 보이지 않는다. 운영 빌드를 `AUTH_MODE=local`로 띄워 `/analytics`를 열면 볼 수 있다.
5. **목업에 없어 이 계획이 정한 글**(바꾸려면 글자만 바꾼다)
   - 설정 화면: `아직 보낸 적 없음` · `정상 · 마지막 전송 없음` · `권한 필요 · 시작하기의 1단계에서 허용하세요` · `PC 시계가 서버와 N분 다릅니다.` · `서버가 저장하지 못해 다시 보냅니다(코드).` · `지금까지 보관 한도를 넘겨 버린 인입 N건.` · `지금까지 서버가 받지 않은 인입 N건.` · `알림 대상 계정 없음`과 그 설명 · `Slack 주소 없음`과 그 설명 · `열린 채널: 없음` · 도움말의 `먼저 아래 다섯 가지를 확인하세요.`
   - 웹: `이름 미확인은 통합에 넣지 않습니다.` · `2026-11-17 ~ 2026-12-16 · 30일` 모양의 기간 줄 · 감지 시간이 1시간이 안 되면 `N분` · `불러오는 중…` · `다시 읽기` · `다시 시도` · `서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.` · 404·500 화면의 글 전부 · 브라우저 탭 제목 `분석 · 고객 인입·예약·매출`
6. 알림 담당이 아닌 브라우저는 감지 신호를 보내지 않으므로, 보낼 인입이 없는 동안 서버가 꺼져도 칩이 "로그인됨"으로 남는다. 다음 인입을 보내다 실패하면 "연결 안 됨"이 된다(알고 둔 것이다).
7. "서버로 보내는 것" 카드는 목업 글 그대로 "아래 셋뿐"이고 셋째가 예약이다. 서버가 보낸 사람(`reported_by`)을 저장하므로 목업에 없는 한 문장(`로그인한 계정으로 보내므로 누가 보냈는지도 서버에 남습니다.`)을 더했다. 예약은 4단계에 생기므로 3단계만 배포하면 아직 없는 기능이 적혀 있는 셈이다. 그리고 4단계의 예약 **조회**(대화를 열 때 나간다, 기획서 §10)는 이 셋에 없다. 4단계에서 글을 고친다(구조 문서 8장 4단계에 적어 뒀다).
8. 배포할 때의 순서: migration → 서버 → 익스텐션. 인입 항목에 열쇠를 더하는 나중의 변경도 같다(옛 서버는 모르는 열쇠를 `INVALID`로 답하고, 그러면 익스텐션이 그 인입을 지운다).

## 작업 목록

| Task | 쪽 | 내용 | 구조 문서 | 먼저 끝나야 하는 Task | 새 시험 | 누적 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | E | 로그인한 사람이 바뀌면 보내지 않기: `lib/authstate.js`의 `loginKey`, `sw/server.js` | 8장 3단계 "먼저 할 일" | 2단계 | 4 | E 463 |
| 2 | D | 1단계 재검토의 작은 것 다섯 | (1단계) | 없음 | 14 | unit 752 |
| 3 | D | `domain/inbound.ts`(이름·시각·열쇠), `domain/schemas/inbound.ts` | 3.1 | 2 | 27 | unit 779 |
| 4 | D | `0002_inbound.sql`, `db/types.ts`, `db/repos/inbound.ts`의 저장 둘, `test/ctx.ts` | 3.1 | 3 | 7 | db 106 |
| 5 | D | `POST /api/inbound/batch`와 핸들러 | 3.1 | 4 | 24 | unit 796 · db 113 |
| 6 | D | `domain/detection.ts`, `POST /api/inbound/heartbeat` | 3.2 | 5 | 8 | unit 802 · db 115 |
| 7 | D | 읽기(`namedCells`·`unnamedDays`·`beats`), `inboundDays`, `GET /api/analytics/inbound-daily` | 3.2 | 6 | 4 | unit 803 · db 118 |
| 8 | E | `lib/inboundq.js`(대기열) | 3.3 | 1 | 12 | E 475 |
| 9 | E | `lib/unnamed.js`(이름 미확인 기록) | 3.4 | 1 | 7 | E 482 |
| 10 | E | `sw/inbound.js`의 모으기, `background.js`의 두 곳, 목록들 | 3.5 | 8, 9 | 9 | E 491 |
| 11 | E | `sw/inbound.js`의 보내기와 감지 신호 | 3.5 | 10 | 12 | E 503 |
| 12 | E | `GET_SERVER_STATUS`의 열쇠 둘, `options/helpers.js`의 줄 만들기 | 3.6 | 11 | 5 | E 508 |
| 13 | E | 설정 화면: 카드 둘, 현재 상태 두 줄, Slack·도움말 글 | 3.6 | 12 | 4 | E 512 |
| 14 | D | `lib/client/api.ts`(화면의 API 호출) | 3.7 | 2 | 9 | unit 812 |
| 15 | D | `.tsx` 시험 환경, layout 시험, 404·500 화면, 제목 | 3.7 | 2 | 2 | unit 814 |
| 16 | D | 날짜별 인입 표와 분석 화면의 첫 판 | 3.7 | 7, 14, 15 | 4 | unit 818 |
| 17 | D | 규약 대조 시험(익스텐션 코드 ↔ 서버 경로) | 3.1·3.5 | 7, 11 | 3 | db 121 |
| (미룸) D1 | E | 실제 수신함에서 확인 | 3.8 | 실제 Meta 화면, 서버 주소 | | |

기준: 익스텐션 459, `dashboard/` unit 738 · db 99. 누적은 번호 순서로 끝냈을 때의 수다. 함께 돌려 순서가 바뀌면 "시작할 때의 수 + 새 시험"으로 본다.

**함께 돌려도 되는 짝**
- D 하나와 E 하나는 함께 돌 수 있다. **17만 예외다**: `extension/`의 지금 파일을 읽으므로 E 작업(12·13)이 도는 동안에는 돌리지 않는다. E는 1 → (8, 9) → 10 → 11 → 12 → 13, D는 2 → 3 → 4 → 5 → 6 → 7 → 16이고 14·15는 2 뒤 아무 때나.
- 8과 9는 함께 돌 수 있다(서로 다른 새 파일 둘씩). 14는 3–7과, 15는 3–7·14와 함께 돌 수 있다(겹치는 파일이 없다. 빌드는 아래 줄).
- `pnpm build`는 한 번에 하나만 돌린다(모두 같은 `.next`를 쓴다. 둘이 겹치면 `ENOTEMPTY`로 실패한다. `pnpm dev`가 떠 있을 때도 돌리지 않는다). 빌드하는 작업은 2, 5, 7, 15, 16이다. 15는 2 바로 뒤에 혼자 돌리거나, 5·7과 겹치면 지휘 세션이 빌드 차례를 정한다.
- DB 시험을 쓰는 작업은 4, 5, 6, 7, 17이고 서로 차례라 겹치지 않는다. 검토 세션이 함께 DB 시험을 돌리면 그쪽이 `inbound_b_test`를 쓴다.
- 함께 돌지 않는 것: 같은 파일을 고치는 5·6(`server/handlers/inbound.ts`), 3·7(`domain/inbound.ts`), 4·6·7(`db/repos/inbound.ts`), 10·11(`sw/inbound.js`), 12·13(`options/`).

### Task 1: 로그인한 사람이 바뀌면 보내지 않기 (구조 문서 8장 3단계 "먼저 할 일")

**목표.** `sw/server.js`의 `request`가 토큰 갱신이나 401을 기다리는 사이 **다른 사람**이 로그인했으면 보내지 않고 `LOGIN_REQUIRED`를 돌려준다. 지금은 앞 사람의 요청이 새 사람의 토큰으로 나간다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 이 작업의 글은 `### Task 2` 앞에서 끝난다(모든 작업이 같다. 다른 작업의 글은 읽지 않는다).
- `extension/sw/server.js`의 `readLogin`, `refresh`, `sendWithLogin`(68–102줄), `extension/lib/authstate.js` 전체(`decodePayload`, `filled`가 이미 있다).
- `extension/test/sw-server.test.js` 1–50줄(머리의 `IN`, `loginRequired`, `start`, `refreshTo`), `extension/test/authstate.test.js`의 머리.
- 구조 문서 7-2의 "서버 호출" 가운데 "로그인한 사람이 바뀌면 보내지 않는다" 항목.

**만들거나 고칠 파일**
- 고침: `extension/lib/authstate.js`, `extension/sw/server.js`, `extension/test/authstate.test.js`, `extension/test/sw-server.test.js`(뒤의 둘은 끝에 더하기만)

**인터페이스**

```js
// lib/authstate.js: root.loginKey 로 내보낸다. 던지지 않는다
loginKey(auth) → string
  토큰을 읽을 수 있고 sub 가 빈 글자가 아닌 글자면 'sub:' + sub
  아니면 'email:' + (auth.email 이 빈 글자가 아닌 글자면 그것, 아니면 '')     auth 가 undefined 여도 'email:'
```

`sendWithLogin(req)`의 차례:
1. `readLogin()`이 null이면 `failure('LOGIN_REQUIRED', 0)`. `who = root.loginKey(auth)`를 적어 둔다.
2. 안쪽 함수 `readSameLogin()`: `readLogin()`을 다시 부르고, 그 사람의 `loginKey`가 `who`와 같으면 그 `auth`, 아니면 null.
3. `needsRefresh`면 `refresh()`. 실패면 지금처럼 `failure(early.code, 0)`. 성공이면 `readSameLogin()`, null이면 `failure('LOGIN_REQUIRED', 0)`.
4. 보낸다. 401이 아니면 그대로 돌려준다.
5. 401이면 `readSameLogin()`. 같은 사람이고 토큰이 보낸 것과 같으면 `refresh()`(실패면 `failure(renewed.code, 401)`) 뒤 다시 `readSameLogin()`. 같은 사람인데 토큰이 이미 바뀌었으면 갱신 없이 그것을 쓴다. null이면 `failure('LOGIN_REQUIRED', 401)`.
6. 한 번만 다시 보낸다. 또 401이면 `failure('LOGIN_REQUIRED', 401)`.

**지킬 것**
1. `loginKey`의 값은 견주는 데만 쓴다. 저장하거나 응답에 넣거나 로그에 남기지 않는다.
2. 기존 시험의 토큰 `'ID1'`, `'ID2'`는 읽을 수 없어 이메일로 견준다(둘 다 같은 이메일이라 그대로 통과한다). 기존 시험은 한 줄도 고치지 않는다.

**먼저 쓸 시험**

`test/authstate.test.js` 끝에 1건(`jwt = (p) => 'h.' + Buffer.from(JSON.stringify(p)).toString('base64url') + '.s'`)
1. `loginKey`: `{ idToken: jwt({ sub: 'u-1', email: 'a@x' }), email: 'b@x' }` → `'sub:u-1'` · `{ idToken: 'ID1', email: 'a@x' }` → `'email:a@x'` · `jwt({ sub: '' })`와 `jwt({ sub: 7 })`에 `email: 'a@x'` → `'email:a@x'` · `{ idToken: 'ID1' }`와 `undefined` → `'email:'`.

`test/sw-server.test.js` 끝에 3건. 준비: `A1 = { idToken: fakeJwt({ sub: 'A', n: 1 }), email: 'a@clinicbridge.co.kr' }`, `A2`(sub A, n 2, 같은 이메일, `refreshToken: 'R2'`), `B`(sub B, `b@clinicbridge.co.kr`, `refreshToken: 'RB'`), `post = { method: 'POST', path: '/api/x', body: { k: 1 } }`. 곧 만료는 `expiresAt: Date.now() + 60000`.
2. 먼저 갱신하는 동안: 곧 만료되는 `A1`, `/api/x`는 늘 200, `refreshTo(env, B)` → `request(post)`가 `loginRequired(0)`, 갱신 1번, `env.calls.length === 0`, 저장된 이메일은 `b@…`. 같은 상황에서 `refreshTo(env, A2)`면 `{ ok: true, status: 200, json: { a: 1 } }`이고 `Authorization`이 `'Bearer ' + A2.idToken`.
3. 401 뒤: ① `/api/x`가 답하기 전에 저장소의 `auth`를 `IN(B)`로 바꾸고 401(`TOKEN_EXPIRED`)을 준다 → `loginRequired(401)`, 요청 1번, 갱신 0번. ② 늘 401이고 `refreshTo(env, B)` → `loginRequired(401)`, 요청 1번.
4. 토큰을 읽을 수 없을 때: 곧 만료되는 `'ID1'`, `refreshTo(env, { idToken: 'ID2', email: 'b@clinicbridge.co.kr' })` → `loginRequired(0)`, 요청 0번.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- 구현 전: `node --test extension/test/authstate.test.js extension/test/sw-server.test.js` → 새 4건이 실패(옛 코드는 B의 토큰으로 보낸다).
- 구현 뒤: 같은 명령 → 29 pass. `node --test extension/test/*.test.js` → 463 pass, 0 fail.

**범위 밖.** `sw/auth.js`. `auth`의 저장 모양. 예약(4단계)의 안내 글.

**커밋**

```bash
git add extension/lib/authstate.js extension/sw/server.js extension/test/authstate.test.js extension/test/sw-server.test.js
git commit -m "Do not send a request as another person who logged in meanwhile" -- extension/lib/authstate.js extension/sw/server.js extension/test/authstate.test.js extension/test/sw-server.test.js
```

### Task 2: 1단계 재검토의 작은 것 다섯 (1단계)

**목표.** `.superpowers/sdd/01-server-skeleton/final-rereview.md`의 Minor를 닫는다. 동작이 바뀌는 것은 `rateLimited` 하나다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 위 재검토 글의 "새로 생긴 문제"와 "범위 밖 관찰"(79–95줄).
- `dashboard/scripts/check-prod.mjs`의 `FAKE_COGNITO`(49–55줄)와 `C2 AUTH_MODE=cognito`의 `locationPrefix`(252줄), `server/errors.ts`의 `rateLimited`(87–91줄)와 `errors.test.ts`의 `describe('rateLimited')`, `db/client.ts`의 `createDb`, `lib/auth/verifier.ts` 1–6줄.
- `server/boundaries.test.ts`의 `SCREEN_FILE`(33–34줄), `findReached`, 파일 끝의 `reached`·`PAGE`·`DB`와 두 `it.each('14. …')`.

**만들거나 고칠 파일** (모두 고침, 모두 `dashboard/` 아래)
- `scripts/check-prod.mjs`, `server/errors.ts`, `server/errors.test.ts`, `db/client.ts`, `lib/auth/verifier.ts`, `server/boundaries.test.ts`

**지킬 것**
1. `FAKE_COGNITO.COGNITO_DOMAIN`을 `'check.invalid'`로 바꾼다. 지금 값은 실재할 수 있는 AWS 주소다. 검사는 밖으로 요청하지 않지만, 같은 값으로 로그인 흐름을 돌려 보면 가짜 토큰이 그리로 나간다. 302의 `locationPrefix`는 이 상수로 만들어지므로 따로 고치지 않는다. 다른 시험 파일의 `x.auth.…amazoncognito.com`은 요청이 나가지 않는 가짜라 그대로 둔다.
2. `rateLimited(retryAfterSec)`: 유한한 수면 지금처럼 `Math.max(1, Math.ceil(…))`, 아니면 60초(`DEFAULT_RETRY_AFTER_SEC`). 주석에 그렇게 적는다.
3. `db/client.ts`는 값(5000)을 바꾸지 않고 주석만 한 줄 더한다: `5초는 새 접속뿐 아니라 다섯이 모두 쓰이는 동안 빈자리를 기다리는 시간에도 걸린다. 한 요청은 접속을 한 번에 하나만 쓴다.`(판단의 근거는 "이 계획이 정한 것" 표)
4. `lib/auth/verifier.ts` 4줄의 주석을 두 줄로 바꾼다: `설정된 JWKS 를 받지 못하거나 그 겉모양이 틀리면 토큰 탓이 아니므로 INTERNAL 이다(다시 로그인해도 풀리지 않는다).` / `풀 ID 를 잘못 적은 배포는 여기까지 오지 않는다: 진짜 토큰의 iss 가 설정과 달라 모두 401 이다(리전만 틀리면 풀 ID 앞부분과 어긋나 ConfigError 다).` 코드는 그대로다.
5. `SCREEN_FILE`에 더한다: 최상위 `middleware`, 그리고 `app/` 아래 어디든 `forbidden`, `unauthorized`, `sitemap`, `robots`, `manifest`, 숫자가 붙을 수 있는 `icon`·`apple-icon`·`opengraph-image`·`twitter-image`(`icon2.tsx`). 주석에 까닭을 적는다(metadata 파일은 `route()` 없이 주소가 되고, middleware는 모든 요청 앞에서 돈다). 비슷한 이름(`app/…/icons.tsx`, `lib/middleware.ts`)은 시작점이 아니다.

**먼저 쓸 시험**

`server/errors.test.ts`의 `describe('rateLimited')` 표에 3줄
1. `NaN` → 60 · 2. `Infinity` → 60 · 3. `-Infinity` → 60.

`server/boundaries.test.ts`의 첫 `14.` 묶음 뒤에 `it.each` 하나(11줄). 파일마다 `{ [file]: "import '@/server/a';", 'server/a.ts': "import '@/db/client';", ...DB }`를 넣어 `reached`가 `` [`${file}: ④ ${file} → server/a.ts → db/client`] ``와 같은지 본다.
4–14. `middleware.ts`, `app/sitemap.ts`, `app/robots.ts`, `app/manifest.ts`, `app/icon.tsx`, `app/icon2.tsx`, `app/(app)/z/apple-icon.tsx`, `app/(app)/z/opengraph-image.tsx`, `app/twitter-image.tsx`, `app/forbidden.tsx`, `app/unauthorized.tsx`.

이미 있는 `14. 통과시킨다`의 셋째 줄("화면이 아닌 파일, …")에 `'app/(app)/z/icons.tsx'`와 `'lib/middleware.ts'`(둘 다 `import '@/db/client';`)를 더한다(시험 수는 그대로).

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- 구현 전: `npx vitest run --project unit server/errors.test.ts server/boundaries.test.ts` → 새 14건이 실패.
- 구현 뒤: `pnpm test` → 752 passed. `pnpm typecheck`, `pnpm lint` 오류 0.
- `pnpm build && pnpm check:prod` → 마지막 줄 `check:prod OK`. `.dev/`의 키가 없으면 `먼저 pnpm dev:keys`로 끝난다. 그때는 `pnpm dev:keys`를 한 번 돌린다(키의 내용은 열지 않는다).

**범위 밖.** pool의 크기와 시간, `verifier.ts`의 코드, 재검토에 적힌 다른 관찰.

**커밋**

```bash
git add dashboard/scripts/check-prod.mjs dashboard/server/errors.ts dashboard/server/errors.test.ts dashboard/db/client.ts dashboard/lib/auth/verifier.ts dashboard/server/boundaries.test.ts
git commit -m "Keep check:prod off real hosts and guard Retry-After and special app files" -- dashboard/scripts/check-prod.mjs dashboard/server/errors.ts dashboard/server/errors.test.ts dashboard/db/client.ts dashboard/lib/auth/verifier.ts dashboard/server/boundaries.test.ts
```

### Task 3: 인입의 규칙과 요청 모양 (구조 문서 3.1)

**목표.** 이름 정리, 감지 시각 규칙, "하루·계정·채널·이름 1건"의 열쇠를 순수 함수로 만들고, 인입 API의 요청 스키마를 만든다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 5-2(인입), 6장에서 `domain/inbound.ts`와 `domain/kst.ts` 부분.
- `dashboard/domain/kst.ts`의 내보내는 함수(`kstDateOf(Date)`, `addDays`, `kstStartOf`).

**만들거나 고칠 파일** (만듦, `dashboard/` 아래)
- `domain/inbound.ts`, `domain/inbound.test.ts`, `domain/schemas/inbound.ts`, `domain/schemas/inbound.test.ts`(`domain/schemas/` 폴더도 새로)

**인터페이스**

```ts
// domain/inbound.ts
export const CHANNELS = ['instagram_direct', 'wec'] as const;
export type Channel = (typeof CHANNELS)[number];
export const normalizeName: (s: string) => string;                    // trim 만
export function resolveDetectedAt(detectedAt: Date, now: Date): { at: Date } | { reject: 'TOO_OLD' };
export interface NamedKey { kstDate: string; assetId: string; channel: Channel; name: string }
export function namedKey(item: { assetId: string; channel: Channel; name: string; at: Date }): NamedKey;

// domain/schemas/inbound.ts
export const channelSchema;        // z.enum(CHANNELS)
export const inboundBatchSchema;   // strictObject({ items: array(unknown) 1~100 })  겉모양만
export const inboundItemSchema;    // kind 로 가르는 discriminatedUnion, 두 쪽 모두 strictObject
export type InboundItem;           // { id, assetId, channel, detectedAt: Date, kind: 'named', name } | { …, kind: 'unnamed', count }
export const heartbeatSchema;      // strictObject({ assetId, channelsOpen: channel[] 최대 2 })  빈 배열도 받는다
export type Heartbeat;
```

**지킬 것**
1. `resolveDetectedAt`: `now − detectedAt`이 80시간(`80 * 3_600_000` ms)을 **넘으면** `TOO_OLD`. 정확히 80시간은 받는다. 미래의 시각은 `now`로 당긴다.
2. 이름은 앞뒤 공백만 지운다. 대소문자, 안쪽 공백, 전화번호를 바꾸지 않는다(가리면 다른 번호가 한 고객이 된다).
3. 항목: `id`는 `z.uuid()`, `assetId`는 1~100자, `detectedAt`은 `z.iso.datetime()`(끝이 `Z`인 ISO 글자)을 `Date`로 바꾼다, `name`은 trim 한 **뒤** 1~200자, `count`는 1~500의 정수(`z.int()`). 모르는 키는 거절한다(미리보기를 실수로 보내도 저장되지 않는다).

**먼저 쓸 시험** (`NOW = new Date('2026-12-16T05:00:00.000Z')`)

`domain/inbound.test.ts` (5건)
1. `normalizeName`: `'  Emily Carter\n'` → `'Emily Carter'` · `'+82 10-1234-5678'`과 `'Emily  Carter'`(공백 둘)는 그대로 · `'   '` → `''`.
2. 지난 시각과 지금은 그대로: 1시간 전 → `{ at: 그 시각 }`, `NOW` → `{ at: NOW }`.
3. 10시간 뒤 → `{ at: NOW }`.
4. 80시간 전 → `{ at: 그 시각 }`, 80시간 1ms 전 → `{ reject: 'TOO_OLD' }`.
5. `namedKey`: `{ assetId: '123', channel: 'wec', name: ' Kim ' }`에 `at` `2026-12-15T14:59:59.999Z` → `{ kstDate: '2026-12-15', assetId: '123', channel: 'wec', name: 'Kim' }`, `2026-12-15T15:00:00.000Z` → `kstDate` `'2026-12-16'`.

`domain/schemas/inbound.test.ts` (22건). 바른 값: `ID = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f'`, `NAMED = { id: ID, kind: 'named', assetId: '123', channel: 'instagram_direct', name: ' Emily Carter ', detectedAt: '2026-12-16T05:00:00.000Z' }`, `UNNAMED = { id: ID, kind: 'unnamed', assetId: '123', channel: 'wec', count: 2, detectedAt: 같음 }`.
6. 바른 항목: `NAMED` → `name: 'Emily Carter'`, `detectedAt`이 `Date` · `UNNAMED` → `detectedAt`만 `Date` · 이름 `'가'.repeat(200)`은 통과.
7–25. `it.each` 19줄, 모두 실패해야 한다: `NAMED`에 `preview: 'hello'` / `id: 'id-1'` / `kind: 'other'` / `channel: 'messenger'` / `name: '   '` / `name: '가'.repeat(201)` / `name: undefined` / `count: 1`, `UNNAMED`에 `count: 0` / `501` / `1.5` / `'2'` / `detectedAt: 'yesterday'` / `'2026-02-30T00:00:00.000Z'` / `1765861200000` / `assetId: ''`, 그리고 값 자체가 `'x'` / `null` / `[]`.
26. `inboundBatchSchema`: 통과 `{ items: [NAMED] }`, `{ items: ['x', null, 3] }`, 100개 · 실패 101개, `{ items: [] }`, `{ items: {} }`, `{}`, `{ items: [1], x: 1 }`.
27. `heartbeatSchema`(`assetId: '123'`): `channelsOpen`이 `[]`, `['wec']`, `['instagram_direct', 'wec']`면 통과 · `['all']`, `undefined`, `['wec','wec','wec']`, 모르는 키 `at: 1`이면 실패.

**돌릴 명령과 기대 결과** (`dashboard/`에서): `npx vitest run --project unit domain` → 새 27건 통과. `pnpm test` → 779 passed. `pnpm typecheck`·`pnpm lint` 오류 0.

**범위 밖.** 집계(`inboundDays`, Task 7), 감지 시간(Task 6), DB.

**커밋**

```bash
git add dashboard/domain/inbound.ts dashboard/domain/inbound.test.ts dashboard/domain/schemas/inbound.ts dashboard/domain/schemas/inbound.test.ts
git commit -m "Add the inbound rules and request schemas" -- dashboard/domain/inbound.ts dashboard/domain/inbound.test.ts dashboard/domain/schemas/inbound.ts dashboard/domain/schemas/inbound.test.ts
```

### Task 4: 인입 표와 저장 (구조 문서 3.1)

**목표.** 인입 표 셋을 만들고, 이름 있는 인입과 이름 미확인 인입을 한 문씩 저장하는 함수를 만든다. 뒤 단계의 핸들러 시험도 쓸 `Ctx` 도우미를 `test/`에 둔다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 3장 머리(형 변환 규칙)와 `0002_inbound.sql` 부분.
- `dashboard/db/migrations/0001_users.sql`, `db/types.ts`, `db/repos/users.ts`, `test/setup-db.ts`(시험마다 표를 비운다), `server/http.ts`의 `Ctx`와 `lib/auth/identity.ts`의 `Identity`.

**만들거나 고칠 파일** (`dashboard/` 아래)
- 만듦: `db/migrations/0002_inbound.sql`, `db/repos/inbound.ts`, `db/repos/inbound.db.test.ts`, `test/ctx.ts` · 고침: `db/types.ts`

**인터페이스**

```sql
-- 0002_inbound.sql (3단계)
create table inbound_named (
  id bigint generated always as identity primary key,
  kst_date date not null,
  asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  sender_name text not null check (char_length(sender_name) between 1 and 200),
  first_detected_at timestamptz not null,
  reported_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (kst_date, asset_id, channel, sender_name)
);
create table inbound_unnamed (
  id bigint generated always as identity primary key,
  client_id uuid not null unique,
  kst_date date not null,
  asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  count integer not null check (count between 1 and 500),
  detected_at timestamptz not null,
  reported_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index on inbound_unnamed (kst_date);
create table detection_heartbeats (
  id bigint generated always as identity primary key,
  asset_id text not null,
  received_at timestamptz not null,
  ig_open boolean not null,
  wa_open boolean not null,
  reported_by uuid not null references users(id)
);
create index on detection_heartbeats (received_at);
```

```ts
// db/types.ts: InboundNamedTable, InboundUnnamedTable, DetectionHeartbeatsTable 을 더하고 Database 에 넣는다
//   id: Generated<number> · kst_date: string · channel: 'instagram_direct' | 'wec' · created_at: ColumnType<Date, Date | undefined, never>
// db/repos/inbound.ts
export type SaveResult = 'accepted' | 'duplicate';
export interface SaveNamedInput extends NamedKey { at: Date; reportedBy: string }
export async function saveNamed(db: Db, input: SaveNamedInput): Promise<SaveResult>;
export interface SaveUnnamedInput { clientId: string; kstDate: string; assetId: string; channel: Channel; count: number; at: Date; reportedBy: string }
export async function saveUnnamed(db: Db, input: SaveUnnamedInput): Promise<SaveResult>;
// test/ctx.ts
export const TEST_NOW = new Date('2026-12-16T05:00:00.000Z');
export async function makeCtx(overrides?: Partial<Omit<Identity, 'userId'>> & { now?: Date }): Promise<Ctx>;
```

**지킬 것**
1. 함수 하나가 문 하나다. 트랜잭션도, 미리 읽어 보는 질의도 없다(두 브라우저가 같은 이름을 동시에 보낸다).
2. `saveNamed`: 네 열의 충돌에서 `first_detected_at`을 **더 이른 값일 때만** 고치고, `reported_by`는 바꾸지 않는다. 새로 넣었는지는 한 문으로 가른다(Postgres 17에서 확인함):

   ```ts
   .onConflict((oc) => oc
     .columns(['kst_date', 'asset_id', 'channel', 'sender_name'])
     .doUpdateSet((eb) => ({ first_detected_at: eb.ref('excluded.first_detected_at') }))
     .whereRef('inbound_named.first_detected_at', '>', 'excluded.first_detected_at'))
   .returning(sql<boolean>`xmax = 0`.as('inserted'))     // 0 이면 지금 넣은 행. 고칠 것이 없는 충돌은 행을 돌려주지 않는다
   .executeTakeFirst();
   return row?.inserted ? 'accepted' : 'duplicate';
   ```
3. `saveUnnamed`: `client_id`가 이미 있으면 `doNothing`이고 `duplicate`. `returning('id')`의 행이 있으면 `accepted`.
4. DB 오류는 잡지 않고 그대로 던진다(분류는 Task 5).
5. `makeCtx`: `upsertUserBySub`로 `users` 행을 넣고 `{ identity, db: getTestDb(), now }`를 돌려준다. 기본값은 `sub: 'sub-1'`, `email: 'dev@clinicbridge.co.kr'`, `name: null`, `role: 'counselor'`, `via: 'bearer'`, `now: TEST_NOW`. 같은 `sub`로 다시 부르면 같은 사람이다.
6. 시험을 한 번이라도 돌린 뒤 `0002_inbound.sql`을 고쳤으면 시험 DB를 비우고 다시 돌린다(실행기는 파일 이름만 기억해 고친 내용을 넣지 않는다. 틀린 SQL이 옛 표 덕에 통과할 수 있다): `/opt/homebrew/opt/postgresql@17/bin/psql 'postgres://postgres:postgres@localhost:54329/inbound_test' -c 'drop schema public cascade; create schema public;'`. `inbound_b_test`로 돌렸으면 그 DB도 같다. 그 DB를 쓰는 다른 세션이 없을 때 한다.

**먼저 쓸 시험** (`db/repos/inbound.db.test.ts`, 7건. `beforeEach`에서 `me = (await makeCtx()).identity.userId`, `other = makeCtx({ sub: 'sub-2', email: 'b@clinicbridge.co.kr' })`의 것. `named(o)`의 기본값: `kstDate '2026-12-16'`, `assetId '123'`, `instagram_direct`, `'Emily Carter'`, `at 2026-12-16T05:00:00.000Z`, `reportedBy me`. `unnamed(o)`: `clientId '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f'`, 같은 날짜·계정, `wec`, `count 2`, 같은 시각)
1. 새 이름 → `'accepted'`, 행 하나: `{ id: 1, kst_date: '2026-12-16', asset_id: '123', channel: 'instagram_direct', sender_name: 'Emily Carter', first_detected_at: 그 시각, reported_by: me, created_at: expect.any(Date) }`.
2. 같은 열쇠를 다시: `07:00Z`에 `other`가 → `'duplicate'`, 행은 `05:00Z`·`me` 그대로 · `03:00Z`에 `other`가 → `'duplicate'`, 행은 `03:00Z`·`me` · `03:00Z`로 또 → `'duplicate'`.
3. 열쇠의 네 부분: 기본, `kstDate: '2026-12-17'`, `channel: 'wec'`, `assetId: '999'`, `name: 'emily carter'`가 모두 `'accepted'`, 행 5개.
4. 접속 넷을 먼저 열어 둔 뒤(`pg_sleep(0.05)` 넷을 `Promise.all`로) 같은 저장 네 개를 `Promise.all`로 → `'accepted'`가 정확히 하나, 행 하나.
5. `saveUnnamed`: `'accepted'` → 같은 `clientId`에 `count: 9, kstDate: '2026-12-17'` → `'duplicate'`이고 원래 값(`2`, `'2026-12-16'`) 그대로 → 다른 `clientId '00000000-0000-4000-8000-000000000001'` → `'accepted'`.
6. 표의 제약(오류의 `code`): 이름 `''`과 201자, `channel: 'messenger'`, `count` 501과 0 → 모두 `'23514'` · 이름 `'a\u0000b'` → `'22021'` · `reportedBy '00000000-0000-4000-8000-000000000009'` → `'23503'`.
7. KST 날짜가 DB의 계산과 같다: `2026-12-15T14:59:59.999Z`, `2026-12-15T15:00:00.000Z`, `2026-12-16T14:59:00.000Z`를 `kstDateOf`로 저장한 뒤 `select kst_date = (first_detected_at at time zone 'Asia/Seoul')::date as same from inbound_named`이 셋 다 `true`.

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test:db` → 106 passed(`test/setup-db.ts`가 시험 DB에 새 migration을 스스로 넣는다). `pnpm test`는 779 그대로. `pnpm typecheck`·`pnpm lint` 오류 0.

**범위 밖.** `saveBeat`(Task 6), 읽기 함수(Task 7), 개발 DB의 migration(사람이 `pnpm db:migrate`).

**커밋**

```bash
git add dashboard/db/migrations/0002_inbound.sql dashboard/db/types.ts dashboard/db/repos/inbound.ts dashboard/db/repos/inbound.db.test.ts dashboard/test/ctx.ts
git commit -m "Add the inbound tables and idempotent saves" -- dashboard/db/migrations/0002_inbound.sql dashboard/db/types.ts dashboard/db/repos/inbound.ts dashboard/db/repos/inbound.db.test.ts dashboard/test/ctx.ts
```

### Task 5: `POST /api/inbound/batch` (구조 문서 3.1)

**목표.** 인입 묶음을 항목마다 따로 저장하고, 항목마다 `accepted`·`duplicate`·`rejected`·`retry`로 답한다. 어떤 실패에도 저장할 수 있는 항목을 잃지 않는다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 5-2의 `POST /api/inbound/batch` 부분(항목마다의 결과 표, 시각 규칙).
- `dashboard/server/http.ts`의 `route`·`Ctx`·`EMPTY_SEGMENT`·`RouteFn`, `lib/log.ts`, `app/api/me/route.ts`와 `server/handlers/me.ts`(경로와 핸들러의 모양), `test/local-auth.ts` 머리.
- Task 3·4가 만든 `domain/inbound.ts`, `domain/schemas/inbound.ts`, `db/repos/inbound.ts`, `test/ctx.ts`.

**만들거나 고칠 파일** (만듦, `dashboard/` 아래)
- `server/handlers/inbound.ts`, `server/handlers/inbound.test.ts`, `app/api/inbound/batch/route.ts`, `app/api/inbound/batch/route.db.test.ts`

**인터페이스**

```ts
// server/handlers/inbound.ts
type ItemResult =
  | { id: string | null; status: 'accepted' | 'duplicate' | 'retry' }
  | { id: string | null; status: 'rejected'; reason: 'TOO_OLD' | 'INVALID' };
export async function inboundBatchHandler(ctx: Ctx, input: { items: unknown[] }): Promise<{ serverTime: string; results: ItemResult[] }>;
// app/api/inbound/batch/route.ts
export const POST = route('counselor', inboundBatchSchema, inboundBatchHandler);
```

**지킬 것**
1. `results`는 `items`와 길이·순서가 같다. `id`는 받은 값 그대로, 글자가 아니면 `null`(항목이 객체가 아니어도).
2. 항목 하나의 차례: `inboundItemSchema.safeParse` 실패 → `INVALID` / `resolveDetectedAt(item.detectedAt, ctx.now)`가 `reject` → `TOO_OLD` / named는 `saveNamed(ctx.db, { ...namedKey({ ...item, at }), at, reportedBy: ctx.identity.userId })`, unnamed는 `saveUnnamed(… clientId: item.id, kstDate: kstDateOf(at) …)`.
3. 저장이 던지면 오류를 셋으로 가른다.

   ```ts
   function faultOf(err: unknown): 'value' | 'down' | 'other' {
     const code = (err as { code?: unknown } | null)?.code;
     // SQLSTATE 가 없으면 DB 가 답한 것이 아니다(접속 거절·시간 초과·끊긴 연결). 숫자가 하나는 든다: 'EPIPE' 와 가른다
     if (typeof code !== 'string' || !/^(?=.*\d)[0-9A-Z]{5}$/.test(code)) return 'down';
     if (/^08|^57P|^53300$/.test(code)) return 'down';
     // 23 계열(빈 값·제약·외래 열쇠)은 값 탓으로 보지 않는다. 표의 제약은 스키마가 먼저 보므로 여기까지 왔으면 서버나 migration 의 잘못이고, 버리면 잃는다
     return /^22/.test(code) ? 'value' : 'other';
   }
   ```
   `value` → `rejected`/`INVALID`. `other` → 그 항목만 `retry`, 다음 항목은 계속한다. `down` → 그 항목과 **남은 항목 모두** `retry`이고 더 시도하지 않는다(접속 시도 하나가 5초까지 걸려, 계속하면 익스텐션의 10초를 넘고 이미 저장한 결과도 전하지 못한다). 남은 항목은 형식도 보지 않는다.
4. 응답이 200이므로 저장 실패는 로그로만 보인다. 묶음 끝에 한 줄씩: `retry`가 있으면 `log.error({ code: down ? 'INBOUND_DB_DOWN' : 'INBOUND_RETRY', count })`, `rejected`가 있으면 `log.warn({ code: 'INBOUND_REJECTED', count })`. 오류 자체는 `log.debugError(err)`로만.
5. `serverTime`은 `ctx.now.toISOString()`. 핸들러는 어떤 경우에도 401을 던지지 않는다.

**먼저 쓸 시험**

`server/handlers/inbound.test.ts` (17건. `vi.mock('@/db/repos/inbound', () => ({ saveNamed: vi.fn(), saveUnnamed: vi.fn() }))`, 기본은 둘 다 `'accepted'`. `ctx = { identity: { userId: 'u1' }, db: {}, now: 2026-12-16T05:00Z }`. `id(n) = '00000000-0000-4000-8000-' + 12자리 n`. `named(n)`의 이름은 `Guest n`. `sqlError(code) = Object.assign(new Error('row (Emily Carter) ' + code), { code })`. `console.log/warn/error`를 모으고 `NODE_ENV`는 `production`으로 둔다)
1–2. 값 탓 `22021`, `22P02`: 첫 저장이 던지면 `[{ id: id(1), status: 'rejected', reason: 'INVALID' }, { id: id(2), status: 'accepted' }]`.
3–9. 그 밖 `40001`, `42P01`, `57014`, `53100`, `23503`, `23502`, `23514`: `[{ id: id(1), status: 'retry' }, { id: id(2), status: 'accepted' }]`, 로그 한 줄 `{ level: 'error', code: 'INBOUND_RETRY', count: 1 }`.
10–16. 접속 실패 `ECONNREFUSED`, code 없는 `new Error('timeout exceeded when trying to connect')`, `EPIPE`, `08006`, `57P01`, `57P03`, `53300`: 첫 저장은 성공, 둘째가 던진다. `[named(1), named(2), named(3), { id: id(4) }, 'x']` → `accepted`, `retry` 넷(마지막의 `id`는 `null`), `saveNamed`는 두 번만 불림, 로그 한 줄 `{ level: 'error', code: 'INBOUND_DB_DOWN', count: 4 }`, 로그 전체에 `Emily`·`Guest`가 없다.
17. 형식 오류가 나머지를 막지 않고 `id`를 그대로 돌려준다: `[named(1, { id: 'id-1' }), { id: 5 }, null, 'x', [], named(2, { preview: 'hi' }), named(3)]` → `id`가 `'id-1', null, null, null, null, id(2)`인 `INVALID` 여섯과 `id(3)` `accepted`, 로그 한 줄 `{ level: 'warn', code: 'INBOUND_REJECTED', count: 6 }`.

`app/api/inbound/batch/route.db.test.ts` (7건. 파일 최상위에서 `setupLocalAuthEnv()`, 경로는 `beforeAll`에서 동적 import. 1–5는 `inboundBatchHandler(await makeCtx({ now }), { items })`, 시각은 따로 안 적으면 `2026-12-16T05:00:00.000Z`)
18. `named(1)`, 같은 이름을 `04:00Z`로 `named(2)`, 같은 이름을 `instagram_direct`로 `named(3)`, `unnamed(4)`, 같은 `unnamed(4)` → `accepted, duplicate, accepted, accepted, duplicate`. `inbound_named`는 두 행이고 첫 행의 `first_detected_at`은 `04:00Z`.
19. KST 경계: `2026-12-15T14:59Z`와 `15:01Z`의 같은 이름 → 둘 다 `accepted`, `kst_date` `'2026-12-15'`, `'2026-12-16'`.
20. 시계: `2026-12-20T05:00Z`의 named와 unnamed → 둘 다 `accepted`이고 `kst_date '2026-12-16'`, 시각은 `TEST_NOW` · `2026-12-12T20:59:59Z` → `TOO_OLD`.
21. `preview: 'x'`가 든 항목, 이름 `'a\u0000b'`(DB가 거절), 바른 항목 → `INVALID, INVALID, accepted`.
22. 실제로 닿지 않는 DB: `createDb('postgres://postgres:postgres@127.0.0.1:1/x_test')`를 `ctx.db`로 → 두 항목 모두 `retry`(끝에 `destroy()`).
23. 경로로: 익스텐션 토큰(`tokensFor({ audience: 'local-ext' })`)으로 named·unnamed(`detectedAt`은 지금) → 200, 열쇠가 `results`·`serverTime`뿐, 둘 다 `accepted`, `reported_by`가 새로 생긴 `users` 행의 id, 로그 한 줄에 `Emily`가 없다.
24. 겉모양 오류 `{}`, `{ items: [] }`, 101개, 모르는 키 `x: 1` → 400 `VALIDATION` · 토큰 없음 → 401 · 저장된 행 0.

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test` → 796 passed, `pnpm test:db` → 113 passed, `pnpm typecheck`·`pnpm lint` 오류 0, `pnpm build` 성공.

**범위 밖.** 요청 수 제한, 이름의 다른 정리, 감지 신호.

**커밋**

```bash
git add dashboard/server/handlers/inbound.ts dashboard/server/handlers/inbound.test.ts dashboard/app/api/inbound/batch/route.ts dashboard/app/api/inbound/batch/route.db.test.ts
git commit -m "Add POST /api/inbound/batch with a result per item" -- dashboard/server/handlers/inbound.ts dashboard/server/handlers/inbound.test.ts dashboard/app/api/inbound/batch/route.ts dashboard/app/api/inbound/batch/route.db.test.ts
```

### Task 6: 감지 시간과 `POST /api/inbound/heartbeat` (구조 문서 3.2)

**목표.** 5분마다 오는 감지 신호를 저장하고, 신호들에서 날짜별 감지 시간(분)을 계산하는 순수 함수를 만든다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 5-2의 heartbeat 줄과 6장의 `domain/detection.ts` 부분, 기획서의 감지 시간 규칙(§5의 "감지 신호").
- `dashboard/domain/kst.ts`, Task 5가 만든 `server/handlers/inbound.ts`와 `app/api/inbound/batch/route.ts`, Task 3의 `heartbeatSchema`.

**만들거나 고칠 파일** (`dashboard/` 아래)
- 만듦: `domain/detection.ts`, `domain/detection.test.ts`, `app/api/inbound/heartbeat/route.ts`, `app/api/inbound/heartbeat/route.db.test.ts` · 고침: `db/repos/inbound.ts`, `server/handlers/inbound.ts`(함수 하나씩 더한다)

**인터페이스**

```ts
// domain/detection.ts
export interface DateRange { from: string; to: string }               // 양 끝을 넣은 KST 날짜
export function beatWindow(range: DateRange, gapMin = 15): { from: Date; to: Date };
export function coveredMinutesByDay(beats: Date[], range: DateRange, gapMin = 15): Map<string, number>;
export function lowDetectionDays(minutesByDay: Map<string, number>, thresholdMin = 240): string[];
// db/repos/inbound.ts
export interface SaveBeatInput { assetId: string; receivedAt: Date; igOpen: boolean; waOpen: boolean; reportedBy: string }
export async function saveBeat(db: Db, input: SaveBeatInput): Promise<void>;
// server/handlers/inbound.ts
export async function heartbeatHandler(ctx: Ctx, input: Heartbeat): Promise<{ ok: true; serverTime: string }>;
// app/api/inbound/heartbeat/route.ts:  POST = route('counselor', heartbeatSchema, heartbeatHandler)
```

**지킬 것**
1. 이웃한 두 신호의 사이가 `gapMin`분 **이하**면 그 사이를 감지한 것으로 본다. 넘으면 0이다. 신호가 하나뿐이면 0분이다.
2. KST 자정을 걸친 구간은 나눠 두 날에 더한다. 날마다 밀리초로 더한 뒤 마지막에 분으로 내린다. `range`의 모든 날짜가 결과에 있고(0이어도) 이른 날짜부터다. 입력은 정렬돼 있지 않아도 되고 같은 시각이 있어도 된다. 입력을 바꾸지 않는다.
3. `beatWindow`는 읽을 신호의 범위다: 첫날 0시보다 `gapMin`분 앞부터 마지막 날의 다음 0시보다 `gapMin`분 뒤까지. 그만큼 넓지 않으면 자정을 걸친 구간을 놓친다.
4. 시각은 서버가 받은 시각(`ctx.now`)이다. 익스텐션의 시각은 받지 않는다. 계정·채널별로 나누지 않는다.
5. `igOpen = channelsOpen.includes('instagram_direct')`, `waOpen = channelsOpen.includes('wec')`. 멱등 열쇠가 없다(두 번 와도 감지 시간은 같다).

**먼저 쓸 시험**

`domain/detection.test.ts` (6건. `kst(s) = new Date(s + '+09:00')`, 범위는 따로 안 적으면 `2026-12-16` 하루, 결과는 `Object.fromEntries(Map)`으로 적는다)
1. 신호 없음 → `{ '2026-12-16': 0 }` · `10:00` 하나 → 0 · `10:00, 10:05, 10:10` → 10.
2. `10:00, 10:15` → 15 · `10:00:00.000, 10:15:00.001` → 0 · `10:00, 10:05, 10:21, 10:26` → 10.
3. 자정: `12-15 23:55, 12-16 00:05, 12-16 23:50, 12-17 00:00, 12-17 00:02`를 15일–17일로 → `{ '2026-12-15': 5, '2026-12-16': 15, '2026-12-17': 2 }` · 같은 신호를 16일만 → `{ '2026-12-16': 15 }`.
4. 순서 없이 `10:10, 10:00, 10:05, 10:05, 10:05:30` → 10 · 0시부터 5분마다 289개 → 1440 · `10:00:00, 10:01:59` → 1.
5. `beatWindow` 하루 → `{ from: 2026-12-15T14:45:00.000Z, to: 2026-12-16T15:15:00.000Z }` · `{ from: '2026-12-30', to: '2027-01-02' }, 0` → KST `2026-12-30 00:00`–`2027-01-03 00:00`.
6. `lowDetectionDays(Map(12-14 → 239, 12-15 → 240, 12-16 → 0))` → `['2026-12-14', '2026-12-16']` · 기준 1이면 `['2026-12-16']`.

`app/api/inbound/heartbeat/route.db.test.ts` (2건)
7. 핸들러: `{ assetId: '1', channelsOpen: ['wec'] }` → `{ ok: true, serverTime: '2026-12-16T05:00:00.000Z' }`, 이어서 `channelsOpen: []` → `detection_heartbeats`의 두 행이 `asset_id '1'`, `received_at TEST_NOW`, `(ig_open, wa_open)` = `(false, true)`, `(false, false)`, `reported_by`가 그 사람.
8. 경로: 두 채널 → 200, `{ ok: true, serverTime: ISO 글자 }` · `channelsOpen: ['all']`, `channelsOpen` 없음, `assetId: ''` → 400 · 토큰 없음 → 401 · 저장된 행은 첫 요청의 하나(`true, true`).

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test` → 802 passed, `pnpm test:db` → 115 passed, `pnpm typecheck`·`pnpm lint` 오류 0.

**범위 밖.** 감지 중단 경고 화면(7단계), 오래된 신호를 지우는 일.

**커밋**

```bash
git add dashboard/domain/detection.ts dashboard/domain/detection.test.ts dashboard/db/repos/inbound.ts dashboard/server/handlers/inbound.ts dashboard/app/api/inbound/heartbeat/route.ts dashboard/app/api/inbound/heartbeat/route.db.test.ts
git commit -m "Store detection heartbeats and compute covered minutes per day" -- dashboard/domain/detection.ts dashboard/domain/detection.test.ts dashboard/db/repos/inbound.ts dashboard/server/handlers/inbound.ts dashboard/app/api/inbound/heartbeat/route.ts dashboard/app/api/inbound/heartbeat/route.db.test.ts
```

### Task 7: `GET /api/analytics/inbound-daily` (구조 문서 3.2)

**목표.** 기간의 날짜마다 채널별 인입, 이름 미확인, 감지 시간을 준다. Task 16의 확인 화면과 7단계 분석이 함께 쓴다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 5-2 끝의 `inbound-daily` 줄, 3장 규칙의 "pg가 돌려주는 형", 6장의 `inboundDays`.
- `dashboard/server/http.ts`에서 GET의 쿼리가 스키마로 들어가는 부분, Task 3–6이 만든 `domain/inbound.ts`, `domain/detection.ts`, `db/repos/inbound.ts`, `test/ctx.ts`.

**만들거나 고칠 파일** (`dashboard/` 아래)
- 만듦: `domain/schemas/analytics.ts`, `server/handlers/analytics.ts`, `app/api/analytics/inbound-daily/route.ts`, `app/api/analytics/inbound-daily/route.db.test.ts` · 고침: `domain/inbound.ts`, `domain/inbound.test.ts`, `db/repos/inbound.ts`, `db/client.ts`(주석 한 줄)

**인터페이스**

```ts
// domain/inbound.ts 에 더한다
export interface InboundCell { date: string; hour: number; channel: Channel; count: number }
export interface UnnamedDay { date: string; channel: Channel; count: number }
export interface InboundDay { date: string; instagram: number; whatsapp: number; unnamedInstagram: number; unnamedWhatsapp: number; detectedMinutes: number }
export type ChannelFilter = 'all' | Channel;
export function inChannel<T extends { channel: Channel }>(rows: T[], filter: ChannelFilter): T[];
export function inboundDays(cells: InboundCell[], unnamed: UnnamedDay[], minutesByDay: Map<string, number>, range: DateRange): InboundDay[];
// db/repos/inbound.ts 에 더한다
export async function namedCells(db: Db, from: string, to: string): Promise<InboundCell[]>;     // 날짜·시·채널 순서
export async function unnamedDays(db: Db, from: string, to: string): Promise<UnnamedDay[]>;     // 날짜·채널 순서
export async function beats(db: Db, window: { from: Date; to: Date }): Promise<Date[]>;         // 양 끝 포함, 이른 것부터
// domain/schemas/analytics.ts
export const inboundDailyQuerySchema;  export type InboundDailyQuery = { from: string; to: string; channel: ChannelFilter };
// server/handlers/analytics.ts
export async function inboundDailyHandler(ctx: Ctx, query: InboundDailyQuery): Promise<{ days: InboundDay[] }>;
// route.ts:  GET = route('counselor', inboundDailyQuerySchema, inboundDailyHandler)
```

**지킬 것**
1. `inboundDays`: `range`의 날짜마다 한 줄, 이른 날짜부터, 없는 값은 0, 범위 밖의 행은 무시한다. 이름 미확인을 인입에 더하지 않는다. `detectedMinutes`는 채널을 골라도 그대로다.
2. 시(`hour`)는 `extract(hour from first_detected_at at time zone 'Asia/Seoul')::int`, 미확인 합은 `sum(count)::int`. `::int`가 없으면 글자로 온다. kysely의 타입 표시를 믿지 말고 `sql<number>`와 시험으로 확인한다.
3. 스키마: `strictObject`. 날짜 하나는 `z.iso.date({ error, abort: true }).refine(2000-01-01 이상 2100-01-01 미만, { error, abort: true })`, 글은 `날짜는 YYYY-MM-DD 로 적습니다.` · `channel`은 `'all' | 두 채널`이고 없으면 `'all'` · `from <= to`(아니면 `to`에 `끝 날짜가 시작 날짜보다 앞입니다.`) · `to < addDays(from, 366)`(아니면 `to`에 `기간은 366일까지 고를 수 있습니다.`). **`abort: true`가 없으면 틀린 날짜로도 뒤의 `refine`이 돌아 `addDays`가 던지고 500이 된다.**
4. 세 읽기는 `Promise.all`로 함께 한다. 신호의 범위는 `beatWindow(range)`다. 이때부터 한 요청이 접속을 셋까지 함께 쓰므로 `db/client.ts`의 주석 `한 요청은 접속을 한 번에 하나만 쓴다.`를 `저장은 접속을 한 번에 하나만, 분석 읽기는 셋까지 함께 쓴다.`로 바꾼다. 값은 그대로다.

**먼저 쓸 시험**

`domain/inbound.test.ts`에 1건
1. `cells = [12-31 1시 wec 2, 12-31 5시 wec 3, 2027-01-01 5시 instagram_direct 1, 2027-01-02 5시 wec 9]`, `unnamed = [12-31 instagram_direct 4]`, 분 `{ '2026-12-31': 241 }`, 범위 `2026-12-31`–`2027-01-01` → `[{ date: '2026-12-31', instagram: 0, whatsapp: 5, unnamedInstagram: 4, unnamedWhatsapp: 0, detectedMinutes: 241 }, { date: '2027-01-01', instagram: 1, whatsapp: 0, unnamedInstagram: 0, unnamedWhatsapp: 0, detectedMinutes: 0 }]` · `inChannel(cells, 'all')`은 그대로, `'instagram_direct'`는 셋째 하나.

`app/api/analytics/inbound-daily/route.db.test.ts` (3건). 넣는 것(KST, 계정 `'1'`): named `12-14 23:59 wec a`, `12-15 00:01 wec a`, `12-15 00:40 wec b`, `12-15 13:00 instagram_direct a`, `12-16 09:00 wec a` · unnamed `12-15 10:00 wec 3`, `12-15 11:00 wec 4`, `12-16 11:00 instagram_direct 2` · 신호 `12-14 23:50`, `12-15 00:02`, `12-15 00:10`, `12-16 12:00`.
2. 읽기: `namedCells('2026-12-15', '2026-12-16')` → `[{ date: '2026-12-15', hour: 0, channel: 'wec', count: 2 }, { '2026-12-15', 13, 'instagram_direct', 1 }, { '2026-12-16', 9, 'wec', 1 }]` · `unnamedDays(같음)` → `[{ '2026-12-15', 'wec', 7 }, { '2026-12-16', 'instagram_direct', 2 }]` · `beats(12-15 00:02–00:10)` → 두 시각(양 끝 포함) · 넣은 행 전체의 `hour` 집합이 `domain/kst.ts`의 `kstHourOf`로 계산한 집합과 같다 · `namedCells('2026-12-14', '2026-12-14')` → `[{ '2026-12-14', 23, 'wec', 1 }]`, `unnamedDays('2026-12-15', '2026-12-15')` → `[{ '2026-12-15', 'wec', 7 }]`(끝 날짜 뒤의 행을 넣지 않는다) · DB의 시간대와 상관없다(개발 PC의 Postgres는 `Asia/Seoul`이라 그냥은 잡지 못한다): `db.connection().execute(async (c) => { … })` 안에서 `set time zone 'UTC'` 뒤 `namedCells(c, '2026-12-15', '2026-12-16')`의 `hour`가 `[0, 13, 9]`(`finally`에서 `reset time zone`).
3. 핸들러(`12-14`–`12-17`, `all`): `12-14` whatsapp 1·감지 10 / `12-15` instagram 1·whatsapp 2·unnamedWhatsapp 7·감지 10 / `12-16` whatsapp 1·unnamedInstagram 2·감지 0 / `12-17` 모두 0(나머지 열은 0) · `12-15` 하루를 `instagram_direct`로 → `[{ instagram: 1, whatsapp: 0, unnamedInstagram: 0, unnamedWhatsapp: 0, detectedMinutes: 10 }]`(날짜 포함).
4. 경로: `?from=2026-12-15&to=2026-12-16` → 200, 두 줄 · `''`, `from=bad`, `from`이 `to`보다 뒤, `from=9999-06-01&to=9999-06-02`, `channel=messenger`, 모르는 키 `x=1` → 모두 400 · 토큰 없음 → 401.

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test` → 803 passed, `pnpm test:db` → 118 passed, `pnpm typecheck`·`pnpm lint` 오류 0, `pnpm build` 성공.

**범위 밖.** 요일·시간대 표(7단계가 `namedCells`를 쓴다), 주별 합계, 화면.

**커밋**

```bash
git add dashboard/domain/inbound.ts dashboard/domain/inbound.test.ts dashboard/domain/schemas/analytics.ts dashboard/db/repos/inbound.ts dashboard/db/client.ts dashboard/server/handlers/analytics.ts dashboard/app/api/analytics/inbound-daily/route.ts dashboard/app/api/analytics/inbound-daily/route.db.test.ts
git commit -m "Add GET /api/analytics/inbound-daily" -- dashboard/domain/inbound.ts dashboard/domain/inbound.test.ts dashboard/domain/schemas/analytics.ts dashboard/db/repos/inbound.ts dashboard/db/client.ts dashboard/server/handlers/analytics.ts dashboard/app/api/analytics/inbound-daily/route.ts dashboard/app/api/analytics/inbound-daily/route.db.test.ts
```

### Task 8: 인입 대기열 `lib/inboundq.js` (구조 문서 3.3)

**목표.** 인입을 넣고, 묶고, 서버의 답을 반영하고, 실패하면 다음 시도를 정하는 규칙을 순수 함수로 만든다. 배선은 Task 10·11이 한다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 7-3의 `inboundQueue`·`inboundState` 줄, 7-6의 "이름 있는 인입"과 "보내기", 5-2의 결과 표.
- `extension/lib/kst.js`의 `kstDateOf`(읽을 수 없는 시각이면 `''`), `extension/lib/authstate.js`(모듈 모양의 본보기).

**만들거나 고칠 파일**: 만듦 `extension/lib/inboundq.js`, `extension/test/inboundq.test.js`. 아직 아무도 읽지 않는다(`background.js`는 Task 10).

**인터페이스** (`root.inboundq`에 모두 넣는다. `MBX` 바로 아래에 두지 않는 까닭: `enqueue` 같은 흔한 이름이다. node에서는 `require('../lib/kst.js')`, service worker에서는 `root`에서 `kstDateOf`를 얻는다)

```js
INBOUND_TTL_MS = 259200000      INBOUND_QUEUE_MAX = 2000      INBOUND_BATCH_MAX = 100
INBOUND_RETRY_DELAYS_MS = [30000, 120000, 600000, 1800000, 3600000]

// box = { queue, state } = 저장소의 { inboundQueue, inboundState }. 모든 함수는 입력을 바꾸지 않고, 바뀐 것이 없으면 받은 box 를 그대로 돌려준다
readInbound(st) → box                               // 없거나 모양이 다르면 queue [], state {}
seenToday(state, item, now) → boolean
enqueue(box, item, now, newId) → box                // item = { kind: 'named', assetId, channel, name, detectedAt } | { kind: 'unnamed', …, count, detectedAt }  시각은 ms
dropExpired(box, now) → box
pickBatch(queue) → 서버의 요청 항목[]               // { id, kind, assetId, channel, detectedAt(ISO 글자), name | count }
applyFailure(box, { code, retryAfterSec? }, now) → box
applyResults(box, batch, results, now) → box        // batch = 보낸 pickBatch 의 결과
```

**지킬 것**
1. `enqueue`: 대기열 항목은 `{ id: newId(), …item, createdAt: now }`. `kstDateOf(detectedAt)`이 `''`면 `detectedAt`을 `now`로 바꾼다(빈 날짜가 중복 열쇠가 되면 모든 날의 그 이름이 한 건이 된다).
2. 이름의 열쇠는 `[kstDate, assetId, channel, name].join('|')`. `state.seen = { date, keys }`는 **오늘**(`kstDateOf(now)`) 것만 담는다. named가 오늘 감지한 것이고 `seen.date`가 오늘이며 열쇠가 있으면 넣지 않고 받은 `box`를 돌려준다. 오늘 감지한 것을 넣으면 열쇠를 적는다(날짜가 바뀌었으면 비우고 시작). 다만 PC 시계가 서버보다 빠르면(`state.clockSkewMs < 0`) `kstDateOf(detectedAt + clockSkewMs)`도 오늘일 때만 적는다. 서버는 그 시각을 자기 시각으로 당겨 전날로 넣으므로, 적으면 다음 날 그 이름이 하루 종일 막힌다. 적지 않으면 같은 이름이 여러 번 나가지만 서버가 합친다. 어제 감지한 것이 늦게 오면 견주지도 적지도 않고 넣는다(서버가 합친다). unnamed는 견주지 않는다.
3. 2000건을 넘으면 앞에서부터 버리고 그 수만큼 `state.dropped`를 올린다.
4. `dropExpired`: `now − createdAt > INBOUND_TTL_MS`인 항목을 버리고 `dropped`를 올린다(정확히 72시간은 남긴다). `seen.date`가 오늘이 아니고 `keys`가 있으면 `seen`을 `{ date: '', keys: [] }`로 비운다(로그아웃한 브라우저에 어제의 이름이 남지 않게). 둘 다 없으면 받은 `box`.
5. `applyResults`: `results[i]`는 `batch[i]`의 것이다. `accepted`·`duplicate`·`rejected`면 **id로 찾아** 지운다(보내는 사이 새 항목이 들어온다). 그 밖의 값(`retry`, 모르는 값, 없음)은 남긴다. `sentNamed`·`sentUnnamed`는 `accepted`만 세고 항목 수로 센다(`count`가 아니다). `rejected`를 올린다. `sentDate`가 오늘이 아니면 두 `sent…`를 0부터 세고 `sentDate`를 오늘로.
6. `applyResults`에서 모두 처리됐으면 `attempts = 0`, `nextTryAt = 0`, `lastOkAt = now`(`lastFailAt`·`lastFailCode`는 그대로). 하나라도 남으면 `applyFailure(…, { code: 'ITEM_RETRY' }, now)`.
7. `applyFailure`: 대기열은 그대로. `attempts += 1`, `nextTryAt = now + max(간격, retryAfterSec × 1000)`, `lastFailAt = now`, `lastFailCode = code`. 간격은 `INBOUND_RETRY_DELAYS_MS[attempts − 1]`, 다섯 번을 넘으면 1시간을 되풀이한다.
8. 저장된 수가 없거나 수가 아니면 0으로 본다.

**먼저 쓸 시험** (`test/inboundq.test.js`, 12건. `node:assert/strict`를 써도 된다. `NOW = Date.parse('2026-12-16T05:00:00.000Z')`(KST 14:00), `newId`는 `id-1, id-2, …`, 빈 box는 `{ queue: [], state: { seen: { date: '', keys: [] } } }`, `named`의 기본값 `A1·wec·'Emily Carter'·NOW`, `unnamed`는 `A1·wec·count 2·NOW`)
1. 둘을 넣으면 `queue`가 `[{ id: 'id-1', kind: 'named', assetId: 'A1', channel: 'wec', name: 'Emily Carter', detectedAt: NOW, createdAt: NOW }, { id: 'id-2', kind: 'unnamed', …, count: 2, … }]`, `seen`이 `{ date: '2026-12-16', keys: ['2026-12-16|A1|wec|Emily Carter'] }`. 깊이 얼린(`Object.freeze`) 입력으로도 던지지 않는다.
2. 오늘 본 이름: 1초 뒤 같은 이름 → **같은 객체**를 돌려준다 · 채널·계정·이름이 다르면 각각 들어간다(셋 더 → 4건) · unnamed 둘은 둘 다 들어간다 · 대기열이 비어도 `seen`이 남아 있으면 넣지 않는다.
3. 날짜 경계: `14:59Z`(KST 23:59)와 `15:01Z`(KST 다음 날 00:01)의 같은 이름 → 2건, `seen`이 `{ date: '2026-12-17', keys: ['2026-12-17|A1|wec|Emily Carter'] }` · 그 뒤 `14:59Z`에 감지한 것이 또 오면 3건이고 `seen`은 그대로 · PC가 10분 빠름(빈 `seen`, `clockSkewMs: -600000`): `15:05Z`에 감지한 것 → 1건이고 `seen`은 빈 그대로, `15:15Z`의 같은 이름 → 2건이고 `seen`이 `{ date: '2026-12-17', keys: ['2026-12-17|A1|wec|Emily Carter'] }`, `16:00Z`에 또 → 같은 객체 · PC가 느리면(`600000`) `14:55Z`에 감지한 것을 그대로 적는다(`seen.date`가 `'2026-12-16'`).
4. 읽을 수 없는 시각 `NaN`, `1e300`, `undefined`, `'x'` → `detectedAt === NOW`, 열쇠는 `'2026-12-16|…'`.
5. 2000건이 찬 대기열(`q0`–`q1999`, `dropped: 1`)에 하나 → 2000건, 첫째 `q1`, 마지막 `id-1`, `dropped: 2`.
6. `dropExpired`: `createdAt`이 72시간 1ms 전, 72시간 전, 지금인 `a, b, c`(`dropped: 4`) → `b, c`, `dropped: 5`. 한 번 더 부르면 같은 객체 · 빈 대기열에 `seen`이 `{ date: '2026-12-15', keys: ['2026-12-15|A1|wec|Emily Carter'] }` → `seen`이 `{ date: '', keys: [] }`이고 `dropped`는 생기지 않는다, 한 번 더 부르면 같은 객체 · `seen`이 오늘 것이면 같은 객체.
7. `pickBatch`: 1번의 대기열 → `[{ id: 'id-1', kind: 'named', assetId: 'A1', channel: 'wec', detectedAt: '2026-12-16T05:00:00.000Z', name: 'Emily Carter' }, { id: 'id-2', …, count: 2 }]`(`createdAt`도 `undefined` 열쇠도 없다) · 101건 → 앞의 100건(`q0`–`q99`) · `[]` → `[]`.
8. 모두 처리: named 둘·unnamed 둘을 보내는 사이 `count: 9` 하나가 들어왔다. `accepted, duplicate, accepted, rejected`, 시작 상태 `attempts 3, nextTryAt NOW+5, lastFailAt NOW−1, lastFailCode 'SERVER_DOWN', sentDate '2026-12-16', sentNamed 10, sentUnnamed 5, rejected 1` → 남은 것은 `count 9`뿐, `attempts 0, nextTryAt 0, lastOkAt NOW+100, lastFailAt NOW−1, sentNamed 11, sentUnnamed 6, rejected 2`.
9. `accepted, retry, 'weird'` → `id-2, id-3`이 남고 `sentNamed 1, attempts 1, nextTryAt NOW+30000, lastFailCode 'ITEM_RETRY', lastFailAt NOW`, `lastOkAt`은 없다.
10. `applyFailure(…, { code: 'LOGIN_REQUIRED' })` 일곱 번의 `nextTryAt − NOW` → `[30000, 120000, 600000, 1800000, 3600000, 3600000, 3600000]`, `attempts 7`, 대기열 그대로 · `retryAfterSec 90` → `NOW+90000`, `5` → `NOW+30000`.
11. 새 날: `sentDate '2026-12-15', sentNamed 4, sentUnnamed 2, rejected 3`에서 하나 `accepted` → `'2026-12-16', 1, 0, 3`.
12. `readInbound`: `{}`, `undefined`, `{ inboundQueue: 'x', inboundState: null }` → `{ queue: [], state: {} }` · `{ inboundQueue: [1], inboundState: { attempts: 2 } }`는 그대로.

**돌릴 명령과 기대 결과**: `node --test extension/test/inboundq.test.js` → 12 pass. `node --test extension/test/*.test.js` → 475 pass, 0 fail(Task 9가 먼저 끝났으면 482).

**범위 밖.** 저장소, `fetch`, 로그인 판단, 이름 미확인 계산.

**커밋**

```bash
git add extension/lib/inboundq.js extension/test/inboundq.test.js
git commit -m "Add the inbound queue rules" -- extension/lib/inboundq.js extension/test/inboundq.test.js
```

### Task 9: 이름 미확인 기록 `lib/unnamed.js` (구조 문서 3.4)

**목표.** 배지 이벤트(건수)와 이름 후보를 짝지어 "이름을 보지 못한 문의가 몇 건인가"를 계산하는 순수 함수를 만든다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 7-6의 "이름 미확인 기록", 기획서 §5-2의 네 예.
- `extension/lib/constants.js`의 `HOLD_MS`(5000)·`SUPPLEMENT_WINDOW_MS`(120000), `extension/lib/badge.js`의 `handleBadgeState` 끝(이벤트의 모양과 `kind: 'away' | 'new'`).

**만들거나 고칠 파일**: 만듦 `extension/lib/unnamed.js`, `extension/test/unnamed.test.js`.

**인터페이스** (`root.unnamed`에 넷. 상수는 node에서 `require('./constants.js')`, service worker에서 `root`)

```js
// ledger = { entries: [{ id, assetId, channel, count, names: [], at, closeAt }], pending: [{ assetId, channel, name, at }] }   입력을 바꾸지 않는다
readLedger(v) → ledger                                        // 없거나 모양이 다르면 빈 목록
onBadge(ledger, { assetId, channel, count, kind }, now, newId) → ledger
onCandidate(ledger, { assetId, channel, name }, now) → ledger   // name 은 trim 한 것
closeDue(ledger, now) → { ledger, items }                     // items = [{ kind: 'unnamed', assetId, channel, count, detectedAt: at }]
```

**지킬 것**
1. `onBadge`, `kind !== 'away'`: `{ id, …, count, names: [], at: now, closeAt: now + HOLD_MS + SUPPLEMENT_WINDOW_MS }`를 끝에 더한다. 같은 계정·채널의 `pending` 가운데 `HOLD_MS` 안의 것을 오래된 것부터 **`count`까지** 빼고, 그 `name`들로 `names`를 시작한다(뒤에 오는 이름과 같은 규칙이다).
2. `kind === 'away'`: `closeAt: now`, `names: []`. `pending`을 가져가지 않는다.
3. `onCandidate`: 같은 계정·채널이고 `closeAt > now`이고 `names.length < count`이고 **`names`에 그 이름이 없는** 기록 가운데 가장 앞의 것에 이름을 더한다. 없으면 `pending`에 넣는다(같은 계정·채널·이름이 이미 있으면 그것을 지우고 새것을 끝에 넣는다). 세는 것은 후보 메시지가 아니라 이름이다: 미리보기가 바뀔 때마다, 같은 목록이 보이는 탭마다 같은 고객의 후보가 또 온다. 배지는 읽지 않은 대화 수라 한 고객이 여러 번 써도 1만 오른다.
4. `pending`은 부를 때마다 `now − at > HOLD_MS`인 것을 버린다.
5. `closeDue`: `closeAt <= now`인 기록을 지우고 `count − names.length`가 1 이상이면 항목으로 낸다. 500이 넘으면 500 이하의 항목 여럿으로 나눈다(서버의 한도. 자르면 나머지를 잃는다). 바뀐 것이 없으면 `ledger`는 받은 객체 그대로다(저장소에 쓸지를 이것으로 정한다).

**먼저 쓸 시험** (`test/unnamed.test.js`, 7건. `T = Date.parse('2026-12-16T05:00:00.000Z')`, 기본은 계정 `A1`·채널 `wec`·`kind 'new'`, 초는 `T+1초`처럼 적는다. 이름을 적지 않은 후보는 부를 때마다 다른 이름이다: `N1, N2, …`. 아래의 "이름 n개"는 `names.length`다)
1. 배지 +3 → `entries`가 `[{ id: 'e1', assetId: 'A1', channel: 'wec', count: 3, names: [], at: T, closeAt: T + 125000 }]`, `pending []` · `closeDue(T+124999)` → 받은 ledger, `items []` · `closeDue(T+125000)` → 빈 ledger, `[{ kind: 'unnamed', assetId: 'A1', channel: 'wec', count: 3, detectedAt: T }]`.
2. 기획서의 네 예: +3 뒤 60초에 이름 → 2 · 이름이 오고 2초 뒤 +3 → `pending`이 비고 2 · `away` 4 → `closeDue(T)`에서 4 · 이름만 → 300초 뒤 `{ ledger: 빈 것, items: [] }`.
3. +1 뒤 이름 하나 → `closeDue(T+125초)`의 `items []`, 기록은 지워진다.
4. +1(T), +2(T+10초) 뒤 다른 이름 넷(20·21·22·23초) → 두 번 뒤 기록의 이름이 `[1, 1]`개, 네 번 뒤 `[1, 2]`개이고 `pending` 1개 · 같은 이름은 한 번: +3(T) 뒤 `'Emily'` 세 번(1·2·3초) → `names`가 `['Emily']`, `pending`이 `[{ assetId: 'A1', channel: 'wec', name: 'Emily', at: T + 3초 }]` 하나, `closeDue(T+125초)`는 2 · 이어서 +2(T+4초) → 새 기록의 `names`도 `['Emily']`(그 고객이 또 써서 배지가 다시 오른 경우다).
5. 이름을 받지 않는 것: 닫힌 기록(`T+125초`), 다른 채널, 다른 계정 `A2`, `away` 기록 → 이름 0개 그대로.
6. `pending`: 이름 하나 → `[{ assetId: 'A1', channel: 'wec', name: 'N1', at: T }]` · 5초 뒤 +1 → 이름 1개, 5초 1ms 뒤 → 0개 · 다른 채널·다른 계정의 +1 → 0개 · `away` → 0개이고 `pending`이 남는다 · 다른 이름 둘(T, T+1초) 뒤 +3(T+2초) → 2개, `pending []` · 그 둘 뒤 +1이면 → 1개, 오래된 것이 빠져 `pending`이 `[{ assetId: 'A1', channel: 'wec', name: 'N2', at: T + 1초 }]`.
7. `away` 900 → 항목 둘, `count`가 `500, 400` · `readLedger(undefined)`와 `{ entries: 'x' }` → 빈 것, `{ entries: [1], pending: [2] }`는 그대로.

**돌릴 명령과 기대 결과**: `node --test extension/test/unnamed.test.js` → 7 pass. `node --test extension/test/*.test.js` → 482 pass, 0 fail(Task 8보다 먼저면 470).

**범위 밖.** Slack의 합치기(`lib/combine.js`)를 고치거나 부르는 것, 저장소.

**커밋**

```bash
git add extension/lib/unnamed.js extension/test/unnamed.test.js
git commit -m "Add the unnamed inbound ledger" -- extension/lib/unnamed.js extension/test/unnamed.test.js
```

### Task 10: 인입 모으기 (구조 문서 3.5의 앞쪽)

**목표.** service worker가 이름 후보와 배지 이벤트를 받아 대기열과 이름 미확인 기록에 쌓는다. 아직 보내지 않는다(Task 11). 이 코드가 던지거나 파일이 없어도 Slack 알림은 그대로 간다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절(특히 1·7·8번). 구조 문서 7-5의 표에서 `background.js` 줄(③ ④)과 "직렬 큐 규칙", 7-6의 앞의 셋(이름 있는 인입, 알림 담당, 이름 미확인 기록).
- `extension/background.js`의 `handlers.LIST_CANDIDATE`, `compareBadges`, `targetOf`, `slackReady`, 끝의 `MBX.sw`와 `SW_EXTRA_FILES`(이름으로 찾는다).
- Task 8·9가 만든 `lib/inboundq.js`, `lib/unnamed.js`. `extension/test/swenv.js`가 내보내는 것(파일 끝).

**만들거나 고칠 파일** (`extension/` 아래)
- 만듦: `sw/inbound.js`, `test/sw-inbound.test.js`
- 고침: `background.js`, `lib/serverconfig.js`, `test/serverconfig.test.js`, `test/manifest.test.js`, `test/sw-refresh.test.js`(한 줄)

**인터페이스**

```js
// sw/inbound.js   머리: const sw = root.sw; if (!sw) return; const Q = root.inboundq; const U = root.unnamed;
sw.inbound = {
  onCandidate({ assetId, channel, sender, at }): Promise<void>,     // 직렬 큐 안에서만 부른다
  onBadge(ev, assetId): Promise<void>                                // 직렬 큐 안에서만 부른다. ev = { channel, count, kind, … }
}
// lib/serverconfig.js 의 SERVER_PATHS 에 더한다
inboundBatch: '/api/inbound/batch',  inboundHeartbeat: '/api/inbound/heartbeat'
// background.js
SW_EXTRA_FILES = [지금의 여섯, 'lib/inboundq.js', 'lib/unnamed.js', 'sw/inbound.js']
```

저장소를 만지는 일은 안쪽 함수 하나로 모은다. 직렬 큐 안에서만 부른다.

```js
// fn 은 ({ queue, state, ledger }, auth) 를 받아 같은 모양을 돌려준다. auth 는 'out' | 'in' | 'expired'
async function update(fn) {
  const st = await sw.loadState(['auth', 'inboundQueue', 'inboundState', 'inboundLedger']);
  const cur = Object.assign(Q.readInbound(st), { ledger: U.readLedger(st.inboundLedger) });
  const next = fn(cur, root.authStatus(st.auth, Date.now()));
  const patch = {};
  if (next.queue !== cur.queue) patch.inboundQueue = next.queue;
  if (next.state !== cur.state) patch.inboundState = next.state;
  if (next.ledger !== cur.ledger) patch.inboundLedger = next.ledger;
  if (Object.keys(patch).length) await sw.saveState(patch);         // 바뀐 것이 없으면 쓰지 않는다
}
```

**지킬 것**
1. `onCandidate`: `auth`가 `'out'`이면 아무것도 하지 않는다. 아니면 **Slack 설정과 상관없이** `Q.enqueue(cur, { kind: 'named', assetId, channel, name: sender.trim(), detectedAt: at }, now, newId)`. `sw.slackReady()`가 참이면 같은 저장에서 `U.onCandidate(cur.ledger, { assetId, channel, name: sender.trim() }, now)`도 한다. 오늘 이미 본 이름이라 대기열에 넣지 않아도 이 계산은 한다. 미리보기는 받지 않는다(부르는 쪽이 넘기지 않는다).
2. `onBadge`: `slackReady()`가 거짓이거나 `auth`가 `'out'`이면 아무것도 하지 않는다. 아니면 `U.onBadge`.
3. `newId`는 `crypto.randomUUID()`를 그대로 쓴다(서버는 uuid만 받는다. `background.js`의 `newItemId`는 uuid가 아닌 값을 줄 수 있다).
4. 마감: 큐 안의 `closeEntries`가 `U.closeDue`의 `items`를 모두 `Q.enqueue`하고 기록을 지운다(한 번의 저장). 큐 밖의 `closeSafely() = sw.runSerial(closeEntries).catch(…)`를 `sw.onHandled`, `sw.onTick`에 걸고, 파일이 읽힐 때 한 번 부른다. 타이머를 쓰지 않는다.
5. `background.js` ③: `handlers.LIST_CANDIDATE`의 검증과 `at` 계산 뒤, `onListCandidate` **앞에** 한 번. ④: `compareBadges`의 `for (const ev of r.events)` 안에서 `onBadgeEvent(ev)` **앞에** 한 번. 둘 다 계정은 `targetOf(full)`이고 모양은 아래와 같다. 이 두 곳과 `SW_EXTRA_FILES` 말고는 `background.js`를 고치지 않는다.

   ```js
   // 인입 기록이 실패해도 Slack 알림은 그대로 간다.
   try { if (MBX.sw && MBX.sw.inbound) await MBX.sw.inbound.onCandidate(seen); } catch (e) { console.debug('inbound candidate failed'); }
   ```
6. `SW_EXTRA_FILES`는 지금처럼 `const SW_EXTRA_FILES = [ … ];` 하나다(시험이 정규식으로 꺼낸다. 안에 주석이나 `]`를 넣지 않는다).

**고칠 기존 시험**
- `test/serverconfig.test.js`의 `timeouts, the redirect path and the server paths`: `SERVER_PATHS` 기대값에 두 줄을 더한다(`health`는 2단계가 이미 넣어 지금 다섯 줄이다).
- `test/manifest.test.js`의 `no key, oauth2 or extra permission; …`: `SW_EXTRA_FILES` 기대값 끝에 `'lib/inboundq.js', 'lib/unnamed.js', 'sw/inbound.js'`를 더한다.
- `test/sw-refresh.test.js`의 `the one-minute alarm refreshes only a login that is about to expire`: `assert.equal(noAuthState.sw.onTick.length, 1);`을 `assert.equal(typeof noAuthState.sw.onTick[0], 'function');`로 바꾼다(거는 함수가 늘었다. 그 시험은 첫 함수만 본다).

**먼저 쓸 시험** (`test/sw-inbound.test.js`, 9건. `node:assert`. 기본 저장소 `{ settings: baseSettings(), auth: IN }`(`IN`은 `state: 'in'`, `idToken: fakeJwt({ sub: 'u1' })`, 1시간 뒤 만료). 후보는 `{ type: 'LIST_CANDIDATE', asset_id: 'A1', channel: 'wec', sender: 'Emily Carter', preview: 'secret preview', time: '1:59 PM', at: Date.now() }`를 `tabSender(1)`로, 배지는 `becomeOwner(env, 5)`와 `badgeReport('A1', 0, true)`로 기준을 둔 뒤 `badgeReport('A1', n)`을 `tabSender(5)`로)
1. Slack을 끈 브라우저(`slackEnabled: false`)도 이름 있는 인입을 모은다: `sender: '  Emily Carter '`, `at` 5초 전 → 응답 `{ ok: true }`, 대기열이 `[{ kind: 'named', assetId: 'A1', channel: 'wec', name: 'Emily Carter', detectedAt: 그 at }]`(`id`·`createdAt`은 있기만), 저장소 전체를 글자로 바꿔도 `secret preview`가 없다, `inboundLedger`는 빈 것.
2. `auth`가 `expired`면 들어간다. `out`이면 후보와 배지 +2를 보내도 `inboundQueue`·`inboundState`·`inboundLedger`에 한 번도 쓰지 않고(`env.writes`), Slack 요청은 1건 나가고(`env.fetches.length`), `env.calls.length === 0`.
3. 같은 이름 두 번과 다른 채널의 같은 이름 → 대기열의 채널이 `['wec', 'instagram_direct']`.
4. `asset_id: 'A2'`, `sender: ' '`, `channel: 'messenger'` → 응답 `REJECTED`, 대기열 0건.
5. 배지 +3 → 기록 하나 `{ assetId: 'A1', channel: 'wec', count: 3, names: [] }`, `closeAt − at === 125000` · 후보 하나 → 기록의 이름 1개 · `closeAt`을 지금으로 바꾸고 아무 메시지(`GET_QUICK_REPLIES`)나 보내면 대기열에 `unnamed 2`가 더해지고 기록이 빈다 · 배지가 생존 신호로 와도 같다: 새 환경에서 기준을 둔 뒤 `heartbeat({ ok: true, badges: { instagram_direct: 0, wec: 2 } })`를 `tabSender(5)`로 → 기록 하나 `{ assetId: 'A1', count: 2 }`(이 길의 배지에는 계정이 없어 `targetOf(full)`이 아니면 실패한다. `heartbeat`는 `swenv.js`가 내보낸다).
6. 이미 본 이름: 후보를 한 번 보내고 `inboundLedger`를 비운 뒤 +1과 같은 이름 → 대기열은 그대로 1건, 기록의 이름은 1개.
7. 마감하는 때: `badgeReport('A1', 4, true)`(자리 비운 사이)는 그 메시지 안에서 `unnamed 4` · +1 뒤 `closeAt`을 지금으로 바꾸고 `fireAlarm()` → `unnamed 1` 추가 · 마감이 지난 기록(`at` 200초 전, `count 2`, `names []`)이 든 저장소로 새로 뜨면 곧바로 `unnamed 2`이고 `detectedAt`은 그 `at`.
8. 알림 담당이 아닌 브라우저(`slackEnabled: false` / `slackWebhookUrl: ''`)는 +2와 후보가 와도 `inboundLedger`가 빈 것, 대기열은 named 1건.
9. 인입이 망가져도 Slack은 간다: `overrideFiles`로 `lib/inboundq.js`, `lib/unnamed.js`, `sw/inbound.js`를 하나씩 `null`로, 그리고 `sw/inbound.js`를 두 함수가 던지는 글자로 바꾼 네 경우 → +2 뒤 `slackQueue` 1건(`count 2`), 후보의 응답 `{ ok: true }`, Slack 요청 1건이고 그 본문에 `Emily Carter`.

**돌릴 명령과 기대 결과**: `node --test --test-timeout=60000 extension/test/sw-inbound.test.js` → 9 pass. `node --test extension/test/*.test.js` → 491 pass, 0 fail.

**범위 밖.** 서버로 보내는 것, 72시간, 감지 신호, 설정 화면. `lib/combine.js`·`lib/badge.js`·`lib/slack.js`.

**커밋**

```bash
git add extension/sw/inbound.js extension/background.js extension/lib/serverconfig.js extension/test/sw-inbound.test.js extension/test/serverconfig.test.js extension/test/manifest.test.js extension/test/sw-refresh.test.js
git commit -m "Collect named and unnamed inbound into the queue" -- extension/sw/inbound.js extension/background.js extension/lib/serverconfig.js extension/test/sw-inbound.test.js extension/test/serverconfig.test.js extension/test/manifest.test.js extension/test/sw-refresh.test.js
```

### Task 11: 인입 보내기와 감지 신호 (구조 문서 3.5의 뒤쪽)

**목표.** 대기열을 서버로 보내고, 실패하면 늘어나는 간격으로 다시 보내고, 로그인이나 서버가 돌아오면 그 간격을 기다리지 않는다. 알림 담당 브라우저가 5분마다 감지 신호를 보낸다. 서버가 죽어도 대기열은 그대로이고 Slack은 밀리지 않는다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절(특히 1·7·8번). 구조 문서 7-6의 "보내기"(받은 것 → 대기열·상태 표)와 "감지 신호", 7-2의 "서버 호출".
- Task 10이 만든 `extension/sw/inbound.js` 전체와 `test/sw-inbound.test.js`의 머리. Task 8의 `lib/inboundq.js`.
- `extension/background.js`의 `liveInboxPaths`·`slackReady`·`runHooks`와 메시지 처리 사슬(`runHooks('onHandled', type)`. `AUTH_LOGIN`도 여기를 지난다), `lib/constants.js`의 `OWNER_TIMEOUT_MS`(90000).

**만들거나 고칠 파일** (`extension/` 아래): 고침 `sw/inbound.js`, `test/sw-auth.test.js`(한 줄), `test/sw-inbound.test.js`(한 줄) · 만듦 `test/sw-inbound-send.test.js`

**인터페이스**

```js
sw.inbound = { onCandidate, onBadge, flushInbound(): Promise<void>, channelsOpen(now): Promise<Channel[]> }
// flushInbound  큐 밖에서만 부른다. reject 하지 않는다. 진행 중이면 같은 Promise 를 돌려준다
// channelsOpen  저장소만 읽는다(큐 안에서 불러도 된다). 순서는 늘 ['instagram_direct', 'wec']
서버로:  { method: 'POST', path: SERVER_PATHS.inboundBatch, body: { items } }
         { method: 'POST', path: SERVER_PATHS.inboundHeartbeat, body: { assetId, channelsOpen } }
```

**지킬 것**
1. 보내기 한 바퀴는 셋이다: ① `runSerial` 안에서 보낼 묶음을 고른다 ② **큐 밖에서** `sw.server.request(…)`를 기다린다 ③ `runSerial` 안에서 저장소를 **다시 읽어** 답을 반영한다. 성공이면 ①로 돌아가고, 묶음이 비었거나 실패면 끝난다.
2. ①: `Q.dropExpired`를 **로그인과 상관없이** 먼저 한다(로그아웃한 채 대기열의 이름이 72시간을, `seen`의 이름이 그날을 넘겨 남지 않게). 그다음 `auth`가 `'in'`이고 기다리는 중이 아닐 때만 `Q.pickBatch`. 기다리는 중 = `now < nextTryAt && now >= lastFailAt`(뒤의 조건은 PC 시계가 뒤로 간 경우다). 보낼 때가 아닌 것은 실패로 세지 않는다.
3. ③: `r.ok`이고 `r.json.results`가 배열이고 길이가 묶음과 같으면 `Q.applyResults`, 그 밖에는 모두 `Q.applyFailure(…, { code: r.ok ? 'SERVER_DOWN' : r.code, retryAfterSec: r.retryAfterSec })`. 성공은 `attempts === 0`으로 본다.
4. 답에 `serverTime`이 있으면 `clockSkewMs = Date.parse(serverTime) − 지금`(읽을 수 없으면 그대로). 인입과 감지 신호가 함께 쓴다. 설정 화면과 Task 8의 `seen` 규칙이 이 값을 본다.
5. `onHandled(type)`에는 마감 → `flushInbound`. `type`이 `'AUTH_LOGIN'`이면 그 앞에 직렬 큐 안에서, `auth`가 `'in'`일 때만 `attempts = 0`, `nextTryAt = 0`으로 되돌린다(로그인하지 못했으면 그대로다). `onTick`에는 마감 → `flushInbound`와, 따로 감지 신호 확인을 건다(`onTick(now)`의 함수 하나 안에서 둘을 함께 시작하고 각자의 실패를 삼킨다).
6. 감지 신호를 보내는 조건(모두): `auth`가 `'in'` · `now − watcherState.lastHeartbeat <= OWNER_TIMEOUT_MS` · 마지막 시도(`lastBeatAt`)에서 5분 이상 지남(또는 시계가 뒤로 감) · `sw.slackReady()` · 알림 대상 계정이 있음. 보내기 **전에** 큐 안에서 `lastBeatAt = now`를 적는다(서버가 죽어도 5분에 한 번만 시도한다).
7. `channelsOpen`: `sw.liveInboxPaths(now)`의 `/latest/inbox/` 뒤 낱말 하나로 정한다. `instagram_direct` → 그것, `wec` → 그것, `all` → 둘 다, 그 밖은 없음. 낱말이 객체의 물려받은 이름(`constructor`)이어도 없음이다(`Object.hasOwn`).
8. 감지 신호의 답. 어느 쪽도 `attempts`·`lastOkAt`을 건드리지 않고, 신호를 보관하지 않는다.
   - 성공: `lastBeatOkAt = 지금`. `lastFailCode`가 `'SERVER_DOWN'`·`'PERMISSION_OFF'`였으면(닿지 못하던 서버에 다시 닿았다. `PERMISSION_OFF`는 마지막 묶음에서 더한다) `lastFailCode = null`, `nextTryAt = 0`으로 하고, 큐를 나온 뒤 곧바로 `flushInbound`를 부른다. `attempts`를 남기는 까닭: 신호는 받는데 묶음만 계속 실패하는 서버라면 5분에 한 번만 다시 시도하게 된다. 다른 code면 `lastFailCode`도 `nextTryAt`도 그대로다(저장을 못 한 사실을 지우지 않는다).
   - 실패 code가 `'SERVER_DOWN'`: `lastFailAt`·`lastFailCode`만 적는다. 그 밖의 실패는 아무것도 적지 않는다.

**고칠 기존 시험**: `test/sw-auth.test.js`의 `a logout forgets the login and the prices, and keeps the waiting reports`에서 `inboundQueue = [{ id: 'q1', createdAt: 7 }]`의 `7`을 `Date.now()`로(1970년에 넣은 항목은 이제 72시간 규칙으로 버려진다). `test/sw-inbound.test.js`의 5번에서 `start({})`를 `start({ inboundState: { nextTryAt: Date.now() + 3600000 } })`로(쌓은 직후 보내기가 실패해 저장을 한 번 더 한다. 그 시험은 모으기의 저장만 본다).

**먼저 쓸 시험** (`test/sw-inbound-send.test.js`, 12건. 기본은 Slack 끔, 로그인, 경로는 `routes`로 준다. 항목 `item(id, o)`는 `named·A1·wec·'Kim ' + id`, 1분 전에 감지·넣음. `answer(status)`는 받은 항목 수만큼 그 status를 `serverTime: 지금`과 함께 준다. "가깝다"는 5초 안)
1. 성공: named와 unnamed(count 2) 두 건, 알람 → 요청 1번 `POST`, `Authorization: 'Bearer ' + 토큰`, 항목의 열쇠가 각각 `assetId,channel,detectedAt,id,kind,name`과 `assetId,channel,count,detectedAt,id,kind`, 대기열 0, `sentNamed 1, sentUnnamed 1, attempts 0, nextTryAt 0`, `lastOkAt`이 지금과 가깝다.
2. 150건, 아무 메시지 하나 → 요청의 항목 수가 `[100, 50]`, 대기열 0(알람을 기다리지 않는다).
3. 어떤 실패에도 지우지 않는다. 경우마다 알람 한 번 뒤 대기열 `['a']`, `attempts 1`, `nextTryAt`이 30초 뒤와, `lastFailAt`이 지금과 가깝다. 한 번 더 알람 → 요청 수는 1 그대로. 경우와 `lastFailCode`: 경로 없음(네트워크 오류) `SERVER_DOWN` / 500 `INTERNAL` → `INTERNAL` / 본문에 code 없는 503 → `SERVER_DOWN` / 403 → `FORBIDDEN` / 400 → `VALIDATION` / `results` 없음 → `SERVER_DOWN` / `results: []` → `SERVER_DOWN` / 항목이 `retry` → `ITEM_RETRY`.
4. 401이 이어져도 간격이 는다: batch는 늘 401, 갱신 경로(`/api/auth/extension/refresh`)는 매번 새 토큰(같은 `sub`). 알람 → `nextTryAt`을 지난 시각으로 바꿈을 세 번 → `nextTryAt − lastFailAt`이 30, 120, 600초, `lastFailCode 'LOGIN_REQUIRED'`, 대기열 `['a']`, `auth.state 'in'` · 429와 `Retry-After: 90` → `nextTryAt`이 90초 뒤와 가깝다. 이어서 다른 메시지(`GET_QUICK_REPLIES`) → 요청 수는 1 그대로(로그인이 아닌 메시지는 기다림을 줄이지 않는다).
5. `out`·`expired` 각각: 알람 → 요청 0번, 73시간 전에 넣은 `old`는 버려져 대기열 `['a']`, `attempts 0, dropped 1` · `attempts 5, nextTryAt 1시간 뒤, lastFailAt 1분 전`을 심고 `AUTH_LOGIN`(`OPTIONS_SENDER`. 로그인 창의 기본값은 실패) → `LOGIN_FAILED`, 두 값 그대로 · `env.setAuthFlow`로 `redirect_uri + '?code=C1&state=' + state`를 돌려주게 하고(`/api/auth/extension/token`은 200 `{ idToken, refreshToken: 'R1', expiresIn: 3600 }`, `/api/health`는 처음부터 200 `{ ok: true }`. 로그인은 창을 열기 전에 `/api/health`를 한 번 부르고, 이 경로가 없으면 `LOGIN_FAILED` 자리에 `SERVER_DOWN`이 온다) 다시 `AUTH_LOGIN` → `ok true`, batch 요청 1번, 대기열 0.
6. 겹침: 첫 답을 붙잡아 두고 알람을 한 번 더 → 요청 1번 · 그동안 `sw.runSerial(() => 'free')`가 1초 안에 끝난다 · 그동안 온 후보 `Late`가 붙잡은 답 뒤에 따로 나간다(요청의 이름 `[['Kim a'], ['Late']]`), 대기열 0.
7. 시계가 뒤로 감: `attempts 5, nextTryAt 3시간 뒤, lastFailAt 2시간 뒤` → 알람에 바로 나간다.
8. `serverTime`이 7분 앞서면 `clockSkewMs`가 420000과 가깝다.
9. 감지 신호(Slack 켬, `heartbeat({ ok: true, path: '/latest/inbox/wec' })`를 `tabSender(5)`로 먼저): 알람 두 번 → 신호 1번 `{ assetId: 'A1', channelsOpen: ['wec'] }`, `lastBeatAt`·`lastBeatOkAt`이 지금과 가깝다 · `lastBeatAt`을 5분 전으로 바꾸고 알람 → 2번.
10. `channelsOpen`(탭을 5, 6번으로): `wec` + `instagram_direct` → `['instagram_direct', 'wec']` · `/latest/inbox/all` → 둘 다 · `/latest/inbox/instagram_direct/` → `['instagram_direct']` · `/latest/inbox/messenger`와 `/latest/inbox/constructor` → `[]`.
11. 보내지 않는 때: Slack 끔 / 주소 없음 / 로그아웃 / 감지 담당의 마지막 신호가 91초 전(탭 없이) / 마지막 시도가 4분 전 → 신호 0번.
12. 신호의 답(대기열 `a` 하나, `attempts 2, nextTryAt 1시간 뒤(= later), lastOkAt 5`. 단계마다 `lastBeatAt 0`, `nextTryAt later`와 아래 값을 심고 알람)
    - 서버에 닿지 않음 → `lastFailCode 'SERVER_DOWN'`, `lastFailAt`이 지금과 가깝다, `attempts 2`·`nextTryAt later` 그대로, `lastBeatOkAt` 없음, batch 요청 0번.
    - 이어서 신호는 성공하고 batch는 500 `INTERNAL` → batch 요청 1번, `lastFailCode 'INTERNAL'`, `attempts 3`, `nextTryAt − lastFailAt`이 600000, `lastOkAt 5` 그대로.
    - `lastFailCode`가 `ITEM_RETRY`·`INTERNAL`이면 신호가 성공해도 그 code와 `nextTryAt later` 그대로, batch 요청 수 1 그대로.
    - 신호가 500 `INTERNAL`(`lastFailAt 1, lastFailCode 'ITEM_RETRY'`) → 두 값 그대로.
    - `lastFailCode`가 `'SERVER_DOWN'`일 때와 `'PERMISSION_OFF'`일 때 저마다, 신호와 batch 모두 성공 → 대기열 0, `attempts 0`, `assert.equal(lastFailCode, null)`.

**돌릴 명령과 기대 결과**: `node --test --test-timeout=60000 extension/test/sw-inbound-send.test.js` → 12 pass. `node --test extension/test/*.test.js` → 503 pass, 0 fail. 앞 hook이 던져도 뒤 hook이 불리는 것은 `test/sw-seams.test.js`의 `broken hooks (throwing, rejecting, never ending) do not hold back Slack`이 이미 본다(더하지 않는다).

**범위 밖.** 알림 담당이 아닌 브라우저가 서버 회복을 일찍 아는 것(최대 1시간을 기다린다), 신호를 보관하는 것, 설정 화면.

**커밋**

```bash
git add extension/sw/inbound.js extension/test/sw-inbound-send.test.js extension/test/sw-auth.test.js extension/test/sw-inbound.test.js
git commit -m "Send queued inbound and detection heartbeats to the server" -- extension/sw/inbound.js extension/test/sw-inbound-send.test.js extension/test/sw-auth.test.js extension/test/sw-inbound.test.js
```

### Task 12: 상태 응답과 인입 줄의 글 (구조 문서 3.6의 앞쪽)

**목표.** `GET_SERVER_STATUS`가 화면에 필요한 값을 모두 주고, 설정 화면에 그릴 글을 순수 함수로 만든다. 화면 파일은 Task 13이다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 7-4의 메시지 표(`GET_SERVER_STATUS`)와 "서버 칩" 설명.
- 목업 `docs/superpowers/mockups/extension-update-mockup.html`의 845–851줄(인입 기록 카드)과 864줄(현재 상태의 새 줄). 읽기만 한다.
- `extension/sw/auth.js`의 `serverStatus`, `extension/options/helpers.js` 전체(특히 `withServer`·`fmtTime`·`loginRowText`), `test/options-helpers.test.js`, `test/sw-auth.test.js`의 `the server status …` 두 시험.

**만들거나 고칠 파일** (`extension/` 아래): 고침 `sw/auth.js`, `options/helpers.js`, `test/sw-auth.test.js`, `test/options-helpers.test.js`

**인터페이스**

```js
// GET_SERVER_STATUS 의 답(16개). 새것은 lastBeatOkAt 과 channelsOpen
{ ok: true, auth, email, role, queued, oldestQueuedAt, sentNamed, sentUnnamed, dropped, rejected, clockSkewMs,
  lastOkAt, lastFailCode, lastBeatOkAt: ms | 0, channelsOpen: Channel[], permission }
// options/helpers.js 에 더하고 api 로 내보낸다. server 는 위의 답이나 null, st 는 withServer 의 결과, now 는 ms
serverSendRow(server, now) → { tone, text }
queuedRow(server) → { tone, text }
inboundCardModel(st, now) → { down: boolean, rows: { conn, queue, sent, role, beat } }   // 줄마다 { tone, text, note }. 열쇠의 순서도 이대로
// tone = null | 'green' | 'red' | 'gray'
```

**지킬 것**
1. `serverStatus`: `sentNamed`·`sentUnnamed`는 `inboundState.sentDate`가 오늘(`root.kstDateOf(Date.now())`)일 때만 그 수이고 아니면 0(`root.kstDateOf`를 읽지 못했으면 0이고 나머지는 답한다). `lastBeatOkAt`은 숫자가 아니면 0. `channelsOpen`은 `sw.inbound`가 있으면 `await sw.inbound.channelsOpen(Date.now())`, 없으면 `[]`(파일을 읽지 못해도 로그인 상태는 답한다). 나머지 14개는 그대로.
2. `canSend` = `server.auth === 'in' && server.permission === true`. `down`(서버 끊김) = `canSend && server.lastFailCode === 'SERVER_DOWN'`(권한이 꺼진 것을 서버 탓으로 적지 않는다). `channelsOpen`·`lastOkAt`·`lastBeatOkAt`이 없는 답(다시 로드하기 전의 옛 service worker)은 빈 배열·0으로 본다. 마지막 닿은 때 = `lastOkAt`과 `lastBeatOkAt` 가운데 큰 것. 시각은 모두 `fmtTime(at, now)`.
3. `server`가 `null`이면 `serverSendRow`·`queuedRow`와 `conn·queue·sent·beat` 줄은 회색 `확인 불가`(note 빈 글자), `role` 줄은 그대로 그린다, `down`은 거짓.
4. 줄의 글(위에서부터 먼저 맞는 것):

| 줄 | 경우 → tone · text | note |
| --- | --- | --- |
| `serverSendRow` | 끊김 → red · `{시각} · 지금 연결 안 됨` / 그 밖 → null · `{시각}`. 닿은 적이 없으면 `{시각}` 자리에 `아직 보낸 적 없음` | 없음 |
| `queuedRow` | `queued > 0` → null · `{n}건 보관 중` / null · `없음` | 없음 |
| `conn` | 로그인이 `in`이 아님 → red · `로그인 필요` / `permission !== true` → red · `권한 필요 · 시작하기의 1단계에서 허용하세요` / 끊김 → red · `연결 안 됨 · 마지막 성공 {시각}` / green · `정상 · 마지막 전송 {시각}`. 닿은 적이 없으면 `{시각}` 자리에 `없음` | 시계 차이의 절댓값이 5분(300000 ms) 이상이면 `PC 시계가 서버와 {반올림한 분}분 다릅니다.` |
| `queue` | `queued > 0` → null · `{n}건 보관 중 · 가장 오래된 것 {시각}`(`oldestQueuedAt`이 없으면 뒤를 뺀다) / null · `없음` | 아래를 빈칸 하나로 잇는다 |
| `sent` | null · `이름 있는 인입 {n}건 · 이름 미확인 {m}건` | `같은 고객은 서버가 하루 1건으로 합칩니다.` |
| `role` | `assetId` 없음 → red · `알림 대상 계정 없음` | `알림 대상 계정을 지정해야 인입을 기록합니다.` |
| | Slack 켬 + 주소 있음 → null · `알림 담당` | `이름 있는 인입, 이름 미확인 인입, 감지 신호를 모두 보냅니다.` |
| | Slack 켬 + 주소 없음 → red · `Slack 주소 없음` | `이름 있는 인입만 보냅니다. 알림 담당이면 Webhook 주소를 저장하고, 아니면 Slack 알림을 끄세요.` |
| | Slack 끔 → null · `Slack 꺼짐` | `이름 있는 인입만 보냅니다. 이름 미확인 인입과 감지 신호는 알림 담당 브라우저가 보냅니다.` |
| `beat` | 알림 담당이 아님(`assetId`·Slack·주소 가운데 하나라도 없음) → null · `보내지 않음` | 빈 글자 |
| | `lastBeatOkAt`이 0 → gray · `아직 보낸 적 없음` | `열린 채널: {인스타그램, 왓츠앱 또는 없음}` |
| | `canSend`이고 `down`이 아니고 15분(900000 ms) 안 → green · `5분마다 보냄 · 마지막 {시각}` / 아니면 red · `멈춤 · 마지막 {시각}` | 위와 같다 |

   `queue`의 note: `queued > 0`이고 `canSend`이고 `lastFailCode`가 있고 `SERVER_DOWN`·`PERMISSION_OFF`가 아니면 `서버가 저장하지 못해 다시 보냅니다({code}).`(로그인과 권한은 `conn` 줄이 말한다. `LOGIN_REQUIRED`를 code로 빼지 않는 까닭: 갱신은 되는데 서버가 계속 401이면 `auth`가 `in`이라 이 글만 알린다) → `queued > 0`이면 `72시간이 지나면 버립니다. 늦게 보내도 감지한 날짜로 들어갑니다.` → `dropped > 0`이면 `지금까지 보관 한도를 넘겨 버린 인입 {n}건.` → `rejected > 0`이면 `지금까지 서버가 받지 않은 인입 {n}건.`

**고칠 기존 시험** (`test/sw-auth.test.js`. 새 시험으로 세지 않는다)
- `the server status before any login`: 기대값에 `lastBeatOkAt: 0, channelsOpen: []`.
- `the server status with a login, a queue and a failed delivery`: 저장소를 `sentDate: 오늘(KST)`, `nextTryAt: now + 1시간`(보내지 않게), `lastBeatOkAt: 1500`, 대기열의 `createdAt`을 `now − 900`과 `now − 5000`(72시간 규칙), `settings: baseSettings()`, `tabsSeen: [{ tabId: 5, assetId: 'A1', path: '/latest/inbox/all', lastSeen: now }, { tabId: 6, assetId: 'A2', path: '/latest/inbox/wec', lastSeen: now }]`로 바꾼다. 기대값은 `oldestQueuedAt: now − 5000`, `lastBeatOkAt: 1500`, `channelsOpen: ['instagram_direct', 'wec']`을 더한 16개. 같은 시험에 둘을 더한다: `sentDate`가 어제면 `sentNamed`·`sentUnnamed`가 `[0, 0]` · `overrideFiles: { 'sw/inbound.js': null }`로 로그인한 채 물으면 `ok true, auth 'in', channelsOpen []`.

**먼저 쓸 시험** (`test/options-helpers.test.js` 끝에 5건. `NOW = new Date(2026, 11, 16, 14, 0, 0).getTime()`(PC 시간대의 오후 2시), `ago(분)`. 기본 `server`는 `in`, `permission true`, `queued 0`, `oldestQueuedAt null`, `sentNamed 3, sentUnnamed 1`, `dropped·rejected·clockSkewMs 0`, `lastOkAt ago(2)`, `lastFailCode null`, `lastBeatOkAt ago(1)`, 두 채널. 기본 `st`는 `assetId 'A1', slackEnabled true, webhookSet true`)
1. `serverSendRow`: `null` → gray `확인 불가` · 기본 → null `오늘 13:59:00` · 두 시각이 0 → `아직 보낸 적 없음` · `SERVER_DOWN` → red `오늘 13:59:00 · 지금 연결 안 됨` · `ITEM_RETRY` → 기본과 같다 · `expired`이고 `SERVER_DOWN` → 기본과 같다. `queuedRow`: `null` → gray `확인 불가`, 0 → `없음`, 7 → `7건 보관 중`.
2. `conn`: 기본 → green `정상 · 마지막 전송 오늘 13:59:00` · 두 시각 0 → `정상 · 마지막 전송 없음` · `out`, 그리고 `expired`이면서 `permission false` → red `로그인 필요` · `permission false` → red `권한 필요 · 시작하기의 1단계에서 허용하세요` · `SERVER_DOWN` → red `연결 안 됨 · 마지막 성공 오늘 13:59:00` · 시계 ±420000 → `PC 시계가 서버와 7분 다릅니다.`, 300000 → `…5분…`, 299999 → 빈 글자.
3. `queue`·`sent`: 기본 → `없음`·빈 글자 · 3건, `oldestQueuedAt ago(30)` → `3건 보관 중 · 가장 오래된 것 오늘 13:30:00`과 72시간 글 · 3건이고 `SERVER_DOWN` → 72시간 글만 · `ITEM_RETRY` → `서버가 저장하지 못해 다시 보냅니다(ITEM_RETRY). 72시간이 지나면 …` · `dropped 2, rejected 1` → `없음`, `지금까지 보관 한도를 넘겨 버린 인입 2건. 지금까지 서버가 받지 않은 인입 1건.` · `sent` → `이름 있는 인입 3건 · 이름 미확인 1건`.
4. `role`·`beat`: 기본 → `알림 담당`, green `5분마다 보냄 · 마지막 오늘 13:59:00`, `열린 채널: 인스타그램, 왓츠앱` · `lastBeatOkAt ago(15)` → green, `ago(16)` → red `멈춤 · 마지막 오늘 13:44:00` · `out`, 권한 꺼짐, `SERVER_DOWN` → 저마다 `멈춤 · 마지막 오늘 13:59:00` · 0과 빈 채널 → gray `아직 보낸 적 없음`, `열린 채널: 없음` · 채널 `wec` 하나 → `열린 채널: 왓츠앱` · Slack 끔 → `Slack 꺼짐`과 그 note, `보내지 않음` · 주소 없음 → red `Slack 주소 없음`, `보내지 않음` · `assetId ''` + Slack 끔 → `알림 대상 계정 없음`, `보내지 않음`.
5. `down`: `in`+`SERVER_DOWN` → true, `expired`+`SERVER_DOWN` → false, 권한 꺼짐+`SERVER_DOWN` → false, 기본 → false · `server null` → `down false`, 네 줄이 `{ tone: 'gray', text: '확인 불가', note: '' }`, `role.text '알림 담당'`.

**돌릴 명령과 기대 결과**: `node --test extension/test/options-helpers.test.js extension/test/sw-auth.test.js` → 모두 pass. `node --test extension/test/*.test.js` → 508 pass, 0 fail. `TZ=America/New_York`을 앞에 붙여 한 번 더 돌려도 같다.

**범위 밖.** `options.html`·`options.js`·`options.css`. 서버 칩(`withServer`)의 규칙.

**커밋**

```bash
git add extension/sw/auth.js extension/options/helpers.js extension/test/sw-auth.test.js extension/test/options-helpers.test.js
git commit -m "Report the beat and the open channels, and word the inbound rows" -- extension/sw/auth.js extension/options/helpers.js extension/test/sw-auth.test.js extension/test/options-helpers.test.js
```

### Task 13: 설정 화면의 인입 기록 (구조 문서 3.6의 뒤쪽)

**목표.** 설정 화면에서 서버 연결, 보관 중인 인입, 오늘 보낸 수, 이 브라우저의 역할, 감지 신호, 서버로 나가는 것을 볼 수 있다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 7-4의 DOM 목록. 목업 `extension-update-mockup.html` 829–830줄(Slack·도움말에 더하는 글), 845–856줄(카드 둘), 864줄, 299·309줄(CSS).
- `extension/options/options.html`의 `h-now`·`card-ops`·`card-login`·`h-faq` 네 카드, `options/options.js`의 `setDd`·`renderNow`·`renderStatus`, `test/options-page.test.js` 전체(대부분 파일의 글자를 읽는 시험이고, `openPage({ status, server })`가 가짜 DOM에서 실제 `options.html`과 스크립트를 돌린다. `byId`, `text(id)`, `reply`, `change(key)`, `refresh()`를 쓴다).
- Task 12의 `inboundCardModel`.

**만들거나 고칠 파일** (`extension/` 아래): 고침 `options/options.html`, `options/options.js`, `options/options.css`, `test/options-page.test.js`

**지킬 것**
1. `h-now` 카드의 `<dt>로그인</dt><dd id="st-login">` 바로 뒤: `<dt>마지막 서버 전송</dt><dd id="st-server-send">-</dd>`, `<dt>보내지 못한 인입</dt><dd id="st-inbound-queue">-</dd>`.
2. `card-login`과 같은 section(`sec-server`) 안에, 그 뒤에 두 카드를 이 순서로 넣는다.

   ```html
   <section class="card" id="card-inbound" aria-labelledby="h-inbound">
     <h2 id="h-inbound">인입 기록</h2>
     <p class="sub">새 문의를 감지하면 서버에 기록합니다. 10초마다 다시 읽습니다.</p>
     <div class="alert w" id="inbound-down" hidden><span><b>서버에 연결하지 못했습니다.</b> 인입은 보관했다가 연결되면 보냅니다. Slack 알림과 번역은 그대로 동작합니다.</span></div>
     <dl class="kv">
       <dt>서버 연결</dt><dd id="ib-conn">-</dd>
       <dt>보내지 못한 인입</dt><dd id="ib-queue">-</dd>
       <dt>오늘 보낸 인입</dt><dd id="ib-sent">-</dd>
       <dt>이 브라우저의 역할</dt><dd id="ib-role">-</dd>
       <dt>감지 신호</dt><dd id="ib-beat">-</dd>
     </dl>
   </section>

   <section class="card" id="card-sends" aria-labelledby="h-sends">
     <h2 id="h-sends">서버로 보내는 것</h2>
     <p class="sub">회사 서버(<span id="sends-host">-</span>)로 나가는 것은 아래 셋뿐입니다. 로그인한 계정으로 보내므로 누가 보냈는지도 서버에 남습니다.</p>
     <ul class="lim">
       <li><b>인입</b>: 계정, 채널, 목록에 보이는 이름, 감지 시각, 건수</li>
       <li><b>감지 신호</b>: 계정, 시각, 열려 있는 채널</li>
       <li><b>예약</b>: 상담사가 [예약 등록]을 누른 말풍선의 글, 사이드바에 붙여 넣고 [AI로 읽기]를 누른 글, 사이드바에 직접 넣은 내용(상태, 확정 일시, 시술·금액 포함), 대화 번호, 계정, 채널</li>
     </ul>
     <p class="sub last">미리보기 문구와 누르지 않은 말풍선의 글은 보내지 않습니다.</p>
   </section>
   ```
3. `card-ops`의 목록 끝에 두 줄: `Slack 알림을 켠 브라우저(알림 담당)가 이름 미확인 인입과 5분마다의 감지 신호도 서버로 보냅니다. 알림 담당 브라우저는 한 대만 둡니다.` · `인입을 정확히 세려면 인스타그램 탭과 왓츠앱 탭을 하나씩 열어 둡니다. 한쪽만 열면 다른 채널 문의는 이름 없이 건수로만 잡힙니다.`
4. `h-faq` 카드 끝에 두 항목(옆 항목과 같은 `<details>`와 화살표 svg): `분석 화면의 인입이 실제보다 적습니다.` → `수신함 탭이 닫혀 있던 시간의 문의는 이름 미확인으로만 잡힙니다. 인스타그램 탭과 왓츠앱 탭을 열어 둡니다.` · `보내지 못한 인입이 쌓여 있습니다.` → `로그인이나 서버가 돌아오면 자동으로 나갑니다. 72시간이 지난 것은 버립니다.` 그 카드의 `먼저 아래 세 가지를 확인하세요.`는 `먼저 아래 다섯 가지를 확인하세요.`로.
5. `options.js`: `setDd(id, tone, text, note)`(넷째가 있으면 글 span 안에 `<small>`로 붙인다. `textContent`로만 그린다) · `renderNow`에 `H.serverSendRow(st.server, now)`와 `H.queuedRow(st.server)` 두 줄 · `renderInbound(st, now)`가 `$('inbound-down').hidden = !m.down`과 `m.rows`의 열쇠마다 `setDd('ib-' + k, m.rows[k].tone, m.rows[k].text, m.rows[k].note)`, `renderStatus`에서 `renderNow` 뒤에 부른다 · `$('sends-host').textContent = H.hostOf(MBX.SERVER_BASE_URL || '주소 없음')`을 한 번. 서버 주소를 HTML이나 JS에 적지 않는다.
6. `options.css`: `.alert.w { background: var(--warn-bg); color: #6B3F00; }`, `.kv dd small { display: block; color: var(--t2); font-size: 12.5px; }`.

**먼저 쓸 시험** (`test/options-page.test.js`. 첫 시험 `every new id is there exactly once`의 목록에 `st-server-send`, `st-inbound-queue`, `card-inbound`, `h-inbound`, `inbound-down`, `card-sends`, `h-sends`, `sends-host`를 더하고, 새 시험 4건)
1. HTML의 `id="ib-…"` 순서가 `Object.keys(H.inboundCardModel({ server: null }, 0).rows)`와 같고, 카드 안의 줄 이름이 `서버 연결, 보내지 못한 인입, 오늘 보낸 인입, 이 브라우저의 역할, 감지 신호` 순서로 그 id와 짝이다 · `inbound-down`은 처음에 `hidden`.
   그리고 `openPage`로 그린다. `server`: `in`, `permission true`, `queued 2, oldestQueuedAt null, sentNamed 3, sentUnnamed 1, dropped·rejected·clockSkewMs·lastOkAt·lastBeatOkAt 0, lastFailCode 'SERVER_DOWN', channelsOpen ['wec']`. `status`: `assetId '1', permissions {}, slackEnabled·webhookSet true, slackTestOkAt 1, deepl {}, detect {}`. → `inbound-down`이 보인다. `textContent`(note가 이어 붙는다): `ib-conn` `연결 안 됨 · 마지막 성공 없음` · `ib-queue` `2건 보관 중`+72시간 글(그 글은 `small` 안) · `ib-sent` `이름 있는 인입 3건 · 이름 미확인 1건`+`같은 고객은 …` · `ib-role` `알림 담당`+그 note · `ib-beat` `아직 보낸 적 없음`+`열린 채널: 왓츠앱` · `st-server-send` `아직 보낸 적 없음 · 지금 연결 안 됨` · `st-inbound-queue` `2건 보관 중` · `sends-host` `inbound.invalid`.
   이어서 응답을 `queued 0, lastFailCode null`로 바꾸고 `change('inboundState')`, `refresh()` → `inbound-down` 숨음, `ib-conn` `정상 · 마지막 전송 없음`, `ib-queue` `없음`.
2. 순서 `sec-server` < `card-login` < `card-inbound` < `card-sends` < `sec-help` · 경고 글 전체가 있다 · `h-now` 카드 안에서 `st-login` < `st-server-send` < `st-inbound-queue`(줄 이름과 함께).
3. `card-sends`의 굵은 낱말이 `['인입', '감지 신호', '예약']`, `나가는 것은 아래 셋뿐입니다.`와 마지막 줄이 있다 · `options.html`·`options.js`·`helpers.js`에 `inbound.invalid`가 없다.
4. `card-ops`에 `알림 담당 브라우저는 한 대만 둡니다.`와 `한쪽만 열면 다른 채널 문의는 이름 없이 건수로만 잡힙니다.` · `h-faq` 카드의 `<details>`가 5개, `먼저 아래 다섯 가지를 확인하세요.`와 새 항목 둘의 제목.

**돌릴 명령과 기대 결과**: `node --test extension/test/options-page.test.js` → 모두 pass. `node --test extension/test/*.test.js` → 512 pass, 0 fail. 실제 모양은 사람이 본다("사람이 확인할 것" 3번).

**범위 밖.** 목업 인입 카드의 여섯째 줄 "가격표"와 [지금 다시 받기](5단계), 새 버튼("지금 보내기" 따위), 메뉴, 서버 칩, 예약 조회를 적는 글(4단계).

**커밋**

```bash
git add extension/options/options.html extension/options/options.js extension/options/options.css extension/test/options-page.test.js
git commit -m "Show the inbound record and what is sent on the settings page" -- extension/options/options.html extension/options/options.js extension/options/options.css extension/test/options-page.test.js
```

### Task 14: 화면의 API 호출 `lib/client/api.ts` (구조 문서 3.7)

**목표.** 화면의 모든 데이터 요청이 지나는 곳을 하나 둔다. 로그인이 만료되면 한 번 갱신하고 다시 보내며, 그래도 안 되면 로그인 화면으로 보낸다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절. 구조 문서 4-1의 "화면의 API 호출"과 5장의 공통 규칙(오류 모양).
- `dashboard/lib/client/session.ts`와 그 시험, `dashboard/components/session-refresh.tsx`, `dashboard/server/errors.ts`.

**만들거나 고칠 파일** (`dashboard/` 아래)
- 만듦: `lib/client/api.ts`, `lib/client/api.test.ts` · 고침: `lib/client/session.ts`, `components/session-refresh.tsx`

**인터페이스**

```ts
// lib/client/api.ts
export class ApiError extends Error { readonly code: string; readonly status: number; readonly fields: Record<string, string> }  // new ApiError(code, status, message, fields = {})
export interface ApiDeps { fetch: (url: string, init: RequestInit) => Promise<Response>; refresh: () => Promise<boolean>; goToLogin: () => void }
export interface Api {
  get<T>(path: string, query?: Record<string, string | undefined>): Promise<T>;
  send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;   // 204 → null
}
export function createApi(deps: ApiDeps): Api;
export const api: Api;                       // 실제 fetch, refreshOnce, goToLogin
// lib/client/session.ts 에 더한다. components/session-refresh.tsx 의 같은 줄을 이것으로 바꾼다
export function goToLogin(location: Pick<Location, 'pathname' | 'search' | 'replace'> = window.location): void;
```

**지킬 것**
1. 401이면 `refresh()`를 기다린 뒤 **그 결과가 `false`여도** 같은 요청을 한 번 다시 보낸다. `refreshOnce`의 `false`는 "갱신하지 못했다"와 "10초 안에 이미 갱신했다"를 구분하지 않는다. 다시 보내도 또 401이면 `goToLogin()`을 부르고 `ApiError`를 던진다. 세 번째는 없다. `POST`도 같다: 401은 핸들러가 돌기 전에 난다(Task 5의 약속, Global Constraints 10번).
2. 오류: 답을 받지 못함 → `NETWORK`, status 0, `서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.` · 오류 답의 JSON에 `error.code`가 없음 → `INTERNAL`, 그 status, `서버 오류가 발생했습니다.` · 성공인데 JSON이 아님 → `INTERNAL`. 그 밖에는 서버의 `code`·`message`·`fields`.
3. `get`의 query에서 `undefined`는 뺀다. 이름·전화번호·폼 글은 query에 넣지 않는다.
4. `body`가 없으면 `content-type`도 붙이지 않는다. `/api/auth/**`와 `/api/dev/login`은 이 파일을 지나지 않는다(지금의 `postNoContent`).
5. `refreshOnce`의 순서와 10초 막기를 고치지 않는다.

**먼저 쓸 시험** (`lib/client/api.test.ts`, 9건. 답을 차례로 주는 가짜 `fetch`, `refresh`, `goToLogin`)
1. `get('/api/x', { from: '2026-12-01', q: undefined, channel: 'all' })` → 부른 값이 `['/api/x?from=2026-12-01&channel=all', { method: 'GET' }]` · query 없음 → `['/api/x', { method: 'GET' }]` · `send('POST', '/api/x', { n: 1 })` → `{ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"n":1}' }` · `refresh`를 부르지 않는다.
2. `send('DELETE', '/api/x/1')`이 204 → `null`, 부른 값 `['/api/x/1', { method: 'DELETE' }]`.
3. (3건, `it.each`) 첫 답 401(`TOKEN_EXPIRED`·갱신 true / `UNAUTHENTICATED`·true / `UNAUTHENTICATED`·false) 뒤 200 → 그 값, `refresh` 1번, 두 번째 요청이 첫 요청과 같다, `goToLogin` 0번.
4. 401 두 번 → `{ code: 'UNAUTHENTICATED', status: 401 }`, `goToLogin` 1번, 요청 2번, `refresh` 1번.
5. 400 `{ error: { code: 'VALIDATION', message: '입력값을 확인해 주세요.', fields: { to: 'x' } } }` → `ApiError`이고 네 값이 그대로 · 403 → `FORBIDDEN`, `fields {}` · 둘 다 `refresh`·`goToLogin` 0번.
6. `fetch`가 던짐 → `NETWORK`, 0, 위의 글 · 502 HTML → `INTERNAL`, 502, 위의 글 · 200 HTML → `INTERNAL`, 200 · 401 뒤 다시 보낸 것이 던짐 → `NETWORK`, 0, `goToLogin` 0번.
7. `goToLogin({ pathname: '/reservations', search: '?focus=1', replace })` → `replace`가 `/login?next=%2Freservations%3Ffocus%3D1`로 한 번.

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm vitest run --project unit lib/client` → 모두 pass. `pnpm test` → 812 passed(Task 7까지 끝난 뒤). `pnpm typecheck`·`pnpm lint` 오류 0.

**범위 밖.** 화면, 되풀이 읽기, 캐시, 요청 취소.

**커밋**

```bash
git add dashboard/lib/client/api.ts dashboard/lib/client/api.test.ts dashboard/lib/client/session.ts dashboard/components/session-refresh.tsx
git commit -m "Add the browser API client" -- dashboard/lib/client/api.ts dashboard/lib/client/api.test.ts dashboard/lib/client/session.ts dashboard/components/session-refresh.tsx
```

### Task 15: 화면 시험 환경, layout 시험, 404·500 화면, 제목 (구조 문서 3.7)

**목표.** `.tsx` 시험을 돌릴 수 있게 하고, 로그인 확인이 실패해도 오류의 글이 새지 않는 것을 시험으로 잡고, 영어로 된 기본 404·500 화면을 우리 화면으로 바꾼다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절(9번 로그 규칙). 구조 문서 8장 3.7.
- `dashboard/app/(app)/layout.tsx` 전체(고치지 않는다), `dashboard/vitest.config.ts`, `dashboard/components/ui/button.tsx`의 `buttonVariants`, `dashboard/app/layout.tsx`.

**만들거나 고칠 파일** (`dashboard/` 아래)
- 만듦: `app/(app)/layout.test.tsx`, `components/error-screen.tsx`, `app/not-found.tsx`, `app/error.tsx`
- 고침: `vitest.config.ts`, `app/layout.tsx`, `app/(app)/prices/page.tsx`, `app/(app)/reservations/page.tsx`, `app/(auth)/login/page.tsx`(셋은 `metadata` 한 줄씩)

**인터페이스**

```ts
// vitest.config.ts 의 최상위(resolve 옆). tsconfig 의 jsx 는 Next 용 'preserve' 라 이것이 없으면 .tsx 시험이 실패한다
oxc: { jsx: { runtime: 'automatic' } },
// components/error-screen.tsx
export function ErrorScreen(props: { title: string; detail: string; action?: ReactNode }): JSX.Element;
// app/layout.tsx
metadata.title = { default: '고객 인입·예약·매출', template: '%s · 고객 인입·예약·매출' };
```

**지킬 것**
1. `ErrorScreen`: `<main>` 안에 `h1` 제목, 설명 한 줄, `action`, `/analytics`로 가는 링크 `분석으로 가기`(`buttonVariants({ variant: 'outline' })`). 오류 객체나 오류의 글을 받는 값이 없다.
2. `app/not-found.tsx`: `찾을 수 없는 화면입니다.` / `주소가 바뀌었거나 없는 화면입니다.` `metadata.title`은 `찾을 수 없는 화면`.
3. `app/error.tsx`(`'use client'`): `화면을 열지 못했습니다.` / `서버 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.`, 버튼 `다시 시도`는 `window.location.reload()`(layout이 던진 것은 `reset()`으로 풀리지 않는다). 넘어오는 `error`를 그리지도 `console`에 적지도 않는다.
4. 제목: `prices` → `가격표`, `reservations` → `예약 관리`, `login` → `로그인`. `analytics`는 Task 16이 넣는다.
5. 새 의존을 넣지 않는다. `react-dom/server`의 `renderToStaticMarkup`으로 본다.

**먼저 쓸 시험** (`app/(app)/layout.test.tsx`, 2건. `next/headers`의 `cookies`, `@/lib/auth/identity`의 `identityFromToken`, `@/components/logout-button`, `@/components/session-refresh`를 `vi.mock`으로 바꾼다)
1. `identityFromToken`이 `new Error('duplicate key Emily Carter')`로 실패 → `AppLayout({ children: 'secret' })`이 던진 것의 `message`가 `'layout identity'`이고 `cause`가 `undefined`.
2. `{ userId: 'u', sub: 's', email: 'a@b', name: null, role: 'admin', via: 'cookie' }` → 그린 HTML에 `children`(`<i>secret</i>`)과 `관리자`.

이 둘은 지금의 `layout.tsx`에 대한 시험이라 설정을 고치기 전에는 `.tsx`를 읽지 못해 실패하고, 고치면 통과한다. 1번이 실제로 잡는지 한 번 본다: `throw new Error('layout identity')`를 `throw err`로 바꾸면 실패해야 한다(본 뒤 되돌린다).

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test` → 814 passed(Task 14까지 끝난 뒤). `pnpm typecheck`·`pnpm lint` 오류 0. `pnpm build` 성공. 로컬 서버를 띄웠으면 `curl -s http://localhost:3000/nope`의 글에 `찾을 수 없는 화면입니다.`가 있고 status가 404.

**범위 밖.** `layout.tsx`의 로그인 확인 동작, `global-error.tsx`, DOM 도구(5단계).

**커밋**

```bash
git add dashboard/vitest.config.ts 'dashboard/app/(app)/layout.test.tsx' dashboard/components/error-screen.tsx dashboard/app/not-found.tsx dashboard/app/error.tsx dashboard/app/layout.tsx 'dashboard/app/(app)/prices/page.tsx' 'dashboard/app/(app)/reservations/page.tsx' 'dashboard/app/(auth)/login/page.tsx'
git commit -m "Add Korean 404 and error screens, page titles and a layout test" -- dashboard/vitest.config.ts 'dashboard/app/(app)/layout.test.tsx' dashboard/components/error-screen.tsx dashboard/app/not-found.tsx dashboard/app/error.tsx dashboard/app/layout.tsx 'dashboard/app/(app)/prices/page.tsx' 'dashboard/app/(app)/reservations/page.tsx' 'dashboard/app/(auth)/login/page.tsx'
```

### Task 16: 날짜별 인입 표 (구조 문서 3.7)

**목표.** 분석 화면에서 오늘까지 30일의 인입을 날짜별로 본다. 3단계의 확인용 첫 화면이고, 기간·채널 고르기와 그래프는 7단계다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절(page는 데이터를 그리지 않는다). 구조 문서 4-1과 8장 3.7, 기획서 §5-4.
- `dashboard/app/(app)/analytics/page.tsx`, Task 7의 `InboundDay`와 응답 `{ days }`(이른 날짜부터), Task 14의 `api`·`ApiError`, `dashboard/domain/kst.ts`의 `addDays`·`kstDateOf`.

**만들거나 고칠 파일** (`dashboard/` 아래): 만듦 `components/inbound-daily.tsx`, `components/inbound-daily.test.tsx` · 고침 `app/(app)/analytics/page.tsx`

**인터페이스**

```ts
// components/inbound-daily.tsx   'use client'
export type InboundDailyState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; days: InboundDay[] };
export async function loadInboundDaily(get: Api['get'], now: Date): Promise<InboundDailyState>;        // 던지지 않는다
export function InboundDailyView(props: { state: InboundDailyState; onReload: () => void }): JSX.Element;
export function InboundDaily(): JSX.Element;                                                            // useEffect 로 읽는다
```

**지킬 것**
1. `loadInboundDaily`: `to = kstDateOf(now)`, `from = addDays(to, -29)`로 `/api/analytics/inbound-daily`를 읽는다. 오류가 `ApiError`이고 401이면 `{ status: 'loading' }`(로그인 화면으로 가는 중이다), 다른 `ApiError`는 그 `message`, 그 밖은 `서버 오류가 발생했습니다.`(오류의 글을 그리지 않는다).
2. 표: 최근 날짜부터. 열은 `날짜, 인스타그램, 왓츠앱, 통합, 이름 미확인, 감지 시간`. `통합`은 이름 있는 둘의 합, `이름 미확인`은 미확인 둘의 합이다. 둘을 더하지 않는다.
3. 감지 시간: 1–59분은 `N분`, 그 밖에는 `N시간`(내림. 0은 `0시간`).
4. `loading`은 `<p role="status">불러오는 중…</p>`, `error`는 `role="alert"`로 글과 버튼 `다시 시도`, `ready`는 표 위에 `{첫 날} ~ {끝 날} · {n}일`과 버튼 `다시 읽기`. 표는 좁은 화면에서 자기 안에서 가로로 밀린다(`overflow-x-auto`). `th`에 `scope`.
5. 화면이 사라진 뒤 온 답은 버린다(`active` 깃발. `session-refresh.tsx`와 같은 방식).
6. `page.tsx`는 server component 그대로다: `metadata = { title: '분석' }`, `h1` `분석`, `h2` `날짜별 인입`, 설명 `한 고객은 하루 1건. 같은 고객이 다음 날 다시 문의하면 그날 또 1건. 이름 미확인은 통합에 넣지 않습니다.`, `<InboundDaily />`. 데이터를 읽지 않는다.

**먼저 쓸 시험** (`components/inbound-daily.test.tsx`, 4건. `renderToStaticMarkup`. `day(date, o)`는 나머지가 0)
1. `ready` `[12-14 감지 59, 12-15 instagram 3·whatsapp 4·unnamedInstagram 1·unnamedWhatsapp 2·감지 239, 12-16 감지 1440]` → 줄의 글이 차례로 머리글 여섯 · `2026-12-16, 0, 0, 0, 0, 24시간` · `2026-12-15, 3, 4, 7, 3, 3시간` · `2026-12-14, 0, 0, 0, 0, 59분`.
2. `loading` → `불러오는 중…` · `error` `서버에 연결하지 못했습니다.` → `role="alert"`, 그 글, `다시 시도` · `<InboundDaily />`의 첫 그리기 → `불러오는 중…`.
3. `loadInboundDaily(get, new Date('2026-12-15T15:00:00.000Z'))`(KST 12-16 00:00) → `get`이 `('/api/analytics/inbound-daily', { from: '2026-11-17', to: '2026-12-16' })`로 한 번, 결과 `{ status: 'ready', days }`.
4. 실패: `ApiError('NETWORK', 0, '서버에 연결하지 못했습니다.')` → `error`와 그 글 · `ApiError('UNAUTHENTICATED', 401, 'x')` → `loading` · `TypeError('Emily Carter')` → `error`, `서버 오류가 발생했습니다.`

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test` → 818 passed. `pnpm typecheck`·`pnpm lint` 오류 0. `pnpm build` 성공.

**범위 밖.** 기간·채널 고르기, 그래프, 합계 줄, 저절로 다시 읽기, 요일·시간대 표, 동명이인·이름 변경의 한계를 적는 도움말(7단계).

**커밋**

```bash
git add dashboard/components/inbound-daily.tsx dashboard/components/inbound-daily.test.tsx 'dashboard/app/(app)/analytics/page.tsx'
git commit -m "Show the daily inbound table on the analytics page" -- dashboard/components/inbound-daily.tsx dashboard/components/inbound-daily.test.tsx 'dashboard/app/(app)/analytics/page.tsx'
```

### Task 17: 익스텐션과 서버의 규약 대조 시험 (구조 문서 3.1·3.5)

**목표.** 실제 익스텐션 코드가 만든 요청을 실제 서버 경로에 넣어, 두 쪽이 따로 통과하면서 서로는 맞지 않는 일을 잡는다. 앱 코드는 고치지 않는다.

**먼저 읽을 것**
- 이 파일의 `## Global Constraints` 절(DB 시험 규칙). 구조 문서 5-2와 7-6.
- `extension/test/swenv.js`의 `makeEnv`(특히 `routes`와 `env.ctx`)·`baseSettings`·`heartbeat`·`badgeReport`, `dashboard/test/local-auth.ts`, `dashboard/test/setup-db.ts`, Task 5·6·7의 세 경로와 `dashboard/app/api/inbound/batch/route.db.test.ts`의 머리.

**만들거나 고칠 파일**: 만듦 `dashboard/test/inbound-contract.db.test.ts`. `extension/`은 읽기만 한다.

**인터페이스**

```ts
// 익스텐션은 CommonJS 다. 필요한 것만 타입을 적어 쓴다
const { makeEnv, baseSettings, heartbeat, badgeReport } = createRequire(import.meta.url)('../../extension/test/swenv.js') as SwEnvModule;
// 가짜 fetch 의 경로 하나 = 실제 경로 함수 하나
const through = (route: () => RouteFn) => async (url: string, init: RequestInit) => {
  const res = await route()(new Request(url, init), EMPTY_SEGMENT);
  return { status: res.status, json: await res.json(), headers: Object.fromEntries(res.headers) };
};
```

**지킬 것**
1. 브라우저 하나 = `makeEnv({ settings: baseSettings(), auth: { state: 'in', …setupLocalAuthEnv().tokensFor({ audience: 'local-ext' })의 두 토큰, expiresAt: 1시간 뒤, … } }, { routes: { 'https://inbound.invalid/api/inbound/batch': …, '…/heartbeat': … } })`. 주소는 `lib/serverconfig.js`의 지금 값이다.
2. `env.ctx.crypto.randomUUID = randomUUID`(node)로 바꾼다. 가짜는 uuid가 아닌 값을 주고 서버는 uuid만 받는다.
3. 경로 함수는 `beforeAll`에서 동적으로 읽는다(`setupLocalAuthEnv()`가 환경을 먼저 넣어야 한다).
4. 시험이 실패하면 어느 쪽이 구조 문서와 다른지 보고 그 Task의 파일을 고친다. 이 시험에 맞추려고 규약을 바꾸지 않는다.
5. E 작업이 `extension/`을 고치는 동안에는 돌리지 않는다(이 시험은 그 폴더의 지금 파일을 읽는다). 시작할 때 `git status -- extension/`에 변경이 보이면 지휘 세션에 알리고 멈춘다.

**먼저 쓸 시험** (3건. 후보는 `LIST_CANDIDATE`, 계정 `A1`, 채널 `wec`, 이름 `Emily Carter`, `tabSender(5)`)
1. 한 바퀴: `heartbeat({ ok: true })`, `badgeReport('A1', 0, true)`, 후보 둘(`wec Emily Carter`, `instagram_direct Kim`), `badgeReport('A1', 4, true)`(자리 비운 사이), 알람 → 대기열 0, `sentNamed 2, sentUnnamed 1, attempts 0, lastFailCode null, rejected 0`, `clockSkewMs`의 절댓값 5초 안, `lastBeatOkAt > 0` · 저장된 `kst_date` 하루를 `inbound-daily`로 읽으면 `{ instagram: 1, whatsapp: 1, unnamedInstagram: 0, unnamedWhatsapp: 4, detectedMinutes: 0 }` · `detection_heartbeats`가 `[{ asset_id: 'A1', ig_open: false, wa_open: true }]`.
2. 브라우저 둘이 같은 이름을 보냄 → 둘 다 대기열 0, `inbound_named`는 한 줄(`Emily Carter`).
3. 201글자 이름 → 서버가 `INVALID`로 답하고 대기열에서 지워진다: 대기열 0, `sentNamed 0, attempts 0, rejected 1`(끝없이 다시 보내지 않는다).

**돌릴 명령과 기대 결과** (`dashboard/`에서): `pnpm test:db` → 121 passed. `pnpm typecheck`·`pnpm lint` 오류 0. `node --test extension/test/*.test.js`의 수는 그대로다. 앱 코드가 이미 있어 처음부터 통과하는 것이 정상이다. 잡는지 한 번 본다: `extension/`의 파일은 건드리지 않고 `makeEnv`의 둘째 인자에 `overrideFiles: { 'lib/inboundq.js': (그 파일의 글자에서 'assetId: it.assetId'를 'asset_id: it.assetId'로 바꾼 것) }`을 잠깐 넣으면 1번과 2번이 실패해야 한다(확인함). 본 뒤 그 줄을 지우고 커밋한다.

**범위 밖.** 실제 HTTP와 CORS(1단계의 `check:prod`와 사람이 하는 확인), 실제 Chrome.

**커밋**

```bash
git add dashboard/test/inbound-contract.db.test.ts
git commit -m "Run the real extension worker against the inbound routes" -- dashboard/test/inbound-contract.db.test.ts
```

## 미룬 작업

### Task D1: 실제 수신함에서 확인 (구조 문서 3.8)

**언제.** 사용자가 로그인한 실제 Meta 수신함과, 로컬 서버나 배포된 서버 주소가 있을 때. 사람이 하고 세션은 결과만 적는다. 코드를 고치는 작업이 아니다.

**왜.** 배지와 목록을 읽는 부분(`content/*.js`)은 0단계에서 정한 가정 위에 있고 이 계획은 고치지 않는다. 시험은 모두 가짜 이벤트로 돈다.

**볼 것** (각각 된다/안 된다와 본 시각만 적는다. 고객의 이름·전화번호·메시지를 적지 않는다)
1. 왓츠앱 탭: 새 문의 하나 → `http://localhost:3000/analytics`의 오늘 왓츠앱이 1 늘어난다. 같은 사람이 또 보내도 그대로다.
2. **인스타그램 탭: 새 문의의 이름이 잡히는지.** 오늘의 인스타그램이 늘면 잡힌 것이고, `이름 미확인`만 늘면 목록에서 이름을 읽지 못하는 것이다. 그러면 보고한다(목록 읽기를 고치는 별도 작업이 된다).
3. 탭을 둘 다 닫고 문의를 받은 뒤 다시 연다 → 그 건수가 곧바로(늦어도 1–2분 안에) `이름 미확인`으로 들어간다.
4. 설정 화면 "인입 기록"의 감지 신호가 5분마다 새로워지고, 열린 채널이 실제와 같다.
5. 로그아웃하고 문의를 받는다 → Slack 알림은 오고 서버로 나가는 요청은 없다.
6. 상담사가 답장한다 → 오늘의 숫자가 늘지 않는다. Meta 화면이 한국어일 때도 본다(목록에서 내 글을 거르는 `lib/listcand.js`의 `isOwnMessage`는 영어 `You: `만 안다).
7. 한 고객이 이어서 메시지를 여러 번 보낸다 → 배지가 1만 오른다(배지가 읽지 않은 대화 수라는 전제. 아니면 `이름 미확인`이 실제보다 크게 나온다).
8. 이름에 이모지가 든 고객(예: 이름 끝에 꽃) → Slack 알림에 적힌 이름에 이모지가 남아 있는지(인입도 같은 이름을 쓴다). Meta가 이모지를 그림으로 그리면 글자로 읽히지 않아 빠지고, 이모지만 다른 두 고객이 한 명으로 세어진다. 그러면 보고한다.

## progress.md의 남은 줄과 Task

`.superpowers/sdd/README/progress.md`에서 3단계로 넘긴 줄이 어디로 갔는지다.

| 줄 | 내용 | 여기서 |
| --- | --- | --- |
| 16 | 0단계의 가정(실제 화면에서 보지 않음) | D1 |
| 111 | `kstDateOf`가 읽을 수 없는 시각에 빈 글자 | Task 8 |
| 129 | 메뉴 이동 중 로그인 만료 · 영어 404·500 · 제목 | Task 14 · Task 15 |
| 132 | 직렬 큐 안에서 `fetch` 금지 | Task 10, 11(지킬 것과 시험 6번). 앞 hook이 던져도 뒤 hook이 불리는 것은 `test/sw-seams.test.js`의 `broken hooks (…)` 시험이 이미 본다 |
| 136, 138 | `refreshOnce`와 10초 막기 | Task 14 |
| 143 | 401이 이어져도 간격이 늘 것 · 일을 한 뒤 401 금지 | Task 11(시험 4번) · Task 5와 Global Constraints 10번 |
| 147 | 다른 계정으로 로그인하면 보내지 않기 | Task 1 |
| 161 | DB 접속 실패를 `retry`로 · 배지 이벤트에 계정 함께 · `false`여도 다시 보내기 · `LOGIN_REQUIRED` | Task 5 · Task 10 · Task 14 · Task 1 |
| 162 | `layout.tsx`의 오류 가림 시험 | Task 15 |
| (메시지) | 1단계 마지막 재검토의 Minor 다섯 | Task 2 |
| 85 | `VALIDATION`의 `fields` 글은 화면에 보일 것만 한국어로 | Task 7(날짜와 기간). 인입 API는 사람이 보지 않아 기본 글 그대로 |
| 26, 53, 88, 151 | 이미 끝났거나 1·2단계가 풀었다 | 없음 |
| 56, 84, 121, 123, 142, 151의 ③, 156 | 배포 | 1단계 계획의 배포 작업(1.15) |
