# 02. 2단계 익스텐션 로그인 구현 계획

작성일 2026-12-16 · 기준 `00-architecture.md`(이하 "구조 문서", 커밋 `28dfa64`, 732줄), 기획서 `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md` §4·§10·§13, 익스텐션 코드는 커밋 `77e820c` 상태

**목표.** 익스텐션 설정 화면에서 회사 Google 계정으로 로그인하고(`chrome.identity.launchWebAuthFlow` + 인증 코드 + PKCE, 서버가 중개), 토큰을 service worker만 보관·갱신하며, 로그인 상태를 설정 화면과 아이콘 배지에 보이게 만든다. 로그인하지 않았거나 서버가 죽어도 Slack 알림, 번역, 번역 전송, 빠른 메시지는 지금과 똑같이 돌아야 한다.

이 문서의 작업 11개는 모두 `node --test`만으로 확인한다(가짜 `chrome`, 가짜 `fetch`). **실제 Chrome에 올려 보지 않았고, 서버(로컬 포함)·Cognito와 맞춰 본 것은 없다.** 작업 보고에도 그렇게 적는다. (11개 작업이 끝난 뒤 2026-12-17에 Chrome for Testing 159와 로컬 서버로 확인한 것은 아래 "사람이 확인할 것"에 적었다. 실제 Cognito와 Meta 화면은 아직이다.)

## Global Constraints

모든 작업의 구현 세션과 검토 세션이 지킨다. 각 작업의 "먼저 읽을 것"이 이 절을 가리킨다.

1. 답과 보고는 한국어. 화면 글자는 한국어이고 작업 글에 적힌 글자를 그대로 쓴다. 식별자·경로·명령·커밋 글은 영어.
2. 새 코드와 고치는 코드는 전부 `extension/` 아래다. `dashboard/`, `app/`, `web/`, `chrome-extension/`, `mac/`은 건드리지 않는다. 두 목업(`docs/superpowers/mockups/`), `PRODUCT.md`, `docs/etc/`는 읽기만 한다.
3. **기존 동작은 바뀌지 않는다.** Slack 알림, 말풍선 번역, 번역 전송, 빠른 메시지는 로그인했든 안 했든, 서버에 닿든 안 닿든 지금과 같다. 로그인한 적 없는 상태(`auth.state === 'out'`)에서는 `sw/*.js`가 로그인 버튼을 누르기 전까지 `fetch`를 한 번도 부르지 않고, 아이콘 배지 글자(`setBadgeText`로 나가는 값의 순서)가 지금과 같다.
4. **기존 시험 323건은 계속 통과한다.** 기존 시험 파일 가운데 고쳐도 되는 것은 아래 다섯뿐이고, 적힌 것만 고친다. 그 밖의 기존 시험 파일은 한 줄도 고치지 않는다.

   | 파일 | 고치는 Task | 고치는 것 |
   | --- | --- | --- |
   | `extension/test/background.test.js` | 3 | 5–89줄(`fs`·`path`·`vm`·`EXT`·`EXT_ID`와 `makeEnv` 정의)을 `require` 한 줄로 바꾸는 것뿐. `test(...)` 블록은 한 글자도 안 바뀐다 |
   | `extension/test/settings.test.js` | 7 | 시험 1건을 끝에 더하는 것뿐 |
   | `extension/test/status.test.js` | 8 | `ALL_ON`·`base`에 서버 값을 넣고, `steps:`로 시작하는 시험 3건을 6단계에 맞게 고치고, 새 시험을 더한다 |
   | `extension/test/options-helpers.test.js` | 8 | 새 시험을 끝에 더하는 것뿐 |
   | `extension/test/manifest.test.js` | 11 | 둘째 시험(권한·host 목록)을 고치고 새 시험을 더한다 |

5. **네트워크 요청은 service worker만 한다.** `options/*.js`와 `content/*.js`에 `fetch`, `XMLHttpRequest`를 쓰지 않는다. service worker의 서버 호출은 `sw/server.js` 한 곳을 지난다.
6. **토큰(`idToken`, `refreshToken`)은 service worker만 읽고 쓴다.** 어떤 메시지 응답에도, `console.*`에도 넣지 않는다. 설정 화면은 `chrome.storage.local`의 `auth` 값을 읽지 않는다(`GET_SERVER_STATUS` 응답의 `email`·`role`만 쓴다). 이메일·이름도 로그에 넣지 않는다. 로그는 지금처럼 `console.debug('짧은 고정 글자')`만 쓴다.
7. `manifest.json`에 더하는 것은 `identity` 권한과 서버 host 한 줄뿐이다(Task 11). `identity.email`, 클립보드 읽기, `key`는 더하지 않는다(`key`는 미룬 D1). 자리 표시 주소의 글자 `inbound.invalid`는 제품 코드에서 `lib/serverconfig.js`와 `manifest.json` 두 곳에만 쓴다(주석에도 쓰지 않는다. `extension/test/`와 `extension/tools/`는 예외다. Task 11의 도구가 다른 곳에 남아 있으면 실패한다).
8. 모듈 방식은 지금과 같다. `package.json`·번들러·`import`가 없다. 새 `lib/*.js`, `sw/*.js`는 `(function (root) { … })(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));` 모양이다. `lib/*.js`는 순수 함수다(DOM·`chrome`·`fetch`·`Date.now()` 없음. 시각과 난수는 인자로 받는다). `options/*.js`는 `options/helpers.js`의 끝부분과 같은 방식으로 내보낸다.
9. 서버를 띄우지 않는다. 1단계 서버가 끝났는지와 상관없이 모든 작업이 끝나야 한다. 1단계(`dashboard/`)와 2단계(`extension/`)는 같은 작업 폴더에서 함께 돈다. `dashboard/`에 보이는 변경은 다른 세션의 것이니 올리거나 되돌리지 않고, `git status`·`git diff`는 늘 `extension/`처럼 경로를 붙여 본다. 시험은 실제 네트워크로 나가지 않는다. 실제 Chrome이 있어야 하는 확인은 "사람이 확인할 것"에 있고 작업의 완료 조건이 아니다.
10. **시험을 먼저 쓴다**(실패 확인 → 구현 → 통과). "먼저 쓸 시험"의 번호 하나가 최상위 `test()` 하나다. 더 넣거나 합치지 않는다(작업마다 늘어나는 시험 수가 정해져 있다). 더 필요한 확인은 같은 `test()` 안에 assert로 넣는다.
11. 시험에서 service worker는 `vm` 컨텍스트 안에서 돈다. 그 안에서 만들어진 객체를 견줄 때는 `node:assert`의 `assert.deepEqual`·`assert.equal`을 쓴다(`deepStrictEqual`·`node:assert/strict`·`instanceof`는 컨텍스트가 달라 실패한다. 2026-12-16에 Node 24.22.1로 확인).
12. **직렬 큐 규칙**(구조 문서 7-5). 메시지 핸들러는 기본으로 `runSerial` 안에서 돈다(`UNQUEUED_TYPES`에 든 것만 밖). 큐 안에서는 `loadState`·`saveState`만 쓰고 `fetch`·`runSerial`을 부르지 않는다(교착). 큐 밖에서 도는 코드(`UNQUEUED_TYPES` 핸들러, `onTick`·`onHandled`에 건 함수, `sw/server.js`, `refreshOnce`)는 저장소를 읽고 쓸 때만 `runSerial`을 짧게 쓰고, `fetch`를 기다리는 동안에는 큐를 잡지 않는다. 서버 호출의 실패는 그 안에서 삼키고 기존 처리 사슬로 예외를 올리지 않는다.
13. Task는 번호 순서대로만 실행한다(앞 작업이 만든 파일과 시험 도구를 뒤 작업이 쓴다). 작업을 끝낼 때 저장소 최상위에서 `node --test extension/test/*.test.js`를 돌려 작업 글에 적힌 누적 수와 같은지 본다(폴더로 부르면 실패한다. 파일 글롭으로 부른다).
14. 커밋은 `feat/meta-inbox-extension`에 로컬로만 한다. 작업이 가진 경로만 `git add <경로…>`로 올린다(`git add -A`, `git add .` 금지). 다른 세션이 같은 index를 쓰므로 작업 글의 `git commit -m "…"`에도 끝에 ` -- <git add 한 그 경로들>`을 붙이고, 커밋 뒤 `git show --stat HEAD`에 자기 파일만 있는지 본다. 커밋 하나, 영어 명령문 한 줄, 푸시 금지. 커밋 글 끝에는 자기 세션이 정한 attribution 줄을 붙인다. `.pem`과 `dist/`는 커밋하지 않는다.
15. 작업 글의 줄 번호는 기존 파일은 커밋 `77e820c`, 구조 문서는 `28dfa64` 기준이다. **`extension/background.js`는 Task 4가 고친 뒤 줄이 밀리므로 Task 5부터는 함수 이름과 닻 글자로 찾는다.** 줄이 어긋나면 함께 적힌 이름과 낱말로 찾는다. 큰 파일(`background.js` 876줄, `options/options.js` 1,056줄, 구조 문서 732줄)은 통째로 읽지 말고 적힌 범위만 읽는다.
16. 작업 글에 없는 것을 정해야 하면 구조 문서를 따르고, 구조 문서에도 없으면 더 막는 쪽을 고른 뒤 보고에 적는다. 작업 글에 분명히 적힌 값·이름이 구조 문서와 달라 보이면 작업 글을 따르고 보고에 그 차이를 적는다(아래 "구조 문서와 다르게 정한 것"에 있는 차이다).
17. context를 절반 가까이 썼으면 통과하는 상태까지만 커밋하고 한 일과 남은 일을 보고에 적은 뒤 `PARTIAL`로 끝낸다.

### 사전 점검 반영 (2026-12-16)

`.superpowers/sdd/02-extension-login/preflight.md`의 P1–P13을 이 계획에 넣은 자리다. 시험은 새로 만들지 않고 이미 있는 번호에 assert를 더했다. 그래서 작업별 시험 수와 누적 수, 최종 값 459는 그대로다.

| P | 바꾼 작업 | 한 줄 |
| --- | --- | --- |
| P1 | Task 4 시험 11, Task 6 시험 11 | 보낼 Slack 글을 `settle()` 뒤에 넣고 시작한다. Slack을 막는 틀린 구현이면 실패한다(변이로 확인하는 법을 적었다) |
| P2 | Task 8(`options.js` 한 줄), Task 10 | 자리가 없는 단계는 그리지도 세지도 않는다. Task 8 커밋 뒤에도 화면이 지금과 같다 |
| P3 | Task 9, 시험 7 | 실패 글에 어느 동작의 글인지(`from`)를 둔다. 로그아웃 실패 글이 상태 새로고침 뒤에도 남는다 |
| P4 | Task 5, 시험 9 | 시간 제한이 본문 읽기까지 덮는다. 멈춘 본문을 시험한다 |
| P5 | Global Constraints 9·14번, Task 3·4·11, 1단계 계획 | 1단계와 같은 폴더에서 함께 돈다. `git status`를 경로로 좁힌다 |
| P6 | "사람이 확인할 것" 8번, Task 11의 보고 글 | 2단계만으로는 서버를 꺼도 칩이 "연결 안 됨"이 되지 않는다 |
| P7 | Task 7 시험 7, Task 8의 화면 글자 | 토큰 교환이 500 이상이면 `SERVER_DOWN`. `LOGIN_FAILED` 글은 계정과 서버를 함께 확인하라고 적는다(사용자 확인 전) |
| P8 | Task 7, 시험 6 | 돌아온 주소를 `?`·`#` 앞까지 정확히 견준다 |
| P9 | Task 6(`revoke`)·시험 8·9, Task 7·시험 11 | 버리는 갱신 토큰을 `authLogout` 한 번으로 폐기한다. 기다리지 않고 다시 시도하지 않는다 |
| P10 | "사람이 확인할 것" 2번 | 새 host 권한이 더해진 뒤에도 익스텐션이 켜져 있는지 본다 |
| P11 | Task 7·8·9·10 | 글자를 세거나 찾는 낱말은 주석에도 쓰지 않는다 |
| P12 | Task 4 | `UNQUEUED_TYPES` 위의 주석을 사실에 맞게 고친다 |
| P13 | 작업 목록 | Task 8의 순서는 7 뒤다 |

### 이 계획이 정한 것과 근거 (Chrome API)

2026-12-16에 공식 문서를 읽고 정했다. 문서가 답하지 않은 것은 더 막는 쪽을 골랐고 "사람이 확인할 것"에 넣었다.

| 정한 것 | 근거 |
| --- | --- |
| `chrome.identity.launchWebAuthFlow`는 service worker(`sw/auth.js`)에서 부른다. 부르는 곳은 `launchFlow(url)` 함수 하나다. 설정 화면에서 부르는 대안은 지금 만들지 않는다(미룬 D2) | API 문서는 부를 수 있는 문맥을 적지 않았다: https://developer.chrome.com/docs/extensions/reference/api/identity · Chrome 116 안내가 "`identity.launchWebAuthFlow()` 같은 사용자 조작이 필요한 API에 extension service worker의 strong keepalive를 준다(5분을 넘겨도 된다)"고 적어 service worker에서 부르는 것을 전제한다: https://developer.chrome.com/blog/chrome-116-beta-whats-new-for-extensions · **Chrome for Testing 159에서는 된다**(2026-12-17. 사용자가 쓰는 Chrome은 사람이 확인할 것 4번) |
| 돌아올 주소는 `chrome.identity.getRedirectURL('auth')` = `https://<확장 ID>.chromiumapp.org/auth`. `interactive: true`만 준다 | 같은 API 문서: "Generates a redirect URL to be used in `launchWebAuthFlow`", 주소 모양 `https://<app-id>.chromiumapp.org/*`, 그 주소로 돌아오면 창이 닫히고 마지막 주소를 돌려준다. 서버 1단계 계획의 `EXT_REDIRECT_URIS`도 `…chromiumapp.org/auth`다 |
| 사용자가 로그인 창을 닫았을 때의 동작은 문서에 없다. **`launchWebAuthFlow`가 어떤 이유로든 reject 하면, 그리고 돌아온 주소를 읽을 수 없으면 모두 `LOGIN_FAILED`** 한 가지로 다루고 `auth`를 건드리지 않는다(오류 글자를 읽어 가르지 않는다) | 같은 API 문서에 취소·오류 글자가 적혀 있지 않다 |
| PKCE는 service worker의 `crypto.getRandomValues`와 `crypto.subtle.digest('SHA-256', …)`로 만든다 | `crypto`는 모든 worker에 있고(`WorkerGlobalScope.crypto`), `subtle`은 보안 컨텍스트에서 쓸 수 있다: https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/crypto , https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto · Chrome 문서에 extension service worker를 따로 적은 곳은 없다(사람이 확인할 것 3번의 로그인 한 바퀴가 이것도 확인한다) |
| 토큰 갱신 확인에 새 알람을 만들지 않는다. 이미 있는 1분 알람 `mbx-tick`(`periodInMinutes: 1`)에 `MBX.sw.onTick`으로 얹는다 | 최소 주기: lifecycle 문서는 "Chrome 120: Alarms can be set to a minimum period of 30 seconds", alarms 문서는 1초 미만은 지켜지지 않는다고 적었다. 1분은 어느 쪽보다 길다: https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle , https://developer.chrome.com/docs/extensions/reference/api/alarms |
| `host_permissions`의 서버 줄은 자리 표시 `https://inbound.invalid/*`다. 개발용 사본은 `http://localhost/*`로 바꾼다(포트를 적지 않는다) | match pattern 문서: scheme은 `http`·`https`, "For host permissions, the path is required but ignored", `http://localhost/*`는 "Matches any localhost port": https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns · 실재하지 않는 호스트(`.invalid`)를 적어도 로드되는지는 문서에 없다 [미확인](사람이 확인할 것 1번) |
| 서버 호출은 service worker의 `fetch`에 `credentials: 'omit'`, `redirect: 'error'`. 서버는 CORS 헤더를 달지 않는다 | "A script executing in an extension service worker … can talk to remote servers … as long as the extension requests host permissions", content script는 host 권한이 있어도 cross-origin이다: https://developer.chrome.com/docs/extensions/develop/concepts/network-requests |
| `identity` 권한은 설치 경고를 띄우지 않는다. `identity.email`은 경고("Know your email address")가 있으므로 넣지 않는다 | https://developer.chrome.com/docs/extensions/reference/permissions-list |
| 새 파일은 `background.js` 끝에서 파일마다 따로 `try { importScripts(f) } catch`로 읽는다(처음 실행되는 동안의 동기 호출이다) | "Use `importScripts()` as you would in a web service worker": https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/basics · 실패한 `importScripts`가 try/catch로 잡히는지는 Chrome 문서에 없다 [미확인](사람이 확인할 것 1번이 정상 로드를 확인한다) |
| `fetch()` 응답이 30초 넘게 안 오면 service worker가 끝난다. 그래서 서버 호출 한도는 10초(`SERVER_TIMEOUT_MS`), AI 읽기만 25초(`PARSE_TIMEOUT_MS`) | 위 lifecycle 문서 |

### 구조 문서와 다르게 정한 것

구조 문서가 스스로 어긋나거나 정하지 않은 곳이다. 작업 글이 이 표대로 적혀 있다.

| # | 구조 문서 | 이 계획 | 까닭 |
| --- | --- | --- | --- |
| A | 7-5: `lib/status.js`의 `HOST_ORIGINS`에 서버를 넣어 5곳 | `HOST_ORIGINS`는 4곳 그대로. 5곳은 새 함수 `siteOrigins()`가 돌려준다. 서버의 허용 여부는 `GET_SERVER_STATUS.permission`에서 온다 | `GET_STATUS`가 `HOST_ORIGINS`로 `permissions`를 만들고(`background.js` 581–583줄) `test/background.test.js` 374–377줄이 정확히 4개인지 견준다. 그 시험은 고칠 수 없고 구조 문서도 "`GET_STATUS`의 모양은 바꾸지 않는다"고 적었다 |
| B | 7-1: `swenv.js`에 더하는 가짜 목록 | 그 목록에 `atob`, `TextDecoder`, `fireAlarm`, `setLocal`, `overrideFiles`, `timers`, `ctx`, `calls`, `fakeJwt` 등을 더했다(Task 3) | 알람·파일 실패·시간 초과·토큰 표시를 시험할 방법이 없었다. 모두 더하기만 한다 |
| C | 8장: 2.3은 2.2에만 의존 | Task 4는 Task 1·2·3 뒤 | 끝에서 읽는 파일 목록에 `lib/serverconfig.js` 등이 들어간다. 새 `lib` 파일도 첫 줄의 `importScripts`가 아니라 끝의 try/catch 목록으로 읽는다 |
| D | 7-4: 로그인 실패의 code가 없다 | `LOGIN_FAILED`(창 닫음·취소·돌아온 주소 오류·코드 교환 거절). 코드 교환이 500 이상이면 `SERVER_DOWN`. 창을 열기 전에 서버가 답하지 않아도 `SERVER_DOWN` | 정해야 했다 |
| E | 7-2: `authStatus(auth, now)` | `now`는 받기만 하고 판정에 쓰지 않는다. 만료 시각이 지나도 `'in'`이다 | 4-2의 6번: `expired`로 바꾸는 곳은 갱신 거절 한 군데뿐이다 |
| F | 7-5 ②: `MBX.sw`의 `slackReady`, `liveInboxPaths`, `onTick`, `onHandled`는 이름만 있다 | `slackReady(): Promise<boolean>`, `liveInboxPaths(now): Promise<string[]>`, `onTick`의 함수는 `(now)`, `onHandled`의 함수는 `(type)`을 받는다(Task 4) | 3단계가 쓸 모양을 지금 정해야 한다 |
| G | 7-2: 배지는 `sw/auth.js`, 7-5 ⑥: `setActionBadge`는 `background.js` | 배지와 풍선말은 `background.js`가 그린다. `chrome.storage.onChanged`의 `auth`를 보고 따라간다. `sw/auth.js`는 `auth`를 저장하기만 한다 | 그리는 곳이 하나여야 Slack 쪽 값과 섞이지 않는다 |
| H | 7-4: `GET_SERVER_STATUS.lastFailCode` | `inboundState.lastFailAt > lastOkAt`일 때만 그 code, 아니면 `null` | 7-6은 성공해도 `lastFailCode`를 지우지 않는다. 그대로 내보내면 "지금 연결 안 됨"을 가릴 수 없다 |
| I | 7-2: `tools/make-dev-build.mjs`, `dist/extension-dev/` | 도구는 `extension/tools/make-dev-build.mjs`, 결과는 저장소 최상위 `dist/extension-dev/`(git 제외). 서버 host는 `http://localhost/*` | 표의 다른 경로가 모두 `extension/` 기준이다. 포트 없는 모양이 문서에 적힌 것이다 |
| J | 7-3: `inboundState` 등의 기본값이 없다 | Task 4에 적은 값 | 정해야 했다 |
| K | 목업: 메뉴 id `account`, 로그인 전에도 아이콘 "!" | 메뉴 id는 `'server'`, 아이콘 "!"는 `expired`일 때만(구조 문서 7-4, 9장 Q8). 서버 칩은 목업대로 로그인 전에도 빨강 "로그인 필요" | 구조 문서가 정한 곳은 구조 문서를, 정하지 않은 곳은 목업을 따랐다 |
| L | 목업 "현재 상태" 카드의 새 줄 셋(로그인, 마지막 서버 전송, 보내지 못한 인입) | 이 단계는 "로그인" 줄만. 나머지 둘과 "인입 기록"·"서버로 보내는 것" 카드, Slack·도움말 메뉴에 더해지는 글은 3단계(구조 문서 3.6) | 인입이 아직 없다 |

### 사람이 확인할 것

구현 세션은 하지 못한다. 11개 작업이 끝난 뒤 사람이 실제 Chrome(116 이상)으로 한다. 3–8번은 1단계의 서버 Task 12·13이 끝나 있어야 한다.

2026-12-17에 Chrome for Testing 159(headless)와 로컬 서버로 3–10번을 확인했다. 11번은 [권한 허용]의 허용 창만 남았고, 2번은 아래에 적은 만큼만 봤다. 사용자가 쓰는 Chrome과 실제 Meta 화면에서는 아직 보지 않았다.

1. `chrome://extensions` → 개발자 모드 → `extension/` 폴더를 그대로 불러온다. 오류 없이 로드되는지(자리 표시 host `https://inbound.invalid/*`, `identity` 권한), service worker 콘솔에 오류가 없는지, 설정 화면 시작하기의 사이트 액세스가 다섯 곳으로 보이는지.
2. 로그인하지 않은 채로 Slack 테스트 메시지, 말풍선 번역, 번역 전송, 빠른 메시지가 지금과 같은지. 아이콘에 "!"가 새로 붙지 않는지. 이미 깔려 있던 것을 새 버전으로 바꾼 뒤에도 익스텐션이 켜져 있는지: `host_permissions`의 주소를 더하거나 바꾸면 권한 경고 대상이 되고(https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions), 경고가 있는 새 권한은 사용자가 받아들일 때까지 익스텐션을 꺼 둔다(https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings). 꺼지면 Slack 알림도 멈춘다. 폴더를 새 판으로 바꾸고 `chrome://extensions`에서 새로고침한 경우는 확인됐다(Chrome for Testing 159): 켜진 채이고 늘어난 host도 바로 허용되며, 서버 주소를 바꿔도 같다. **새로고침 없이 Chrome을 다시 켠 경우는 시험 프로필이 남지 않아 확인하지 못했다**(D1의 12번).
3. `node extension/tools/make-dev-build.mjs` → `dist/extension-dev/`를 불러온다(원래 것은 끈다). `chrome://extensions`에서 ID를 읽어 `dashboard/.env.local`의 `EXT_REDIRECT_URIS=https://<ID>.chromiumapp.org/auth`에 넣고 `pnpm dev`. 설정 → 로그인·기록 → [Google로 로그인] → 로컬 개발용 로그인 칸 → 로그인됨, 이메일과 권한이 보이는지.
4. **3번에서 로그인 창이 service worker의 `launchWebAuthFlow` 호출로 실제로 뜨는지.** 안 뜨면 미룬 D2로 간다.
5. `http://localhost/*` host 권한으로 `http://localhost:3000`에 `fetch`가 되는지, `launchWebAuthFlow`가 `http://localhost:3000/…` 시작 주소를 여는지(3번이 성공하면 둘 다 된 것이다).
6. 로그인 창을 그냥 닫으면 "로그인을 끝내지 못했습니다…"가 보이고 버튼이 다시 눌리는지. 서버를 끈 채 [Google로 로그인]을 누르면 창 없이 "서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요."가 바로 보이는지, 서버가 연결만 받고 답하지 않으면 10초쯤 뒤 같은 글이 보이고 버튼이 다시 눌리는지. 로그인 창에서 1분 넘게, 그리고 5분 넘게 머문 뒤 끝내도 로그인되는지(service worker 수명).
7. 로컬 로그인 칸에 다른 도메인 이메일을 넣으면 "회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다."가 보이는지.
8. 갱신: service worker 콘솔에서 `chrome.storage.local.get('auth')`의 `expiresAt`을 2분 뒤로 고쳐 저장하고 1–2분 안에 새 값으로 바뀌는지. `refreshToken`을 엉뚱한 값으로 고치면 아이콘에 "!"와 풍선말 "Meta Inbox Helper · 로그인 필요"(Slack 오류도 있으면 뒤에 " · Slack 알림 확인 필요")가 붙고 설정 화면에 만료 안내가 보이는지. 다시 로그인하면 사라지는지. 서버를 끄면 만료로 바뀌지 않는지. **이때 서버 칩은 "로그인됨"으로 남는 것이 맞다.** 2단계만으로는 칩이 "연결 안 됨"이 되지 않는다. 그 판정이 읽는 `inboundState.lastFailCode`·`lastFailAt`을 쓰는 코드가 3단계에 생긴다(기획서 §4가 요구하는 "연결 안 됨"은 3단계가 끝난 뒤 확인한다).
9. [로그아웃] 뒤 로그인 전 화면으로 돌아가는지. 서버를 끈 채 로그아웃해도 3초 안에 끝나는지. 만료 화면의 [로그아웃]을 누르면 아이콘의 "!"가 사라지는지. 로그아웃한 뒤 키보드 focus가 화면 제목에 있는지.
10. 수신함 탭의 content script 콘솔에서 `chrome.storage.local.get('auth')`가 거절되는지(지금의 `TRUSTED_CONTEXTS` 설정). Chrome for Testing 159에서 확인됐다.
11. 확장 프로그램 세부정보에서 서버 주소의 사이트 액세스를 끄면 서버 칩이 "권한 필요"가 되고 [권한 허용]으로 되돌릴 수 있는지.
12. 설정 화면의 모양(배선은 Task 10의 시험 8이 보고, 모양을 보는 시험은 없다): 메뉴 "로그인·기록"의 위치와 아이콘, 서버 칩, 6단계 표시, 로그인 카드의 세 상태(로그인 전, 로그인됨, 만료), 좁은 창. 관리자의 권한 줄 "관리자 · 예약 등록·수정·상태 변경·매출 입력·예약 삭제"와 로그인 실패 글(`LOGIN_FAILED`·`SERVER_DOWN`·`PERMISSION_OFF`), 서버 칩 "확인 불가", 로그인 카드의 "로그인 기능을 불러오지 못했습니다…"와 "로그아웃하는 중…", 까닭을 모를 때의 "로그인하지 못했습니다. 다시 시도하세요.", 만료 카드의 [로그아웃], 서버 상태를 못 읽었을 때 6단계의 "로그인 상태를 확인하지 못했습니다.", 만료와 Slack 오류가 겹쳤을 때의 풍선말 "Meta Inbox Helper · 로그인 필요 · Slack 알림 확인 필요"는 목업에 없어 이 계획이 정했다. 글이 맞는지 본다. 특히 `LOGIN_FAILED`의 "로그인을 끝내지 못했습니다. 회사 Google 계정인지, 서버에 연결되는지 확인한 뒤 다시 시도하세요."는 **사용자가 아직 보지 않았다.**
13. 미룬 D1 전체(`key`, 실제 주소, Cognito의 `chromiumapp.org` 콜백, 두 번째 PC의 ID).

## 작업 목록

| Task | 내용 | 구조 문서 번호 | 먼저 끝나야 하는 Task | 새 시험 | 누적 통과 |
| --- | --- | --- | --- | --- | --- |
| 1 | `lib/serverconfig.js`, `lib/pkce.js` | 2.1 | 없음 | 14 | 337 |
| 2 | `lib/authstate.js`, `lib/kst.js` | 2.1 | 1 | 17 | 354 |
| 3 | `test/swenv.js`(가짜 `chrome` 환경)로 옮기고 가짜를 더함 | 2.2 | 2 | 10 | 364 |
| 4 | `background.js`의 이음매와 배선 시험 | 2.3 | 1, 2, 3 | 13 | 377 |
| 5 | `sw/server.js`(서버 호출 한 곳) | 2.4 | 4 | 15 | 392 |
| 6 | `sw/auth.js`: `refreshOnce()`와 1분 알람의 갱신 확인 | 2.4 | 5 | 12 | 404 |
| 7 | `sw/auth.js`: `AUTH_LOGIN`, `AUTH_LOGOUT`, `GET_SERVER_STATUS`, `lib/settings.js` 허용 목록 | 2.4 | 6 | 16 | 420 |
| 8 | `lib/status.js`(서버 칩, 6단계, 5곳), `options/helpers.js`, `options/options.js` 한 줄 | 2.5 | 1(순서는 7 뒤) | 13 | 433 |
| 9 | `options/server.js`(로그인 카드 조작) | 2.5 | 8 | 8 | 441 |
| 10 | `options/options.html`·`options.js`·`options.css`: 메뉴 "로그인·기록", 서버 칩, 6단계·5곳 | 2.5 | 7, 8, 9 | 9 | 450 |
| 11 | `manifest.json`, `tools/make-dev-build.mjs` | 2.6 | 1–10 | 9 | 459 |
| (미룸) D1, D2 | `key`·실제 주소·Cognito 확인, 설정 화면에서 로그인 창을 여는 대안 | 2.7 | 실제 주소, AWS, Google | | |

파일마다 만드는 작업은 하나다. 뒤 작업이 고치는 새 파일은 둘이다: `sw/auth.js`(6이 만들고 7이 더함), `background.js`의 `SW_EXTRA_FILES` 한 줄(4가 만들고 5·6이 자기 파일을 더함).

구조 문서 2.1–2.6의 파일과 만드는 Task: `lib/serverconfig.js`·`lib/pkce.js`(1), `lib/authstate.js`·`lib/kst.js`(2), `test/swenv.js`(3), `sw/server.js`(5), `sw/auth.js`(6), `options/server.js`(9), `tools/make-dev-build.mjs`(11). 고치는 기존 파일: `background.js`(4, 5, 6), `lib/settings.js`(7), `lib/status.js`·`options/helpers.js`(8), `options/options.js`(8이 한 줄, 나머지는 10), `options/options.html`·`options.css`(10), `manifest.json`(11).

### Task 1: 서버 설정 상수와 PKCE 함수 (구조 문서 2.1)

**목표.** 서버 주소가 사는 한 곳(`lib/serverconfig.js`)과 로그인에 쓰는 PKCE 순수 함수(`lib/pkce.js`)를 만든다. 아직 아무 데서도 읽지 않는다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/02-extension-login.md`의 `## Global Constraints` 절(줄 9–39). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/lib/serial.js`(11줄. 파일 모양의 본보기), `extension/lib/badge.js` 1–2줄(다른 `lib` 파일을 읽는 방식), `extension/test/settings.test.js` 1–12줄(시험 모양).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-2. 익스텐션" 1–4번(줄 281–284), "7-2. 새 파일" 표의 `lib/serverconfig.js`·`lib/pkce.js` 줄과 그 아래 "설정 상수가 사는 곳"(줄 492–494, 508).

**만들 파일**
- `extension/lib/serverconfig.js`, `extension/lib/pkce.js`, `extension/test/serverconfig.test.js`, `extension/test/pkce.test.js`

**인터페이스**

```js
// lib/serverconfig.js — root 에 다는 이름과 값
SERVER_BASE_URL = 'https://inbound.invalid'      // 자리 표시. 끝에 '/' 없음. 이 글자는 파일 전체에 딱 한 번만 나온다(주석에도 쓰지 않는다)
serverOriginPattern(baseUrl)                     // 'http://localhost:3000' → 'http://localhost/*'. 모양이 틀리면 null
SERVER_ORIGIN_PATTERN = serverOriginPattern(SERVER_BASE_URL)   // 'https://inbound.invalid/*'
SERVER_TIMEOUT_MS = 10000
PARSE_TIMEOUT_MS = 25000
LOGOUT_TIMEOUT_MS = 3000
AUTH_REDIRECT_PATH = 'auth'
SERVER_PATHS = { authToken: '/api/auth/extension/token', authRefresh: '/api/auth/extension/refresh',
                 authLogout: '/api/auth/extension/logout', me: '/api/me', health: '/api/health' }

// lib/pkce.js
base64url(bytes)                 // 숫자 배열·Uint8Array → base64url 글자('+'→'-', '/'→'_', '=' 없음). btoa 를 쓴다
makeVerifier(rand)               // rand(32) 가 돌려준 32바이트 → 43자. 길이가 32가 아니면 Error 를 던진다
challengeOf(verifier, sha256)    // Promise<string>. sha256(Uint8Array) → Promise<ArrayBuffer | Uint8Array>. 결과는 43자
buildStartUrl(base, p)           // p = { redirectUri, codeChallenge, state }
parseRedirect(url, state)        // { ok: true, code } | { ok: false, reason: 'bad_url' | 'state' | 'error' | 'no_code', error? }
```

**지킬 것**
1. `serverOriginPattern(baseUrl)`: `/^(https?):\/\/([^\/:?#]+)(?::\d+)?$/`에 맞을 때만 `'<scheme>://<호스트>/*'`(포트는 뺀다). 글자가 아니거나 경로·끝의 `/`가 있으면 `null`.
2. `makeVerifier`: 서버가 받는 모양은 verifier `/^[A-Za-z0-9._~-]{43,128}$/`, state `/^[A-Za-z0-9_-]{16,128}$/`다. 32바이트의 base64url(43자)은 둘 다에 맞는다. state도 이 함수를 한 번 더 불러 만든다(따로 함수를 두지 않는다).
3. `challengeOf`: verifier는 ASCII이므로 글자마다 `charCodeAt`으로 `Uint8Array`를 만들어 `sha256`에 넘기고, 결과를 `new Uint8Array(결과)`로 감싸 `base64url` 한다(`TextEncoder`를 쓰지 않는다). 서버가 받는 challenge는 `/^[A-Za-z0-9_-]{43}$/`다.
4. `buildStartUrl`: 정확히 `base + '/api/auth/extension/start?redirect_uri=' + encodeURIComponent(p.redirectUri) + '&code_challenge=' + encodeURIComponent(p.codeChallenge) + '&state=' + encodeURIComponent(p.state)`. 시작 경로는 이 파일에만 둔다.
5. `parseRedirect`: 차례대로 ① `url`이 글자가 아니거나 `new URL(url)`이 던지면 `bad_url` ② 쿼리의 `state`가 인자와 글자까지 같지 않으면 `state` ③ 쿼리에 `error`가 있으면 `{ ok: false, reason: 'error', error: 그 값 }` ④ `code`가 없거나 빈 글자면 `no_code` ⑤ `{ ok: true, code }`.
6. 두 파일은 서로를 읽지 않는다. `chrome`, `crypto`, `fetch`, `Date.now()`를 쓰지 않는다(`btoa`, `URL`, `encodeURIComponent`만 쓴다).

**먼저 쓸 시험**

`test/serverconfig.test.js`(`const C = require('../lib/serverconfig.js')`)
1. `C.SERVER_BASE_URL === 'https://inbound.invalid'`, `C.SERVER_ORIGIN_PATTERN === 'https://inbound.invalid/*'`.
2. `serverOriginPattern`: `'http://localhost:3000'` → `'http://localhost/*'` · `'https://a.example.com'` → `'https://a.example.com/*'` · `'https://a.example.com:8443'` → `'https://a.example.com/*'`.
3. `serverOriginPattern`에 `'https://a.example.com/'`, `'https://a.example.com/x'`, `'ftp://a.example.com'`, `'a.example.com'`, `''`, `undefined` → 각각 `null`.
4. `SERVER_TIMEOUT_MS === 10000`, `PARSE_TIMEOUT_MS === 25000`, `LOGOUT_TIMEOUT_MS === 3000`, `AUTH_REDIRECT_PATH === 'auth'`, `SERVER_PATHS`가 위 다섯 값과 `assert.deepEqual`.
5. `lib/serverconfig.js`의 소스 글자에 `https://inbound.invalid`가 정확히 1번 나온다(`fs.readFileSync` 뒤 `split`으로 센다. Task 11의 도구가 이것에 기댄다).

`test/pkce.test.js`(`const P = require('../lib/pkce.js')`, `const nodeCrypto = require('node:crypto')`)
6. `base64url([251, 255, 254]) === '-__-'` · `base64url([]) === ''` · `base64url([0]) === 'AA'` · `base64url(new Uint8Array([251, 255, 254])) === '-__-'`.
7. `makeVerifier((n) => new Uint8Array(n))`가 `'A'` 43개이고 `rand`가 받은 인자가 `32` · `makeVerifier((n) => new Uint8Array(n).fill(255))`가 `'_'` 42개 + `'8'`.
8. `makeVerifier((n) => nodeCrypto.randomBytes(n))`가 `/^[A-Za-z0-9_-]{43}$/`에 맞고, 두 번 부른 값이 다르다.
9. `makeVerifier(() => new Uint8Array(31))`과 `makeVerifier(() => 'x')` → 각각 던진다.
10. RFC 7636 부록 B: `await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', async (b) => nodeCrypto.createHash('sha256').update(Buffer.from(b)).digest())` === `'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'`.
11. `challengeOf('dBjf', sha)`에서 가짜 `sha`가 받은 값이 `Uint8Array`이고 `Array.from` 하면 `[100, 66, 106, 102]`. `sha`가 `new ArrayBuffer(32)`를 돌려주면 결과가 `'A'` 43개.
12. `buildStartUrl('https://inbound.invalid', { redirectUri: 'https://extid.chromiumapp.org/auth', codeChallenge: 'c-_1', state: 's-_2' })` === `'https://inbound.invalid/api/auth/extension/start?redirect_uri=https%3A%2F%2Fextid.chromiumapp.org%2Fauth&code_challenge=c-_1&state=s-_2'`.
13. `parseRedirect('https://extid.chromiumapp.org/auth?code=abc&state=S1', 'S1')` → `{ ok: true, code: 'abc' }` · `…?code=a%2Bb&state=S1` → `code === 'a+b'`.
14. `parseRedirect` 실패: `state=S2`(인자 `'S1'`) → `reason 'state'` · `state` 없음 → `'state'` · `?error=access_denied&state=S1` → `{ ok: false, reason: 'error', error: 'access_denied' }` · `?error=x&state=S2` → `'state'`(state를 먼저 본다) · `?state=S1` → `'no_code'` · `?code=&state=S1` → `'no_code'` · `'not a url'`, `undefined`, `123` → `'bad_url'`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/serverconfig.test.js extension/test/pkce.test.js` → 14 pass.
- `node --test extension/test/*.test.js` → 337 pass, 0 fail(323 + 14).

**범위 밖.** `background.js`·`manifest.json`·`options.html`에서 이 파일들을 읽게 하는 것(Task 4, 10, 11), 인입 한도 상수(3단계가 `serverconfig.js`에 더한다), 실제 서버 주소(미룬 D1).

**커밋**

```bash
git add extension/lib/serverconfig.js extension/lib/pkce.js extension/test/serverconfig.test.js extension/test/pkce.test.js
git commit -m "Add the server config and PKCE helpers for extension login"
```

### Task 2: 로그인 상태 함수와 KST 날짜 함수 (구조 문서 2.1)

**목표.** 저장된 `auth`를 읽고 고치는 순수 함수(`lib/authstate.js`)와 KST 날짜 함수(`lib/kst.js`)를 만든다. 아직 아무 데서도 읽지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/lib/serial.js`(파일 모양의 본보기).
- 구조 문서의 "4-2. 익스텐션" 5–6번(줄 285–286), "7-2. 새 파일" 표의 `lib/kst.js`·`lib/authstate.js` 줄(줄 493, 495), "7-3" 표의 `auth` 줄(줄 516).

**만들 파일**
- `extension/lib/authstate.js`, `extension/lib/kst.js`, `extension/test/authstate.test.js`, `extension/test/kst.test.js`

**인터페이스**

```js
// 저장 모양(chrome.storage.local 의 auth). 로그인한 적 없으면 { state: 'out' } 뿐이다
// { state: 'in' | 'expired', idToken, refreshToken, expiresAt(밀리초), email, name(글자 | null), role('counselor' | 'admin'), updatedAt(밀리초) }

// lib/authstate.js
REFRESH_BEFORE_MS = 300000
authStatus(auth, now)            // 'out' | 'in' | 'expired'
needsRefresh(auth, now)          // boolean
applyTokens(auth, res, now)      // res = { idToken, expiresIn(초), refreshToken? } → 새 auth 객체. 쓸 수 없으면 null
claimsForDisplay(idToken)        // { email: string, name: string | null, role: 'counselor' | 'admin' }. 표시용이고 검증이 아니다

// lib/kst.js (KST = UTC+9 고정)
kstDateOf(ms)                    // 'YYYY-MM-DD'
kstWallToMs(wall)                // 'YYYY-MM-DDTHH:mm' → 밀리초. 읽을 수 없으면 null
msToKstWall(ms)                  // 'YYYY-MM-DDTHH:mm'
kstMdHm(ms)                      // '12/15 09:12', '1/3 10:30'(월·일은 0을 채우지 않고 시·분은 두 자리)
kstHm(ms)                        // '09:12'
```

**지킬 것**
1. `authStatus`: `auth`가 객체가 아니면 `'out'`. `auth.state === 'expired'`면 `'expired'`. `auth.state === 'in'`이고 `idToken`·`refreshToken`이 빈 글자가 아닌 글자이며 `expiresAt`이 유한한 숫자면 `'in'`. 그 밖은 모두 `'out'`. **`now`는 판정에 쓰지 않는다**(만료 시각이 지났어도 `'in'`이다. `'expired'`는 서버가 갱신을 거절했을 때 service worker가 적는 값이다).
2. `needsRefresh`: `authStatus(auth, now) === 'in' && auth.expiresAt - now <= REFRESH_BEFORE_MS`.
3. `applyTokens`: `res`가 객체이고 `res.idToken`이 빈 글자가 아닌 글자이며 `res.expiresIn`이 0보다 큰 유한한 숫자(타입이 number)여야 한다. 갱신 토큰은 `res.refreshToken`이 빈 글자가 아닌 글자면 그것, 아니면 `auth.refreshToken`(서버는 회전이 켜져 있을 때만 새 것을 준다). 둘 다 없으면 `null`. 결과는 키가 이 순서인 새 객체다: `{ state: 'in', idToken, refreshToken, expiresAt: now + res.expiresIn * 1000, email, name, role, updatedAt: now }`. `email`·`name`·`role`은 `claimsForDisplay(res.idToken)`에서 온다. 인자를 바꾸지 않는다.
4. `claimsForDisplay`: `.`으로 나눠 정확히 세 토막일 때 가운데를 base64url → 바이트 → UTF-8 글자(`atob`, `Uint8Array`, `TextDecoder`) → `JSON.parse`. `email`은 글자면 그 값 아니면 `''`. `name`은 빈 글자가 아닌 글자면 그 값 아니면 `null`. `role`은 `cognito:groups`가 배열이고 `'admin'`이 들어 있으면 `'admin'`, 아니면 `'counselor'`. 어디서든 실패하면(토막 수, 디코딩, JSON, 객체 아님) `{ email: '', name: null, role: 'counselor' }`. 던지지 않는다.
5. `lib/kst.js`: `Intl`과 현지 시각 getter(`getHours` 등)를 쓰지 않는다. 9시간(32400000)을 더한 뒤 UTC getter만 쓴다. `ms`가 유한한 숫자가 아니면 네 글자 함수는 `''`를 돌려준다(던지지 않는다).
6. `kstWallToMs`: `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/`에 맞고, 시 0–23, 분 0–59, 실제로 있는 날짜(`2026-02-30`은 아니다)일 때만 숫자. 아니면 `null`.
7. 두 파일은 `chrome`, `fetch`, `Date.now()`, 인자 없는 `new Date()`를 쓰지 않는다.

**먼저 쓸 시험**

`test/authstate.test.js`(`const A = require('../lib/authstate.js')`. 시험 파일 안에 도우미 둘을 둔다: `jwt = (p) => 'h.' + Buffer.from(JSON.stringify(p), 'utf8').toString('base64url') + '.s'`, `IN = (o) => Object.assign({ state: 'in', idToken: 'i', refreshToken: 'r', expiresAt: 2000000, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 }, o)`. `NOW = 1000000`)
1. `authStatus`에 `undefined`, `null`, `'x'`, `{}`, `{ state: 'out' }`, `{ state: 'weird' }` → 각각 `'out'`.
2. `authStatus(IN(), NOW) === 'in'` · `authStatus(IN({ expiresAt: NOW - 1 }), NOW) === 'in'`(지났어도 in).
3. `authStatus`에 `IN({ idToken: '' })`, `IN({ refreshToken: undefined })`, `IN({ expiresAt: NaN })` → 각각 `'out'`.
4. `authStatus({ state: 'expired' }, NOW) === 'expired'` · `authStatus(IN({ state: 'expired', idToken: '', refreshToken: '' }), NOW) === 'expired'`.
5. `REFRESH_BEFORE_MS === 300000`. `needsRefresh(IN({ expiresAt: NOW + 300001 }), NOW) === false` · `NOW + 300000` → `true` · `NOW - 5` → `true` · `needsRefresh({ state: 'out' }, NOW) === false` · `needsRefresh({ state: 'expired' }, NOW) === false`.
6. `applyTokens({ state: 'out' }, { idToken: jwt({ email: 'b@clinicbridge.co.kr', name: '김상담', 'cognito:groups': ['admin'] }), refreshToken: 'r1', expiresIn: 3600 }, NOW)`가 `{ state: 'in', idToken: 그 토큰, refreshToken: 'r1', expiresAt: NOW + 3600000, email: 'b@clinicbridge.co.kr', name: '김상담', role: 'admin', updatedAt: NOW }`와 `deepStrictEqual`.
7. `applyTokens(IN({ refreshToken: 'old' }), { idToken: jwt({ email: 'a@x' }), expiresIn: 60 }, NOW).refreshToken === 'old'` · `res.refreshToken: 'new'`를 주면 `'new'` · 넣은 `auth` 객체가 바뀌지 않았다(부르기 전의 복사본과 `deepStrictEqual`).
8. `applyTokens`가 `null`: `res`가 `null` · `idToken` 없음 · `expiresIn`이 `0`, `-1`, `'3600'`, `NaN` · `auth`가 `{ state: 'out' }`인데 `res.refreshToken`이 없음.
9. `claimsForDisplay(jwt({ email: 'b@clinicbridge.co.kr', name: '김상담', 'cognito:groups': ['counselor', 'admin'] }))` → `{ email: 'b@clinicbridge.co.kr', name: '김상담', role: 'admin' }` · 그룹 없음 → `role 'counselor'` · `'cognito:groups': ['counselor']` → `'counselor'` · `'cognito:groups': 'admin'`(배열 아님) → `'counselor'` · `name` 없음 → `null`.
10. `claimsForDisplay`에 `''`, `'a.b'`, `'a.!!!.c'`, `'h.' + Buffer.from('not json').toString('base64url') + '.s'`, `jwt('x')`, `undefined` → 각각 `{ email: '', name: null, role: 'counselor' }`.

`test/kst.test.js`(`const K = require('../lib/kst.js')`, `at = (iso) => Date.parse(iso)`)
11. `kstDateOf(at('2026-12-15T14:59:00.000Z')) === '2026-12-15'` · `…T15:00:00.000Z` → `'2026-12-16'` · `…T15:01:00.000Z` → `'2026-12-16'`.
12. `kstDateOf(at('2026-12-31T15:00:00.000Z')) === '2027-01-01'` · `kstDateOf(at('2028-02-28T15:00:00.000Z')) === '2028-02-29'`.
13. `kstWallToMs('2026-12-16T14:00') === at('2026-12-16T05:00:00.000Z')` · `kstWallToMs('2026-12-16T00:30') === at('2026-12-15T15:30:00.000Z')`.
14. `kstWallToMs`에 `'2026-12-16T24:00'`, `'2026-12-16T10:60'`, `'2026-12-16 14:00'`, `'2026-12-16T14:00:00'`, `'2026-02-30T10:00'`, `''`, `undefined` → 각각 `null`.
15. `msToKstWall(at('2026-12-16T05:00:00.000Z')) === '2026-12-16T14:00'` · `['2026-01-01T00:00', '2026-12-31T23:59', '2028-02-29T12:30']`의 각 `w`에 대해 `msToKstWall(kstWallToMs(w)) === w`.
16. `kstMdHm(at('2026-12-15T00:12:00.000Z')) === '12/15 09:12'` · `kstMdHm(at('2026-01-03T01:30:00.000Z')) === '1/3 10:30'` · `kstHm(at('2026-12-15T00:12:00.000Z')) === '09:12'` · `kstHm(at('2026-12-15T15:05:00.000Z')) === '00:05'`.
17. `kstDateOf(NaN)`, `msToKstWall(undefined)`, `kstMdHm(Infinity)`, `kstHm('x')` → 각각 `''`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/authstate.test.js extension/test/kst.test.js` → 17 pass.
- `TZ=America/Los_Angeles node --test extension/test/kst.test.js` → 7 pass(시간대에 기대지 않는다는 확인).
- `node --test extension/test/*.test.js` → 354 pass, 0 fail(337 + 17).

**범위 밖.** 저장소 읽기·쓰기와 갱신 요청(Task 6), 이 파일들을 `background.js`에서 읽게 하는 것(Task 4), `lib/kst.js`를 화면에서 쓰는 것(3·4단계. 이 단계에서는 만들어 두기만 한다).

**커밋**

```bash
git add extension/lib/authstate.js extension/lib/kst.js extension/test/authstate.test.js extension/test/kst.test.js
git commit -m "Add the auth state and KST helpers for the extension"
```

### Task 3: service worker 시험 환경을 test/swenv.js로 옮기고 가짜를 더한다 (구조 문서 2.2)

**목표.** `test/background.test.js` 안의 가짜 `chrome` 환경(`makeEnv`)을 `test/swenv.js`로 옮겨 모든 배선 시험이 함께 쓰게 하고, 뒤 작업에 필요한 가짜를 더한다. 제품 코드는 건드리지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/test/background.test.js` 1–101줄(옮길 것과 남길 것), 193줄·231줄(설정 화면 sender의 모양), 308–311줄(대기열 항목의 모양).
- 구조 문서 "7-1. 모듈 방식"(줄 480–486).

**만들거나 고칠 파일**
- 만듦: `extension/test/swenv.js`(이름이 `.test.js`로 끝나지 않아 시험 글롭에 잡히지 않는다), `extension/test/swenv.test.js`
- 고침: `extension/test/background.test.js`

**옮기는 방법(정확히 이대로)**
1. `background.test.js`의 5–9줄(`const fs`, `const path`, `const vm`, `const EXT`, `const EXT_ID`)과 11–89줄(`function makeEnv(initial) { … }`)을 `swenv.js`로 **본문 그대로** 옮긴다.
2. `background.test.js`에서는 5–89줄(10줄의 빈 줄 포함)을 지우고 그 자리에 `const { makeEnv, EXT_ID } = require('./swenv.js');` 한 줄을 넣는다. 결과는 "옛 1–4줄 + 이 한 줄 + 옛 90–403줄"이고 319줄이다.
3. `swenv.js`에서 `makeEnv`를 `function makeEnv(initial, opts)`로 바꾸고 아래 "더하는 것"을 넣는다. 이미 있던 줄의 동작은 바꾸지 않는다(둘째 인자를 안 주면 지금과 똑같이 돈다).
4. 확인: `diff <(git show HEAD:extension/test/background.test.js | tail -n 314) <(tail -n 314 extension/test/background.test.js)`가 아무것도 내지 않는다. `git diff --numstat extension/test/background.test.js`가 `1	85`다.

**인터페이스** (`swenv.js`의 `module.exports`)

```js
makeEnv(initial, opts)   // opts = { routes?, overrideFiles?, timers? }
EXT_ID                   // 'extid' (그대로)
OPTIONS_SENDER           // { id: EXT_ID, url: 'chrome-extension://extid/options/options.html' }
fakeJwt(payload)         // 'eyJhbGciOiJub25lIn0.' + base64url(JSON.stringify(payload)) + '.sig' (서명 없는 표시용 토큰)
baseSettings(o)          // Object.assign({ slackEnabled: true, slackWebhookUrl: 'https://hooks.slack.com/services/T/B/X', assetId: 'A1', accountName: '', slackPreviewMaxLen: 100, slackMaskPhone: false }, o)
heartbeat(o)             // Object.assign({ type: 'HEARTBEAT', asset_id: 'A1', path: '/latest/inbox/wec' }, o)
badgeReport(asset, wec, initial)   // { type: 'BADGE_STATE', asset_id: asset, badges: { instagram_direct: 0, wec }, initial: !!initial, userActionRecent: false, at: Date.now() }
becomeOwner(env, tabId, asset)     // heartbeat({ ok: true, asset_id: asset || 'A1' })를 그 탭에서 보내고 ownerTabId 가 tabId 인지 assert
readySystemItem(id, text)          // { id, type: 'system', channel: '', count: 0, kind: 'new', manualHint: false, sender: null, preview: null, time: null, text, createdAt: Date.now(), status: 'ready', holdUntil: null, attempts: 0, nextTryAt: 0 }
```

`background.test.js`에 남아 있는 `SETTINGS`, `badge`, `hb`, `becomeOwner`(옛 91–101줄)는 그대로 둔다. 위의 넷은 새 시험 파일용으로 같은 것을 한 벌 더 두는 것이다.

`makeEnv`가 돌려주는 객체에 더하는 키(이미 있는 `store, writes, badgeTexts, fetches, urls, send, tabSender, settle, setSettings, setFetchStatus, setFetchJson, deny, session, optionsOpened`는 그대로)

| 키 | 뜻 |
| --- | --- |
| `ctx` | `vm` 컨텍스트 객체. `env.ctx.MBX`로 service worker 안의 값을 읽고 부른다 |
| `chrome` | 가짜 `chrome` 객체 |
| `calls` | `routes`에 맞은 `fetch` 호출 기록 `[{ url, method, headers, body, credentials, hasSignal }]`. `method`는 없으면 `'GET'`, `headers`는 `init.headers`의 복사본(없으면 `{}`), `body`는 `init.body`를 `JSON.parse` 한 것(없으면 `null`), `hasSignal`은 `!!init.signal` |
| `routes` | `opts.routes`로 받은 그 객체(없으면 `{}`). 시험이 도중에 `env.routes[앞부분] = fn`으로 바꿀 수 있다 |
| `titles` | `chrome.action.setTitle({ title })`로 받은 `title`의 배열 |
| `tabsCreated` | `chrome.tabs.create(props)`로 받은 `props`의 배열 |
| `authFlows` | `chrome.identity.launchWebAuthFlow(details)`로 받은 `details`의 배열 |
| `setAuthFlow(fn)` | 로그인 창 흉내를 정한다. `fn(details)`가 돌려준 값(또는 Promise)이 `launchWebAuthFlow`의 결과이고, 던지면 reject다 |
| `timers` | `opts.timers === true`일 때 `setTimeout`으로 걸린 것 `[{ id, fn, ms, cleared }]`. 켜지 않았으면 늘 빈 배열이다 |
| `runTimers(pred)` | `pred(timer)`가 참인 타이머(인자가 없으면 전부)를 목록에서 빼고, 그 가운데 지워지지 않은(`cleared`가 `false`인) 것만 건 순서대로 실행한다. 그 뒤 `settle()`을 기다린다. `clearTimeout`으로 지운 타이머는 `runTimers`가 뺄 때까지 `cleared: true`인 채로 목록에 남아 있다 |
| `fireAlarm(name)` | 알람 리스너를 `{ name: name || 'mbx-tick' }`으로 부르고 `settle()`을 기다린다 |
| `setLocal(patch)` | `chrome.storage.local.set(patch)` 뒤 `settle()`을 기다린다(변경 알림까지 돈다) |

**더하는 것(동작)**
1. `fetch`: 먼저 `routes`의 키 가운데 `url.indexOf(키) === 0`인 것 중 가장 긴 것을 찾는다. 있으면 `calls`에 기록하고 `await 핸들러(url, init)`의 결과 `r = { status, json, headers? }`로 응답을 만든다: `{ status, ok: status >= 200 && status < 300, headers: { get(name) }, json() }`. `headers.get`은 대소문자를 가리지 않고 없으면 `null`. `json()`은 `r.json`의 복사본을 주고, `r.json === undefined`면 `SyntaxError`로 reject 한다. 핸들러가 던지면 `fetch`가 그 오류로 reject 하고, `r`이 없거나 `r.status === 0`이면 `TypeError('Failed to fetch')`로 reject 한다. **`routes`에 맞은 호출은 `urls`·`fetches`에 넣지 않는다.** 맞는 키가 없으면 지금 있는 본문(`urls.push` … `setFetchStatus`·`setFetchJson` 한 벌)이 그대로 돈다.
2. `importScripts`: `opts.overrideFiles`에 그 경로의 키가 있으면, 값이 글자일 때 파일 대신 그 글자를 실행하고, 값이 `null`일 때 `new Error('missing ' + f)`를 던진다(파일이 없는 것을 흉내 낸다). 키가 없으면 지금처럼 파일을 읽는다. `background.js` 자체에는 적용하지 않는다.
3. `setTimeout`·`clearTimeout`: `opts.timers !== true`면 지금 그대로(`() => 0`, 아무것도 안 함). `true`면 `setTimeout(fn, ms)`가 `timers`에 넣고 1부터 올라가는 `id`를 돌려주며, `clearTimeout(id)`가 그 항목의 `cleared`를 `true`로 바꾼다.
4. `chrome.identity`: `getRedirectURL(path)` = `'https://' + EXT_ID + '.chromiumapp.org/' + (path || '')`. `launchWebAuthFlow(details)`는 `authFlows`에 넣고 `setAuthFlow`로 정한 함수를 부른다. 정하지 않았으면 `new Error('The user did not approve access.')`로 reject 한다.
5. `chrome.action.setTitle`, `chrome.tabs.create`(`Promise.resolve({ id: 1 })`를 돌려준다)를 더한다. `setBadgeText`, `tabs.onRemoved`는 그대로다.
6. 컨텍스트의 전역: `crypto`를 `{ randomUUID: 지금 것 그대로, getRandomValues: (a) => webcrypto.getRandomValues(a), subtle: { digest: (alg, data) => webcrypto.subtle.digest(alg, data) } }`로 바꾸고(`const { webcrypto } = require('node:crypto')`), `TextEncoder`, `TextDecoder`, `btoa`, `atob`, `URLSearchParams`를 더한다.

**지킬 것**
1. `extension/` 아래의 제품 코드(`background.js`, `lib/`, `content/`, `options/`, `manifest.json`)를 고치지 않는다.
2. `background.test.js`의 `test(...)` 블록과 91줄 뒤의 도우미는 한 글자도 바꾸지 않는다. 기존 323건이 그대로 통과한다.
3. `swenv.test.js`는 뒤 작업이 `background.js`를 고친 뒤에도 통과해야 한다. 그래서 `titles`·`calls`·`timers`가 "비어 있다"는 식으로 견주지 말고, 자기가 넣은 값이 들어갔는지만 본다.

**먼저 쓸 시험** (`test/swenv.test.js`. `const { makeEnv, EXT_ID, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat, becomeOwner, readySystemItem } = require('./swenv.js')`. 모든 시험은 `makeEnv` 뒤 `await env.settle()`부터 한다. `P = 'https://inbound.invalid'`)
1. `makeEnv({ settings: baseSettings() })`(둘째 인자 없음) → `await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER)`의 `assetId === 'A1'`이고 `webhookSet === true`. `env.ctx.MBX.HOLD_MS === 5000`.
2. `routes: { [P + '/api/']: () => ({ status: 200, json: { a: 1 } }), [P + '/api/x']: (url, init) => ({ status: 201, json: { u: url, m: init.method }, headers: { 'Retry-After': '7' } }) }` → `await env.ctx.fetch(P + '/api/x?q=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"k":2}', credentials: 'omit', signal: new AbortController().signal })`의 `status === 201`, `ok === true`, `headers.get('retry-after') === '7'`, `headers.get('x') === null`, `await res.json()`이 `{ u: P + '/api/x?q=1', m: 'POST' }`. `env.calls`의 마지막이 `{ url: P + '/api/x?q=1', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: { k: 2 }, credentials: 'omit', hasSignal: true }`. `env.urls`와 `env.fetches`의 길이가 부르기 전과 같다.
3. 같은 환경에서 `await env.ctx.fetch('https://hooks.slack.com/services/T/B/X', { method: 'POST', body: '{"text":"t"}' })` → `status === 200`, `env.urls`의 마지막이 그 주소, `env.fetches`의 마지막이 `{ text: 't' }`, `env.calls`의 길이는 그대로. `env.setFetchStatus(0)` 뒤 같은 호출은 `TypeError`로 reject.
4. 핸들러 넷: `() => { throw new Error('boom') }` → `fetch`가 `/boom/`으로 reject · `() => ({ status: 0 })` → `TypeError` reject · `async () => ({ status: 204 })` → `status === 204`, `ok === true`, `res.json()`이 reject · `() => ({ status: 500, json: { error: { code: 'INTERNAL' } } })` → `ok === false`이고 `json()`이 그 객체.
5. `env.chrome.identity.getRedirectURL('auth') === 'https://extid.chromiumapp.org/auth'` · `getRedirectURL() === 'https://extid.chromiumapp.org/'` · `launchWebAuthFlow({ url: 'u', interactive: true })`가 `/did not approve/`로 reject 하고 `env.authFlows`의 마지막이 `{ url: 'u', interactive: true }` · `env.setAuthFlow((d) => d.url + '#back')` 뒤에는 `'u#back'`으로 resolve · `env.setAuthFlow(() => { throw new Error('closed') })` 뒤에는 `/closed/`로 reject.
6. `env.chrome.action.setTitle({ title: 'x' })` 뒤 `env.titles[env.titles.length - 1] === 'x'` · `await env.chrome.tabs.create({ url: 'u' })` 뒤 `env.tabsCreated`의 마지막이 `{ url: 'u' }`.
7. `require('vm').runInContext`로 `env.ctx` 안에서 다음을 돌린다: 32바이트 `Uint8Array`에 `crypto.getRandomValues`, 글자 `'abc'`의 바이트로 `crypto.subtle.digest('SHA-256', …)` → 밖에서 받은 결과의 16진 글자가 `require('node:crypto').createHash('sha256').update('abc').digest('hex')`와 같다. 컨텍스트 안의 `typeof TextEncoder`, `TextDecoder`, `btoa`, `atob`, `URLSearchParams`가 모두 `'function'`이고 `crypto.randomUUID()`가 `'id-'`로 시작한다.
8. `makeEnv({}, { overrideFiles: { 'lib/deepl.js': 'self.MBX.__mark = 7;' } })` → `env.ctx.MBX.__mark === 7`. `assert.throws(() => makeEnv({}, { overrideFiles: { 'lib/owner.js': null } }), /missing lib\/owner\.js/)`.
9. 둘째 인자 없이: `env.ctx.setTimeout(() => {}, 5) === 0`이고 `env.timers.length === 0`. `{ timers: true }`로: 컨텍스트에서 `a = setTimeout(fa, 10)`, `b = setTimeout(fb, 20)`, `clearTimeout(a)` 뒤 `await env.runTimers((t) => t.ms <= 20)` → `fb`만 한 번 불렸고, 그 둘이 `env.timers`에 남아 있지 않다.
10. `makeEnv({ settings: baseSettings() })`: `env.writes.length = 0` 뒤 `await env.fireAlarm()` → `env.writes`에 `'watcherState'`가 든 쓰기가 있다 · `await env.fireAlarm('other')`는 쓰기를 더하지 않는다 · `await env.setLocal({ uiPrefs: { sidebarOpen: true } })` 뒤 `env.store().uiPrefs.sidebarOpen === true` · `await becomeOwner(env, 5)`가 던지지 않는다 · `JSON.parse(Buffer.from(fakeJwt({ email: '김@x' }).split('.')[1], 'base64url').toString('utf8'))`이 `{ email: '김@x' }` · `readySystemItem('q1', 'x').status === 'ready'`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- 고치기 전에 `node --test extension/test/background.test.js`의 통과 수를 적어 두고, 옮긴 뒤 같은 수인지 본다.
- "옮기는 방법" 4번의 두 명령.
- `node --test extension/test/swenv.test.js` → 10 pass.
- `node --test extension/test/*.test.js` → 364 pass, 0 fail(354 + 10).
- `git status --short extension/`에 `extension/test/` 밖의 변경이 없다.

**범위 밖.** `background.js`를 고치는 것(Task 4), `sw/` 파일(Task 5–7). 이 파일에 가짜를 더 넣어야 하는 뒤 작업은 같은 규칙(더하기만, 인자를 안 주면 그대로)으로 더한다.

**커밋**

```bash
git add extension/test/swenv.js extension/test/swenv.test.js extension/test/background.test.js
git commit -m "Move the service worker test environment into a shared helper"
```

### Task 4: background.js의 이음매와 배선 시험 (구조 문서 2.3)

**목표.** `background.js`에 뒤 작업이 끼어들 자리만 만든다: 새 저장소 열쇠의 기본값, `MBX.sw`, 끝에서 새 파일을 따로따로 읽기, 메시지·알람 뒤의 hook, 로그인 만료를 얹은 아이콘 배지와 풍선말, 허용 목록 두 줄. Slack 경로의 동작은 바뀌지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/background.js`의 다음 범위만(파일 전체를 읽지 않는다): 1–35줄(`importScripts`, `UNQUEUED_TYPES`, `handlers`, `defaultState`), 58–83줄(`loadState`, `saveState`, `ensureDefaults`), 115–122줄(`OPTIONS_SECTIONS`), 189–207줄(메시지 라우터), 209–234줄(`ports`, `targetOf`, `readFullSettings`, `readTabs`), 274–306줄(`recomputeOwner`. "살아 있는 탭"의 기준), 368–401줄(`storage.onChanged`), 607–625줄(`setActionBadge`, `markNotConfigured`), 836–876줄(`releaseAndFlush`, 알람, 시작 시 처리).
- `extension/test/swenv.js`의 `module.exports`와 `makeEnv`가 돌려주는 객체(Task 3이 만들었다).
- 구조 문서 "7-3"(줄 512–521), "7-5"의 `background.js` 줄과 직렬 큐 규칙(줄 552, 560–564).

**만들거나 고칠 파일**
- 고침: `extension/background.js`
- 만듦: `extension/test/sw-seams.test.js`

**인터페이스**

```js
// ① defaultState() 에 더하는 열쇠와 기본값(statusInfo 뒤에)
auth: { state: 'out' },
inboundQueue: [],
inboundState: { attempts: 0, nextTryAt: 0, lastOkAt: 0, lastFailAt: 0, lastFailCode: null, sentNamed: 0, sentUnnamed: 0,
                dropped: 0, rejected: 0, clockSkewMs: 0, seen: { date: '', keys: [] }, lastBeatAt: 0, lastBeatOkAt: 0 },
inboundLedger: { entries: [], pending: [] },
priceCache: { items: [], fetchedAt: 0 },
uiPrefs: { sidebarOpen: false }

// ② 파일 맨 끝(지금 마지막 줄 `releaseAndFlush();` 뒤)
MBX.sw = { handlers, runSerial, loadState, saveState, readFullSettings, slackReady, liveInboxPaths, onTick: [], onHandled: [] };
const SW_EXTRA_FILES = ['lib/serverconfig.js', 'lib/kst.js', 'lib/pkce.js', 'lib/authstate.js'];   // 한 줄 배열 리터럴로 쓴다(Task 11의 시험이 이 줄을 읽는다)
// 파일마다 따로: try { importScripts(f); } catch (e) { console.debug('extra script failed', f); }

slackReady()            // Promise<boolean>. MBX.slackConfigState(await readFullSettings()) === 'ok'
liveInboxPaths(now)     // Promise<string[]>. 알림 대상 계정의 살아 있는 수신함 탭 경로(중복 없이)
MBX.sw.onHandled        // 함수 배열. 메시지 하나를 처리하고 응답을 보낸 뒤 fn(type) 으로 부른다
MBX.sw.onTick           // 함수 배열. 1분 알람(mbx-tick)마다 fn(Date.now()) 으로 부른다

// ⑥ 배지
const TITLE_DEFAULT = 'Meta Inbox Helper';
const TITLE_LOGIN = 'Meta Inbox Helper · 로그인 필요';

// ⑦
UNQUEUED_TYPES  = ['TRANSLATE', 'CHECK_DEEPL_KEY', 'SEND_TEST_SLACK', 'AUTH_LOGIN', 'AUTH_LOGOUT']
OPTIONS_SECTIONS = ['start', 'slack', 'translate', 'quick', 'server', 'help']
```

**지킬 것**
1. **바꾸지 않는 것**: `routeInQueue`, `onBadgeEvent`, `onListCandidate`, `enqueue`, `flushPass`, `flushQueue`, `releaseAndFlush`, `compareBadges`, `handlers.LIST_CANDIDATE`의 본문(구조 문서 7-5의 ③ ④는 3단계가 한다). `lib/`의 기존 파일. 첫 줄의 `importScripts(…)`.
2. **hook(⑤)**. 함수 하나를 더한다: `runHooks(name, arg)` — `MBX.sw && MBX.sw[name]`이 배열이면 복사본을 돌며 함수마다 `try { Promise.resolve(fn(arg)).catch(function () { … }); } catch (e) { … }`로 부른다. 기다리지 않고, 던지거나 reject 해도 삼키며, 아무것도 돌려주지 않는다.
   - 메시지 라우터(189–207줄)의 `.then(releaseAndFlush)`를 `.then(function () { const p = releaseAndFlush(); runHooks('onHandled', type); return p; })`로 바꾼다. `REJECTED`로 끝난 메시지(위쪽의 `return false`)는 여기 오지 않는다.
   - 알람 리스너(858–863줄)의 `.then(releaseAndFlush)`를 `.then(function () { const p = releaseAndFlush(); runHooks('onTick', Date.now()); return p; })`로 바꾼다.
   - 즉 hook은 직렬 큐 밖에서, `releaseAndFlush`를 부른 바로 뒤에 그 끝을 기다리지 않고 불린다. hook이 끝나지 않아도 Slack 전송은 밀리지 않는다.
3. **배지(⑥)**. 모듈 변수 셋: `slackBadge = ''`(Slack 쪽이 마지막으로 원한 값), `authExpired = false`, `shownTitle = null`.
   - `setActionBadge(text)`는 `slackBadge = text`로 적고 `paintBadge()`를 부른다. 부르는 곳들은 고치지 않는다.
   - `paintBadge()`: `chrome.action.setBadgeText({ text: slackBadge || (authExpired ? '!' : '') })`를 try/catch 안에서 부른다. 이어서 `title`(만료가 아니면 `TITLE_DEFAULT`, 만료이고 `slackBadge`가 비었으면 `TITLE_LOGIN`, 둘이 겹치면 `TITLE_LOGIN_AND_SLACK` = `'Meta Inbox Helper · 로그인 필요 · Slack 알림 확인 필요'`)이 `shownTitle`과 다를 때만 `shownTitle = title`로 적고 `chrome.action.setTitle({ title })`을 **따로** try/catch 안에서 부른다.
   - `setAuthExpired(v)`: `authExpired`와 같으면 아무것도 하지 않는다. 다르면 적고 `paintBadge()`.
   - 시작 시 처리(865–875줄의 `runSerial` 블록): 읽는 열쇠에 `'auth'`를 더하고, `setActionBadge(lastError ? '!' : '')`를 부르기 **바로 앞**에 `authExpired = !!(st.auth && st.auth.state === 'expired');`를 넣는다. 그래서 service worker가 뜰 때마다 `setBadgeText` 한 번, `setTitle` 한 번이 나간다.
   - 새 리스너 하나(기존 `storage.onChanged` 리스너 368–401줄은 건드리지 않고 그 뒤에 따로 단다): `area === 'local' && changes.auth`일 때 `setAuthExpired(!!(changes.auth.newValue && changes.auth.newValue.state === 'expired'))`.
   - 결과: `auth.state`가 `expired`가 아닌 동안 `setBadgeText`로 나가는 값의 순서는 지금과 완전히 같다.
4. **`MBX.sw`와 파일 읽기(②)**. `MBX.sw`를 만든 **뒤에** `SW_EXTRA_FILES`를 순서대로 읽는다. 한 파일이 없거나 던져도 다음 파일을 읽고, service worker는 끝까지 뜬다. `handlers`는 라우터가 쓰는 바로 그 객체다(복사본이 아니다).
5. `liveInboxPaths(now)`: `settings`와 `tabsSeen`을 읽는다. 대상 계정(`targetOf`)이 비면 `[]`. `readTabs(tabsSeen)` 가운데 `assetId`가 대상 계정과 같고, `path`가 `/latest/inbox`로 시작하고, 살아 있는 것(`ports`에 그 `tabId`가 있거나 `now - lastSeen <= MBX.OWNER_TIMEOUT_MS`)의 `path`를 중복 없이 돌려준다. 저장하지 않는다. `slackReady`와 함께 `readFullSettings` 근처에 둔다.
6. `defaultState()`에 더한 열쇠는 `ensureDefaults`가 없는 것만 채운다(이미 있는 값은 덮어쓰지 않는다. 지금 코드가 그렇게 돈다).
7. `UNQUEUED_TYPES`에 넣은 `AUTH_LOGIN`·`AUTH_LOGOUT`은 핸들러와 허용 목록이 아직 없어 `REJECTED`다(Task 7이 만든다). 바로 위 주석의 첫 줄("저장소를 읽고 쓰지 않고 …")은 이제 틀리므로 이 줄로 바꾼다: `// 직렬 큐를 거치지 않는 핸들러. 오래 걸리는 외부 호출을 하는 것에 한해 쓴다. 저장소에 쓸 때는 runSerial 안에서만 짧게 쓴다.` 둘째 줄("sender 검사와 …")은 그대로 둔다.

**먼저 쓸 시험** (`test/sw-seams.test.js`. `swenv.js`에서 `makeEnv, OPTIONS_SENDER, baseSettings, heartbeat, badgeReport, becomeOwner, readySystemItem`을 가져온다. 모든 시험은 `makeEnv` 뒤 `await env.settle()`부터 한다. `EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 }`, `OFF = baseSettings({ slackEnabled: false, slackWebhookUrl: '' })`)
1. `makeEnv({})` → `env.store().auth`가 `{ state: 'out' }`, `inboundQueue`가 `[]`, `inboundState`·`inboundLedger`·`priceCache`·`uiPrefs`가 위 "인터페이스 ①"의 값과 `deepEqual`. `makeEnv({ auth: EXPIRED, uiPrefs: { sidebarOpen: true } })` → 두 값이 그대로다.
2. 로그인한 적 없는 상태: `makeEnv({ settings: baseSettings({ slackWebhookUrl: '' }) })` → `becomeOwner(env, 5)`, `badgeReport('A1', 0, true)`, `badgeReport('A1', 1)`을 탭 5에서 보낸 뒤 `env.badgeTexts`에 `'!'`가 있고 `env.store().lastError.code === 'NOT_CONFIGURED'`. `env.setSettings({ slackEnabled: false })` 뒤 `env.badgeTexts`의 마지막이 `''`. 끝까지 `env.titles`가 `['Meta Inbox Helper']`와 `deepEqual`이고 `env.calls.length === 0`이며 `env.urls`가 모두 `https://hooks.slack.com/`으로 시작한다.
3. `makeEnv({ settings: OFF, auth: EXPIRED })` → `env.badgeTexts`의 마지막이 `'!'`, `env.titles`의 마지막이 `'Meta Inbox Helper · 로그인 필요'`, `env.store().lastError`는 없거나 `null`.
4. `makeEnv({ settings: OFF, auth: EXPIRED })` → `env.setLocal({ auth: { state: 'out' } })` 뒤 배지의 마지막 `''`, 풍선말의 마지막 `'Meta Inbox Helper'`. 다시 `env.setLocal({ auth: EXPIRED })` 뒤 `'!'`와 `'Meta Inbox Helper · 로그인 필요'`.
5. Slack 오류와 만료가 함께: `makeEnv({ settings: baseSettings({ slackWebhookUrl: '' }), auth: EXPIRED })` → 2번처럼 `NOT_CONFIGURED`를 만든다 → 풍선말이 둘 다 적은 글이다(`auth`가 `out`인 동안에는 배지 `'!'`, 풍선말은 기본 글) → `env.setSettings({ slackEnabled: false })` 뒤 `lastError === null`인데 배지의 마지막은 여전히 `'!'` → `env.setLocal({ auth: { state: 'out' } })` 뒤 `''`.
6. 풍선말은 바뀔 때만 나간다: 5번과 같은 흐름에서 `env.titles`가 끝까지 `['Meta Inbox Helper · 로그인 필요', 'Meta Inbox Helper · 로그인 필요 · Slack 알림 확인 필요', 'Meta Inbox Helper · 로그인 필요', 'Meta Inbox Helper']`와 `deepEqual`.
7. `await env.send({ type: 'OPEN_OPTIONS', section: 'server' }, env.tabSender(1))` 뒤 `env.session().pendingOptionsSection === 'server'` · `section: 'account'`는 `'start'`.
8. `sw = env.ctx.MBX.sw`: `handlers`가 객체이고 `runSerial`, `loadState`, `saveState`, `readFullSettings`, `slackReady`, `liveInboxPaths`가 함수이며 `onTick`, `onHandled`가 배열이다. `sw.handlers.GET_QUICK_REPLIES = async () => ({ ok: true, marker: 1 })`로 바꾼 뒤 `env.send({ type: 'GET_QUICK_REPLIES' }, OPTIONS_SENDER)`의 `marker === 1`(라우터와 같은 객체).
9. `onHandled`: `seen = []`, `sw.onHandled.push((t) => { seen.push(t); })` → `GET_STATUS`를 설정 화면 sender로 보내면 `seen`이 `['GET_STATUS']` · 이어서 `{ type: 'SEND_TEST_SLACK' }`을 `env.tabSender(1)`로 보내면(허용 안 됨, `REJECTED`) 길이 그대로 · `sw.handlers.GET_STATUS = async () => { throw new Error('x'); }` 뒤 보내면 응답이 `{ ok: false, code: 'INTERNAL' }`이고 `seen`의 길이가 2.
10. `onTick`: `ticks = []`, `sw.onTick.push((n) => { ticks.push(n); })` → `await env.fireAlarm()` 뒤 `ticks.length === 1`이고 `typeof ticks[0] === 'number'` · `await env.fireAlarm('other')` 뒤에도 1.
11. hook이 망가져도 Slack은 그대로 나간다. 메시지와 알람을 **각각 새 환경에서** 한 번씩 본다. 두 환경 모두: `makeEnv({ settings: baseSettings() })`(**처음 상태에 `slackQueue`를 넣지 않는다.** 넣으면 `background.js`가 시작하면서 `settle()` 안에 이미 보내 버려, hook과 상관없이 통과하는 빈 검사가 된다) → `settle()` 뒤 `onHandled`와 `onTick` 각각에 세 함수(`() => { throw new Error('a'); }`, `() => Promise.reject(new Error('b'))`, `() => new Promise(() => {})`)를 넣는다 → `await env.setLocal({ slackQueue: [readySystemItem('q1', 'x')] })` → 이때 `env.fetches.length === 0`(보낼 글이 아직 남아 있다) → 첫째 환경은 `GET_STATUS`를 설정 화면 sender로 보내 응답에 `queueLength`가 있고, 둘째 환경은 `await env.fireAlarm()`이 던지지 않는다 → 두 환경 모두 `env.fetches.length === 1`이고 `env.store().slackQueue`가 `[]`와 `deepEqual`.
12. 끝에서 읽는 파일이 실패해도 뜬다: `makeEnv({ settings: baseSettings() }, { overrideFiles: { 'lib/serverconfig.js': 'throw new Error("boom")', 'lib/kst.js': null } })` → `env.ctx.MBX.SERVER_BASE_URL === undefined`, `typeof env.ctx.MBX.kstDateOf === 'undefined'`, `typeof env.ctx.MBX.makeVerifier === 'function'`, `typeof env.ctx.MBX.authStatus === 'function'`(뒤의 파일은 읽혔다), `GET_STATUS`의 `assetId === 'A1'`. 덮어쓰지 않은 `makeEnv({})`에서는 `env.ctx.MBX.SERVER_BASE_URL === 'https://inbound.invalid'`.
13. `slackReady`·`liveInboxPaths`: `makeEnv({ settings: baseSettings() })` → `await sw.slackReady() === true` · `becomeOwner(env, 5)` · `heartbeat({ ok: true, asset_id: 'B2', path: '/latest/inbox/instagram_direct' })`를 탭 6에서, `heartbeat({ ok: true, path: '/latest/inbox/all' })`을 탭 7에서, `heartbeat({ ok: true, path: '/latest/settings' })`를 탭 8에서 보낸다 → `(await sw.liveInboxPaths(Date.now())).slice().sort()`가 `['/latest/inbox/all', '/latest/inbox/wec']` · `await sw.liveInboxPaths(Date.now() + 91000)`이 `[]` · `env.setSettings({ slackWebhookUrl: '' })` 뒤 `slackReady()`가 `false` · `env.setSettings({ assetId: '' })` 뒤 `liveInboxPaths(Date.now())`가 `[]`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/sw-seams.test.js` → 13 pass.
- `node --test extension/test/background.test.js` → Task 3 때와 같은 수가 통과한다(이 파일은 고치지 않는다).
- `node --test extension/test/*.test.js` → 377 pass, 0 fail(364 + 13).
- `git status --short extension/`에 `extension/background.js`와 새 시험 파일만 있다.
- **시험 11이 빈 검사가 아닌지 변이로 확인하고 결과를 보고에 적는다.** "Slack을 막는 틀린 구현"을 잠깐 넣는다: 라우터의 `.then(…)`을 `onHandled` 함수들이 모두 끝나기를 `Promise.all`로 기다린 뒤에야 `releaseAndFlush()`를 부르게 바꾼다 → 시험 11이 실패해야 한다(끝나지 않는 hook 때문에 `fetches`가 0이다). 되돌린 뒤 알람의 `.then(…)`도 `onTick`으로 똑같이 해 본다. 통과하면 시험이 틀린 것이니 시험을 고친다. 2026-12-16에 저장소 밖 시제품으로 둘 다 실패하는 것을 확인했다. 되돌릴 때는 저장소 밖에 미리 떠 둔 복사본을 쓴다(`git checkout`·`git restore`는 아직 커밋하지 않은 자기 변경까지 지운다).

**범위 밖.** `sw/` 파일과 `fetch`(Task 5–7), `handlers.LIST_CANDIDATE`·`compareBadges`에 넣는 인입 두 줄(구조 문서 7-5의 ③ ④, 3단계), 설정 화면(Task 8–10), `manifest.json`(Task 11. `chrome.action.setTitle`은 지금 있는 `action` 키로 된다).

**커밋**

```bash
git add extension/background.js extension/test/sw-seams.test.js
git commit -m "Add service worker seams for server modules and a login badge"
```

### Task 5: sw/server.js, 서버 호출 한 곳 (구조 문서 2.4)

**목표.** service worker가 서버를 부르는 단 하나의 길 `MBX.sw.server`를 만든다: 토큰 붙이기, 시간 제한, 오류를 `{ ok: false, code }`로 바꾸기, 401이면 갱신 뒤 한 번 다시 보내기. 아직 아무도 부르지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/background.js`에서(줄 번호가 밀렸으니 이름으로 찾는다. 파일 전체를 읽지 않는다): 파일 끝의 `MBX.sw = {` 줄부터 끝까지(`SW_EXTRA_FILES`와 그 파일들을 읽는 반복문), 함수 `loadState`·`saveState`(각 3줄), 함수 `hasAccess`(권한을 확인할 수 없으면 허용으로 보는 규칙), 함수 `postSlack` 안의 `AbortController`·`setTimeout`·`clearTimeout` 쓰는 모양(`const ctrl = new AbortController();`를 찾는다. 이 함수는 본문을 읽지 않으므로 `clearTimeout`이 덮는 범위는 베끼지 말고 아래 "지킬 것" 3번을 따른다).
- `extension/lib/serverconfig.js`, `extension/lib/authstate.js`(둘 다 짧다. 전체), `extension/lib/status.js`의 `PERMISSION_OFF` 한 줄.
- `extension/test/swenv.js`의 `module.exports`와 `makeEnv`가 돌려주는 객체, `fetch`의 `routes` 처리.
- 구조 문서 "7-2" 표의 `sw/server.js` 줄(줄 500), "7-4"의 첫 문단(줄 525. 오류를 가르는 순서), "7-5"의 직렬 큐 규칙(줄 560–564).

**만들거나 고칠 파일**
- 만듦: `extension/sw/server.js`, `extension/test/sw-server.test.js`
- 고침: `extension/background.js` — `const SW_EXTRA_FILES = [...]` 한 줄의 배열 끝에 `'sw/server.js'`를 더하는 것뿐(한 줄 배열 리터럴을 지킨다)

**인터페이스**

```js
// sw/server.js 가 다는 것
MBX.sw.server = { raw, request };

raw(req)       // 토큰을 스스로 붙이지 않는다. 로그인 경로(/api/auth/extension/*)가 쓴다
request(req)   // 저장된 idToken 을 붙인다. 그 밖의 모든 서버 호출이 쓴다(3단계부터)

// req = { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: '/api/…', body?: 객체, timeoutMs?: 숫자, token?: 글자(raw 만 본다) }
// 결과(둘 다 Promise. 절대 reject 하지 않는다)
//   { ok: true, status, json }                                   // 204 거나 본문이 없으면 json 은 null
//   { ok: false, code, status, message?, fields?, retryAfterSec? }   // status 는 응답이 없었으면 0

// 이 파일이 기대는 것(없을 수 있다. 부를 때마다 찾는다)
MBX.sw.auth.refreshOnce()    // Promise<{ ok: true } | { ok: false, code }>. Task 6 이 만든다
```

**지킬 것**
1. 파일 모양: Global Constraints 8번의 IIFE. 안에서 `const sw = root.sw; if (!sw) return;`으로 시작한다(`MBX.sw`가 없으면 아무것도 하지 않는다). **읽히는 순간에는 `MBX`의 상수·함수를 읽지 않는다**(`lib/serverconfig.js`나 `lib/authstate.js`가 읽히지 못했어도 이 파일은 읽혀야 한다). 상수와 `MBX.sw.auth`는 부를 때마다 찾는다.
2. `raw(req)`의 요청: 주소 `MBX.SERVER_BASE_URL + req.path`, `method: req.method`, `credentials: 'omit'`, `redirect: 'error'`(갱신 토큰이 든 본문을 다른 주소로 다시 보내지 않는다), `signal`(시간 제한용 `AbortController`). `headers`는 `req.body !== undefined`일 때만 `'Content-Type': 'application/json'`(본문은 `JSON.stringify(req.body)`), `req.token`이 있을 때만 `Authorization: 'Bearer ' + req.token`. 그 밖의 헤더를 넣지 않는다.
3. 시간 제한: `req.timeoutMs || MBX.SERVER_TIMEOUT_MS`(밀리초) 뒤에 `abort()`. **한도는 본문 읽기까지 덮는다**: `clearTimeout`은 헤더를 받은 때가 아니라 `res.json()`까지 끝난 뒤에 한다(204면 응답을 받은 뒤, `fetch`가 실패하면 실패한 뒤). 본문을 읽다가 한도가 지나면 `abort()`가 읽기를 끊고, 그것은 4번의 "읽기 실패"다. 헤더를 받은 때 타이머를 지우면 멈춘 본문에서 `raw`가 끝나지 않고, 그것을 기다리는 `refreshOnce`(Task 6)가 풀리지 않아 갱신이 영영 막힌다. 근거: MDN "If the request is aborted after the `fetch()` call has been fulfilled but before the response body has been read, then attempting to read the response body will reject with an `AbortError` exception"(https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch).
4. `raw`가 결과를 가르는 순서(구조 문서 7-4)
   - `fetch`가 reject(네트워크 오류, 헤더를 받기 전의 시간 초과) → `chrome.permissions.contains({ origins: [MBX.SERVER_ORIGIN_PATTERN] })`가 분명히 `false`면 `{ ok: false, code: 'PERMISSION_OFF', status: 0, message: MBX.PERMISSION_OFF.message }`, 아니면(허용이거나 확인할 수 없으면) `{ ok: false, code: 'SERVER_DOWN', status: 0 }`. `MBX.originPatternFor`는 쓰지 않는다(네 곳만 안다). 권한은 실패한 뒤에만 확인한다.
   - 응답이 왔다 → 204면 본문을 읽지 않고 `{ ok: true, status: 204, json: null }`. 아니면 `res.json()`을 읽는다(읽기 실패는 시간 초과로 끊긴 것까지 모두 "본문 없음"으로 친다).
   - 본문에 `error.code`(글자)가 있으면 상태 코드와 상관없이 `{ ok: false, code: 그 값, status }`. `error.message`가 글자면 `message`, `error.fields`가 객체면 `fields`를 그대로 붙인다. 상태가 429면 `Retry-After` 헤더가 0 이상의 정수일 때만 `retryAfterSec`(숫자)를 붙인다.
   - `error.code`가 없고 상태가 200–299면 `{ ok: true, status, json }`. 단 본문을 읽지 못했으면 `{ ok: false, code: 'SERVER_DOWN', status }`다(`status`는 받은 값 그대로. 204 제외).
   - 그 밖(코드 없는 4xx·5xx) → `{ ok: false, code: 'SERVER_DOWN', status }`.
5. `request(req)`
   - `auth`를 `sw.runSerial(function () { return sw.loadState(['auth']); })`로 읽는다. `MBX.authStatus(auth, Date.now()) !== 'in'`이면 `fetch` 없이 `{ ok: false, code: 'LOGIN_REQUIRED', status: 0 }`.
   - `MBX.needsRefresh(auth, Date.now())`면 먼저 `MBX.sw.auth.refreshOnce()`를 기다린다. 실패면 그 `code`로 `{ ok: false, code, status: 0 }`을 돌려주고 보내지 않는다. 성공이면 `auth`를 다시 읽는다.
   - `raw(Object.assign({}, req, { token: auth.idToken }))`. 결과의 `status`가 401이 아니면 그대로 돌려준다.
   - 401이면 `refreshOnce()`를 한 번 부르고, 성공이면 `auth`를 다시 읽어 **한 번만** 다시 보낸다. 갱신이 실패하면 그 `code`를, 다시 보낸 것도 401이면 `{ ok: false, code: 'LOGIN_REQUIRED', status: 401 }`을 돌려준다. 여기서는 `auth`를 고치지 않는다(`expired`로 바꾸는 곳은 `refreshOnce`뿐이다).
   - `MBX.sw.auth`나 `refreshOnce`가 없으면 갱신이 필요한 두 경우 모두 `{ ok: false, code: 'LOGIN_REQUIRED', status: … }`(첫 경우 0, 둘째 401).
6. `raw`와 `request`는 어떤 경우에도 reject 하지 않는다. 안에서 무엇이 던져도(상수가 없음 포함) `{ ok: false, code: 'SERVER_DOWN', status: 0 }`이다.
7. 이 두 함수는 직렬 큐 **밖에서만** 부른다(큐 안에서 부르면 교착된다). `fetch`를 기다리는 동안 `runSerial`을 잡지 않는다.
8. 토큰·주소·본문을 `console.*`에 넣지 않는다.

**먼저 쓸 시험** (`test/sw-server.test.js`. `swenv.js`에서 `makeEnv`를 가져온다. `P = 'https://inbound.invalid'`, `ORIGIN = 'https://inbound.invalid/*'`, `IN = (o) => Object.assign({ state: 'in', idToken: 'ID1', refreshToken: 'R1', expiresAt: Date.now() + 3600000, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 }, o)`. 모든 시험은 `makeEnv` 뒤 `await env.settle()`부터 하고 `sv = env.ctx.MBX.sw.server`. `last = () => env.calls[env.calls.length - 1]`)
1. `raw` GET: `routes: { [P + '/api/me']: () => ({ status: 200, json: { a: 1 } }) }` → `await sv.raw({ method: 'GET', path: '/api/me' })`가 `{ ok: true, status: 200, json: { a: 1 } }`와 `deepEqual`. `last()`가 `{ url: P + '/api/me', method: 'GET', headers: {}, body: null, credentials: 'omit', hasSignal: true }`와 `deepEqual`. `init.redirect === 'error'`.
2. `raw` POST: `await sv.raw({ method: 'POST', path: '/api/x', body: { k: 1 }, token: 'T' })` → `last().headers`가 `{ 'Content-Type': 'application/json', Authorization: 'Bearer T' }`와 `deepEqual`, `last().body`가 `{ k: 1 }`, `last().method === 'POST'`.
3. 204: 핸들러 `() => ({ status: 204 })` → `{ ok: true, status: 204, json: null }`.
4. 서버 code: `() => ({ status: 400, json: { error: { code: 'VALIDATION', message: 'm', fields: { a: 'b' } } } })` → `{ ok: false, code: 'VALIDATION', status: 400, message: 'm', fields: { a: 'b' } }`와 `deepEqual` · `() => ({ status: 503, json: { error: { code: 'AI_UNAVAILABLE' } } })` → `{ ok: false, code: 'AI_UNAVAILABLE', status: 503 }`.
5. 429: `() => ({ status: 429, json: { error: { code: 'RATE_LIMITED' } }, headers: { 'Retry-After': '7' } })` → `code 'RATE_LIMITED'`, `retryAfterSec === 7` · 헤더가 없으면 결과에 `retryAfterSec` 키가 없다(`'retryAfterSec' in r === false`) · 헤더가 `'soon'`이어도 없다.
6. 읽을 수 없는 응답: `() => ({ status: 500 })` → `{ ok: false, code: 'SERVER_DOWN', status: 500 }` · `() => ({ status: 502, json: {} })` → `SERVER_DOWN`, 502 · `() => ({ status: 200 })`(본문 없음) → `SERVER_DOWN`, 200 · `() => ({ status: 404, json: { error: 'x' } })` → `SERVER_DOWN`, 404.
7. 네트워크 오류: `() => ({ status: 0 })` → `{ ok: false, code: 'SERVER_DOWN', status: 0 }`와 `deepEqual` · 핸들러가 던져도 같다.
8. 권한: `env.deny(ORIGIN)` 뒤 `() => ({ status: 0 })` → `{ ok: false, code: 'PERMISSION_OFF', status: 0, message: '확장 프로그램의 사이트 액세스 권한이 꺼져 있습니다' }`와 `deepEqual` · 같은 환경에서 핸들러가 200을 주면 `ok === true`(권한은 실패했을 때만 본다).
9. 시간 초과: `makeEnv({}, { timers: true, routes: { [P + '/api/slow']: (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))) } })` → `p = sv.raw({ method: 'GET', path: '/api/slow' })`(기다리지 않는다), `await env.settle()`, `env.timers`에 `ms === 10000`인 것이 하나 있다 → `await env.runTimers((t) => t.ms === 10000)` → `await p`가 `{ ok: false, code: 'SERVER_DOWN', status: 0 }`. `timeoutMs: 3000`을 주면 `ms === 3000`인 타이머가 걸린다. 바로 응답하는 경로를 부르면 그 호출이 건 타이머의 `cleared`가 `true`다 · **헤더는 왔는데 본문이 멈춤**: 새 환경 `makeEnv({}, { timers: true })`에서 `env.ctx.fetch = async (url, init) => ({ status: 200, ok: true, headers: { get: () => null }, json: () => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))) })`로 바꾼다(`routes`로는 멈춘 본문을 만들 수 없다) → `p = sv.raw({ method: 'GET', path: '/api/body' })`, `await env.settle()` → `env.timers`에 `ms === 10000`인 것이 하나 있고 그 `cleared === false`다(헤더를 받은 때 타이머를 지우는 구현은 여기서 실패한다) → `await env.runTimers((t) => t.ms === 10000)` → `await p`가 `{ ok: false, code: 'SERVER_DOWN', status: 200 }`와 `deepEqual`.
10. `request`, 로그인 안 됨: `makeEnv({})`(`auth`는 `{ state: 'out' }`)에서 `await sv.request({ method: 'GET', path: '/api/me' })`가 `{ ok: false, code: 'LOGIN_REQUIRED', status: 0 }`이고 `env.calls.length === 0` · `auth: { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 }`도 같다.
11. `request`, 로그인됨: `makeEnv({ auth: IN() }, { routes: { [P + '/api/me']: () => ({ status: 200, json: { user: { id: 1 } } }) } })` → 결과 `{ ok: true, status: 200, json: { user: { id: 1 } } }`, `last().headers`가 `{ Authorization: 'Bearer ID1' }`와 `deepEqual`. `req.token: 'X'`를 줘도 `Bearer ID1`이다.
12. 만료가 가까우면 먼저 갱신: `auth: IN({ expiresAt: Date.now() + 60000 })`, `n = 0`, `env.ctx.MBX.sw.auth = { refreshOnce: async () => { n++; await env.setLocal({ auth: IN({ idToken: 'ID2' }) }); return { ok: true }; } }` → `request` 뒤 `n === 1`, `env.calls.length === 1`, `last().headers.Authorization === 'Bearer ID2'`.
13. 갱신이 실패하면 보내지 않는다: 12번과 같되 `refreshOnce: async () => ({ ok: false, code: 'SERVER_DOWN' })` → `{ ok: false, code: 'SERVER_DOWN', status: 0 }`, `env.calls.length === 0` · `code: 'LOGIN_REQUIRED'`면 `LOGIN_REQUIRED`.
14. 401 → 갱신 → 한 번 다시: `auth: IN()`, 경로 핸들러가 `init.headers.Authorization === 'Bearer ID2'`일 때만 200 `{ a: 1 }`, 아니면 401 `{ error: { code: 'UNAUTHENTICATED' } }`. `refreshOnce`는 12번의 것 → 결과 `{ ok: true, status: 200, json: { a: 1 } }`, `n === 1`, `env.calls.map((c) => c.headers.Authorization)`이 `['Bearer ID1', 'Bearer ID2']`.
15. 다시 보내도 401: 경로가 늘 401, `refreshOnce: async () => { n++; return { ok: true }; }` → `{ ok: false, code: 'LOGIN_REQUIRED', status: 401 }`, `n === 1`, `env.calls.length === 2`, `env.store().auth`가 처음 넣은 값과 `deepEqual`(상태를 바꾸지 않는다) · `env.ctx.MBX.sw.auth = undefined`로 두면 `LOGIN_REQUIRED`, 호출은 1번뿐 · `makeEnv({ auth: IN() }, { overrideFiles: { 'lib/authstate.js': null } })`에서 `request`가 reject 하지 않고 `ok === false`다.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/sw-server.test.js` → 15 pass.
- `node --test extension/test/*.test.js` → 392 pass, 0 fail(377 + 15).
- `git diff extension/background.js`에 `SW_EXTRA_FILES` 한 줄만 바뀌어 있다.

**범위 밖.** `refreshOnce`와 메시지 핸들러(Task 6, 7), 인입·예약 호출(3·4단계), `manifest.json`의 host(Task 11. 시험의 가짜 `chrome.permissions`는 막지 않은 주소를 모두 허용으로 본다).

**커밋**

```bash
git add extension/sw/server.js extension/test/sw-server.test.js extension/background.js
git commit -m "Add the service worker server client"
```

### Task 6: sw/auth.js의 refreshOnce와 1분 알람의 갱신 확인 (구조 문서 2.4)

**목표.** 토큰 갱신을 한 번에 하나만 보내는 `MBX.sw.auth.refreshOnce()`를 만들고, 1분 알람마다 만료가 5분 안으로 다가온 토큰을 갱신한다. `auth.state`를 `'expired'`로 바꾸는 곳은 이 함수 한 군데다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/sw/server.js`(전체. Task 5가 만들었다. `raw`의 결과 모양), `extension/lib/authstate.js`(전체), `extension/lib/serverconfig.js`(전체).
- `extension/background.js`에서(이름으로 찾는다): 파일 끝의 `MBX.sw = {` 줄부터 끝까지, 함수 `runHooks`, `chrome.alarms.onAlarm.addListener` 블록, `changes.auth`를 보는 `storage.onChanged` 리스너(배지가 `auth`를 따라가는 곳).
- `extension/test/swenv.js`의 `module.exports`와 `makeEnv`가 돌려주는 객체.
- 구조 문서 "4-2"의 5–6번(줄 285–286).

**만들거나 고칠 파일**
- 만듦: `extension/sw/auth.js`, `extension/test/sw-refresh.test.js`
- 고침: `extension/background.js` — `SW_EXTRA_FILES` 배열 끝에 `'sw/auth.js'`를 더하는 것뿐. 결과는 정확히 `const SW_EXTRA_FILES = ['lib/serverconfig.js', 'lib/kst.js', 'lib/pkce.js', 'lib/authstate.js', 'sw/server.js', 'sw/auth.js'];`

**인터페이스**

```js
MBX.sw.auth = { refreshOnce };
refreshOnce()   // Promise<{ ok: true } | { ok: false, code: 'LOGIN_REQUIRED' | 'SERVER_DOWN' | 'PERMISSION_OFF' }>. reject 하지 않는다

// 요청: MBX.sw.server.raw({ method: 'POST', path: MBX.SERVER_PATHS.authRefresh, body: { refreshToken } })   (token 을 주지 않는다)
// 서버: 200 { idToken, expiresIn, refreshToken? } | 401 { error: { code: 'REFRESH_INVALID' } }

// 파일 안의 도우미(내보내지 않는다. Task 7 도 쓴다)
revoke(token)   // Promise<void>. 갱신 토큰 하나를 서버에서 폐기한다. 던지지도 reject 하지도 않는다(지킬 것 10번)

// 만료로 적는 값(키와 순서 그대로). email·name·role 은 저장돼 있던 값을 남긴다
{ state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email, name, role, updatedAt: Date.now() }
```

**지킬 것**
1. 파일 모양은 `sw/server.js`와 같다(`const sw = root.sw; if (!sw) return;`, 읽히는 순간에는 `MBX`의 상수·함수를 읽지 않는다). Task 7이 이 파일에 메시지 핸들러를 더하므로 `refreshOnce`와 `revoke`, 아래 `readAuth`·`writeAuth` 같은 작은 도우미를 파일 위쪽에 둔다.
2. **한 번에 하나.** 모듈 변수 `inflight`(Promise 또는 `null`). `refreshOnce()`는 `inflight`가 있으면 그것을 돌려주고, 없으면 새로 시작해 `inflight`에 넣으며, 끝나면(성공이든 실패든) `null`로 되돌린다. 동시에 부른 쪽은 모두 같은 결과를 받는다.
3. 한 번의 갱신
   - `auth`를 `sw.runSerial` 안에서 읽는다. `MBX.authStatus(auth, Date.now()) !== 'in'`이면 `fetch` 없이 `{ ok: false, code: 'LOGIN_REQUIRED' }`.
   - `sent = auth.refreshToken`으로 요청을 보낸다(큐 밖에서 기다린다).
   - 결과를 `sw.runSerial` 안에서 **`auth`를 다시 읽은 뒤** 처리한다(아래 4–6번). 읽기와 쓰기를 같은 `runSerial` 한 번 안에서 한다.
4. 200(`r.ok === true`)
   - 다시 읽은 `auth`가 `'in'`이 아니면(그 사이 로그아웃했다) 쓰지 않고 `{ ok: false, code: 'LOGIN_REQUIRED' }`. 버린 응답의 갱신 토큰은 10번대로 폐기한다.
   - 다시 읽은 `auth.refreshToken !== sent`면(그 사이 다시 로그인했다) 쓰지 않고 `{ ok: true }`. 버린 응답의 갱신 토큰은 10번대로 폐기한다.
   - 아니면 `next = MBX.applyTokens(auth, r.json, Date.now())`. `null`이면(본문이 틀렸다) 쓰지 않고 `{ ok: false, code: 'SERVER_DOWN' }`. 아니면 `saveState({ auth: next })` 뒤 `{ ok: true }`.
5. `r.code === 'REFRESH_INVALID'`
   - 다시 읽은 `auth`가 `'in'`이고 `auth.refreshToken !== sent`면 실패로 치지 않고 `{ ok: true }`(저장된 토큰으로 이어 간다).
   - 다시 읽은 `auth`가 `'in'`이고 `refreshToken === sent`면 위 "만료로 적는 값"을 저장하고 `{ ok: false, code: 'LOGIN_REQUIRED' }`.
   - 다시 읽은 `auth`가 `'in'`이 아니면 쓰지 않고 `{ ok: false, code: 'LOGIN_REQUIRED' }`.
6. 그 밖의 모든 실패(네트워크, 시간 초과, 5xx, 429, 다른 code의 401 포함) → `auth`를 바꾸지 않는다. `r.code === 'PERMISSION_OFF'`면 `{ ok: false, code: 'PERMISSION_OFF' }`, 아니면 `{ ok: false, code: 'SERVER_DOWN' }`. 다음 알람에 다시 한다.
7. **알람.** 파일 끝에서 `sw.onTick.push(tickRefresh)`. `tickRefresh(now)`: `auth`를 `runSerial` 안에서 읽고 `MBX.needsRefresh(auth, now)`일 때만 `refreshOnce()`를 부른다. 무엇이 던져도 삼킨다. `auth.state`가 `'out'`·`'expired'`면 `fetch`를 하지 않는다.
8. 배지와 풍선말은 이 파일이 건드리지 않는다(`background.js`가 `auth`의 변경을 보고 그린다). `chrome.action`을 부르지 않는다.
9. `refreshOnce`가 `MBX.sw.server`를 못 찾거나 안에서 무엇이 던지면 `{ ok: false, code: 'SERVER_DOWN' }`이고 `auth`를 바꾸지 않는다.
10. **버리는 갱신 토큰은 폐기한다.** 저장하지 않고 버려도 서버에서는 만료 때까지 살아 있기 때문이다.
   - `revoke(token)`: `token`이 빈 글자가 아닌 글자일 때만 `MBX.sw.server.raw({ method: 'POST', path: MBX.SERVER_PATHS.authLogout, body: { refreshToken: token }, timeoutMs: MBX.LOGOUT_TIMEOUT_MS })`를 **한 번** 부른다. 결과는 보지 않는다. 실패해도 다시 시도하지 않고, 안에서 무엇이 던져도 삼킨다.
   - 부르는 때: 4번의 앞 두 경우에서 버린 응답에 `refreshToken`이 있을 때(`r.json.refreshToken`). 없으면 보내지 않는다(요청에 썼던 `sent`는 로그아웃이 폐기한다). 4번의 셋째 경우(`applyTokens`가 `null`)는 폐기하지 않는다. `auth`가 그대로 남아 다음 알람에 다시 한다.
   - 버릴지는 `runSerial` 안에서 정하고, **`revoke`는 `runSerial`을 나온 뒤에 부르며 기다리지 않는다**(큐 안에서 `fetch` 금지). `refreshOnce`의 결과와 `inflight`를 되돌리는 것이 이 호출 때문에 늦어지지 않는다.

**먼저 쓸 시험** (`test/sw-refresh.test.js`. `swenv.js`에서 `makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings, readySystemItem`. `P = 'https://inbound.invalid'`, `RP = P + '/api/auth/extension/refresh'`, `LP = P + '/api/auth/extension/logout'`, `TOK = fakeJwt({ email: 'a@clinicbridge.co.kr' })`, `TOK2 = fakeJwt({ email: 'a@clinicbridge.co.kr', name: '김상담', 'cognito:groups': ['admin'] })`, `IN = (o) => Object.assign({ state: 'in', idToken: TOK, refreshToken: 'R1', expiresAt: Date.now() + 3600000, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 }, o)`. 도우미 `gate()`는 `{ promise, open(value) }`를 돌려준다(`promise`는 `open(value)`를 부를 때 그 값으로 resolve 된다. 시험이 응답 시점을 정한다). 도우미 `within(p)` = `Promise.race([p, new Promise((r) => setTimeout(() => r('hung'), 1000))])`(기다리면 안 되는 것을 기다리는 구현에서 시험이 멈추지 않고 실패하게 한다). 모든 시험은 `makeEnv` 뒤 `await env.settle()`부터 하고 `A = env.ctx.MBX.sw.auth`)
1. 성공: `routes: { [RP]: () => ({ status: 200, json: { idToken: TOK2, expiresIn: 3600 } }) }`, `auth: IN()`, `t0 = Date.now()` → `await A.refreshOnce()`가 `{ ok: true }`와 `deepEqual`. `env.calls`가 1건이고 `method 'POST'`, `body`가 `{ refreshToken: 'R1' }`와 `deepEqual`, `headers`가 `{ 'Content-Type': 'application/json' }`와 `deepEqual`(Authorization 없음). `env.store().auth`의 `state 'in'`, `idToken === TOK2`, `refreshToken === 'R1'`, `role === 'admin'`, `name === '김상담'`, `expiresAt`이 `t0 + 3600000` 이상 `Date.now() + 3600000` 이하.
2. 새 갱신 토큰: 응답에 `refreshToken: 'R2'` → `env.store().auth.refreshToken === 'R2'`.
3. 한 번에 하나: `g = gate()`, 경로가 `() => g.promise` → `p1 = A.refreshOnce()`, `p2 = A.refreshOnce()`, `p3 = A.refreshOnce()`, `await env.settle()` → `env.calls.length === 1` → `g.open({ status: 200, json: { idToken: TOK2, expiresIn: 3600 } })` → 세 결과가 모두 `{ ok: true }` → 그 뒤 다시 부르면 `env.calls.length === 2`(끝난 뒤에는 새로 보낸다).
4. 갱신 거절: `() => ({ status: 401, json: { error: { code: 'REFRESH_INVALID' } } })`, `auth: IN({ name: '김' })`, `settings: baseSettings({ slackEnabled: false, slackWebhookUrl: '' })` → 결과 `{ ok: false, code: 'LOGIN_REQUIRED' }`. `await env.settle()` 뒤 `env.store().auth`에서 `updatedAt`을 뺀 나머지가 `{ state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: '김', role: 'counselor' }`와 `deepEqual`이고 `typeof updatedAt === 'number'`. `env.badgeTexts`의 마지막이 `'!'`, `env.titles`의 마지막이 `'Meta Inbox Helper · 로그인 필요'`.
5. 서버가 죽은 것은 만료가 아니다: 다음 넷 각각에서(환경을 새로 만들거나 `env.routes[RP]`를 바꾼다) 결과가 `{ ok: false, code: 'SERVER_DOWN' }`이고 `env.store().auth`가 부르기 전과 `deepEqual` — `() => ({ status: 0 })` · `() => ({ status: 500 })` · `() => ({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } })` · `() => ({ status: 429, json: { error: { code: 'RATE_LIMITED' } } })`. 그리고 `() => ({ status: 200, json: { idToken: '', expiresIn: 3600 } })`도 `SERVER_DOWN`, 그대로.
6. 권한이 꺼짐: `env.deny('https://inbound.invalid/*')`, `() => ({ status: 0 })` → `{ ok: false, code: 'PERMISSION_OFF' }`, `auth` 그대로.
7. 로그인 안 됨: `makeEnv({})`와 `makeEnv({ auth: { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 } })` 각각에서 `{ ok: false, code: 'LOGIN_REQUIRED' }`, `env.calls.length === 0`.
8. 갱신 중에 로그아웃: `g = gate()`, 경로 `[RP]: () => g.promise`, `[LP]: () => new Promise(() => {})`(폐기 요청이 멈춘다) → `p = A.refreshOnce()`, `await env.settle()`, `await env.setLocal({ auth: { state: 'out' } })`, `g.open({ status: 200, json: { idToken: TOK2, refreshToken: 'R2', expiresIn: 3600 } })` → `await within(p)`가 `{ ok: false, code: 'LOGIN_REQUIRED' }`와 `deepEqual`(폐기를 기다리지 않는다) → `await env.settle()` 뒤 `env.store().auth`가 `{ state: 'out' }`와 `deepEqual`이고, `env.calls` 가운데 `url === LP`인 것이 정확히 1건이며 그 `body`가 `{ refreshToken: 'R2' }` · 새 환경에서 `[LP]: () => ({ status: 0 })`으로 해도 모두 같다(실패해도 다시 보내지 않는다) · 새 환경에서 응답에 `refreshToken`이 없으면 `LP` 호출이 0건이다.
9. 갱신 중에 다시 로그인: 8번처럼 하되 `[LP]: () => ({ status: 204 })`이고 사이에 `env.setLocal({ auth: IN({ idToken: 'NEW', refreshToken: 'R9' }) })` → 8번의 200(`refreshToken: 'R2'`)으로 열면 `{ ok: true }`이고 저장된 `idToken === 'NEW'`, `refreshToken === 'R9'`, `await env.settle()` 뒤 `LP` 호출의 `body`를 모으면 `[{ refreshToken: 'R2' }]`(새로 로그인한 `R9`는 폐기하지 않는다). 새 환경의 같은 흐름에서 401 `REFRESH_INVALID`로 열어도 `{ ok: true }`이고 `state === 'in'`, `refreshToken === 'R9'`, `LP` 호출은 0건이다.
10. 알람: `auth: IN({ expiresAt: Date.now() + 240000 })` + 1번의 경로 → `await env.fireAlarm()` 뒤 `env.calls.length === 1`, 저장된 `idToken === TOK2` · `auth: IN({ expiresAt: Date.now() + 600000 })` → `fireAlarm` 뒤 0건 · `makeEnv({})`(`out`) → 0건 · `auth`가 만료 상태 → 0건.
11. 서버가 멈춰도 Slack은 그대로: 경로가 `[RP]: () => new Promise(() => {})`인 환경과 `[RP]: () => { throw new Error('x'); }`인 환경을 **따로 새로** 만들어 각각 같은 차례로 본다. `makeEnv({ settings: baseSettings(), auth: IN({ expiresAt: Date.now() + 60000 }) }, { routes: … })`(**처음 상태에 `slackQueue`를 넣지 않는다.** 넣으면 `background.js`가 시작하면서 `settle()` 안에 이미 보내 버려, 갱신과 상관없이 통과하는 빈 검사가 된다) → `settle()` 뒤 `await env.setLocal({ slackQueue: [readySystemItem('q1', 'x')] })` → 이때 `env.fetches.length === 0`(보낼 글이 아직 남아 있다) → `await env.fireAlarm()`이 끝나고 `env.calls.length === 1`(갱신을 실제로 보냈다), `env.fetches.length === 1`, `env.store().slackQueue`가 `[]`와 `deepEqual` → `await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER)`가 `assetId === 'A1'`로 답하고(직렬 큐가 잡혀 있지 않다) `env.store().auth.state === 'in'`.
12. `request`와 이어서: `auth: IN({ idToken: 'ID1', expiresAt: Date.now() + 60000 })`, 경로 `[RP]`는 1번의 것, `[P + '/api/me']`는 `() => ({ status: 200, json: { user: { id: 1 } } })` → `await env.ctx.MBX.sw.server.request({ method: 'GET', path: '/api/me' })`의 `ok === true`, `env.calls.map((c) => c.url)`이 `[RP, P + '/api/me']`, 둘째 호출의 `headers.Authorization === 'Bearer ' + TOK2`. 이어서 `/api/me` 핸들러를 "처음 한 번만 401, 다음부터 200"으로 바꾸고 `expiresAt`이 넉넉한 `auth`로 부르면 `ok === true`이고 `RP`가 정확히 한 번 더 불렸다.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/sw-refresh.test.js` → 12 pass.
- `node --test extension/test/sw-server.test.js extension/test/sw-seams.test.js` → 28 pass(앞 작업의 시험이 그대로 통과한다).
- `node --test extension/test/*.test.js` → 404 pass, 0 fail(392 + 12).
- **시험 11이 빈 검사가 아닌지 변이로 확인하고 결과를 보고에 적는다.** "Slack을 막는 틀린 구현"을 잠깐 넣는다: `tickRefresh`의 `refreshOnce()`를 `sw.runSerial(refreshOnce)`로 바꾼다(직렬 큐를 잡은 채 서버를 기다린다) → 시험 11이 `fetches`에서 실패해야 한다. 통과하면 시험이 틀린 것이니 시험을 고친다. 2026-12-16에 저장소 밖 시제품으로 실패하는 것을 확인했다. 되돌릴 때는 그 줄만 다시 고친다(`git checkout`·`git restore`는 아직 커밋하지 않은 자기 변경까지 지운다).

**범위 밖.** 로그인·로그아웃·상태 메시지(Task 7), 배지 그리기(Task 4가 끝냈다), 설정 화면(Task 8–10).

**커밋**

```bash
git add extension/sw/auth.js extension/test/sw-refresh.test.js extension/background.js
git commit -m "Add single-flight token refresh to the service worker"
```

### Task 7: AUTH_LOGIN, AUTH_LOGOUT, GET_SERVER_STATUS와 허용 목록 (구조 문서 2.4)

**목표.** 설정 화면이 부르는 세 메시지를 `sw/auth.js`에 더한다: 로그인(로그인 창 → 코드 → 토큰), 로그아웃, 서버 상태 읽기. 토큰은 어떤 응답에도 들어가지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/sw/auth.js`(전체. Task 6이 만들었다), `extension/sw/server.js`의 `raw`(결과 모양), `extension/lib/pkce.js`·`extension/lib/authstate.js`·`extension/lib/serverconfig.js`(전체. 짧다).
- `extension/lib/settings.js` 19–22줄(`CONTENT_TYPES`, `OPTIONS_TYPES`, `BOTH_TYPES`), 30–45줄(`classifySender`, `isAllowed`).
- `extension/background.js`에서(이름으로 찾는다): `chrome.runtime.onMessage.addListener` 블록(허용 검사, `UNQUEUED_TYPES`, 응답), `defaultState`의 `inboundState`·`priceCache` 기본값, 함수 `hasAccess`.
- `extension/test/swenv.js`의 `module.exports`와 `makeEnv`가 돌려주는 객체(`authFlows`, `setAuthFlow`), `extension/test/settings.test.js`의 마지막 시험 하나(모양).
- 구조 문서 "4-2"의 1–4번(줄 281–284), "5-1" 표의 익스텐션 줄(줄 333–337), "7-4" 표의 `AUTH_LOGIN`·`GET_SERVER_STATUS` 줄과 그 아래(줄 539–546).

**만들거나 고칠 파일**
- 고침: `extension/sw/auth.js`(더하기만. `refreshOnce`와 `tickRefresh`의 동작을 바꾸지 않는다), `extension/lib/settings.js`(두 배열), `extension/test/settings.test.js`(시험 1건을 끝에 더함)
- 만듦: `extension/test/sw-auth.test.js`

**인터페이스**

```js
// lib/settings.js
OPTIONS_TYPES = ['SEND_TEST_SLACK', 'CHECK_DEEPL_KEY', 'GET_STATUS', 'SET_ASSET_FROM_OPEN_TAB', 'AUTH_LOGIN', 'AUTH_LOGOUT']
BOTH_TYPES    = ['GET_QUICK_REPLIES', 'GET_SERVER_STATUS']

// sw/auth.js 가 sw.handlers 에 다는 것
AUTH_LOGIN   {} → { ok: true, email, role } | { ok: false, code: 'LOGIN_FAILED' | 'FORBIDDEN' | 'SERVER_DOWN' | 'PERMISSION_OFF' }
AUTH_LOGOUT  {} → { ok: true }
GET_SERVER_STATUS {} → { ok: true, auth, email, role, queued, oldestQueuedAt, sentNamed, sentUnnamed, dropped, rejected,
                         clockSkewMs, lastOkAt, lastFailCode, permission }     // 키는 이 열넷뿐이다

// 서버로 보내는 것(셋 다 MBX.sw.server.raw, token 없음)
GET  MBX.SERVER_PATHS.health                                            → 200 { ok: true }   (로그인 창을 열기 전에 한 번. 기본 한도 10초)
POST MBX.SERVER_PATHS.authToken   { code, codeVerifier, redirectUri }   → 200 { idToken, refreshToken, expiresIn } | 403 FORBIDDEN | 401 UNAUTHENTICATED | 400 VALIDATION | 500 INTERNAL
POST MBX.SERVER_PATHS.authLogout  { refreshToken }                      → 204   (timeoutMs: MBX.LOGOUT_TIMEOUT_MS)
```

**지킬 것**
1. **로그인 창을 여는 곳은 함수 하나다**: `launchFlow(url)` = `chrome.identity.launchWebAuthFlow({ url: url, interactive: true })`. 이 함수 밖에서 `chrome.identity.launchWebAuthFlow`를 부르지 않는다(실제 Chrome에서 service worker 호출이 안 되면 이 함수만 바꾼다). 넘기는 객체의 키는 `url`, `interactive` 둘뿐이다. `launchWebAuthFlow`라는 글자는 이 파일에서 그 한 줄에만 쓰고 **주석에도 쓰지 않는다**(아래 `grep -c`가 주석도 센다).
2. `AUTH_LOGIN`의 차례(직렬 큐 밖에서 돈다. `UNQUEUED_TYPES`에 이미 있다)
   - ① 서버 주소의 사이트 액세스가 분명히 꺼져 있으면(`chrome.permissions.contains({ origins: [MBX.SERVER_ORIGIN_PATTERN] })`가 `false`) 창을 열지 않고 `{ ok: false, code: 'PERMISSION_OFF' }`. 확인할 수 없으면 계속한다. 이어서 `raw({ method: 'GET', path: MBX.SERVER_PATHS.health })`로 서버가 답하는지 본다. `ok`가 아니면 창을 열지 않고 `PERMISSION_OFF`면 그것, 아니면 `SERVER_DOWN`이다(연결만 받고 답하지 않는 서버면 Chrome이 창을 보이지 않은 채 끝없이 기다린다. 실제 Chrome에서 확인). 창을 부른 뒤에는 시간 제한을 두지 않으므로, 창의 첫 화면이 멈추면(예: Cognito가 답하지 않음) 여전히 풀리지 않는다.
   - ② `rand = function (n) { return crypto.getRandomValues(new Uint8Array(n)); }`, `verifier = MBX.makeVerifier(rand)`, `state = MBX.makeVerifier(rand)`(시도마다 새로), `challenge = await MBX.challengeOf(verifier, function (b) { return crypto.subtle.digest('SHA-256', b); })`.
   - ③ `redirectUri = chrome.identity.getRedirectURL(MBX.AUTH_REDIRECT_PATH)`, `url = MBX.buildStartUrl(MBX.SERVER_BASE_URL, { redirectUri, codeChallenge: challenge, state })`, `back = await launchFlow(url)`.
   - ④ `launchFlow`가 reject 하거나, `back`이 글자가 아니거나, `?`·`#` 앞까지가 `redirectUri`와 정확히 같지 않거나(`back.split(/[?#]/)[0] !== redirectUri`. 앞부분만 견주면 `…/authEVIL?code=…`도 지나간다), `MBX.parseRedirect(back, state)`가 `ok: false`면 `{ ok: false, code: 'LOGIN_FAILED' }`. 사용자가 창을 닫은 것과 다른 오류를 가르지 않는다(오류 글자를 읽지 않는다).
   - ⑤ 토큰 요청 `raw({ method: 'POST', path: MBX.SERVER_PATHS.authToken, body: { code, codeVerifier: verifier, redirectUri } })`. 본문의 키는 이 셋뿐이다(서버가 모르는 키를 거절한다).
   - ⑥ 결과: `ok` → `next = MBX.applyTokens({ state: 'out' }, r.json, Date.now())`(옛 갱신 토큰을 물려받지 않는다). `null`이면 `LOGIN_FAILED`. 아니면 `runSerial` 안에서 `saveState({ auth: next })` 뒤 `{ ok: true, email: next.email, role: next.role }`. `r.ok`가 아니면 차례로 본다: `code`가 `FORBIDDEN`·`SERVER_DOWN`·`PERMISSION_OFF`면 그 code 그대로 → `r.status`가 500 이상이면(`INTERNAL` 등) `SERVER_DOWN`(갱신에서와 같다) → 나머지는 모두 `LOGIN_FAILED`.
   - 실패한 경우에는 `auth`를 건드리지 않는다(`out`은 `out`, `expired`는 `expired`로 남는다). 안에서 무엇이 던져도 `{ ok: false, code: 'LOGIN_FAILED' }`다.
3. `AUTH_LOGIN`은 한 번에 하나다: 진행 중에 또 오면 창을 새로 열지 않고 같은 Promise의 결과를 돌려준다.
4. 로그인 중에 로그아웃이 오면 그 로그인은 저장하지 않는다: 모듈 변수 `epoch`(숫자)를 `AUTH_LOGOUT`이 1 올리고, `AUTH_LOGIN`은 시작할 때의 값을 기억했다가 저장 직전(`runSerial` 안)에 다르면 저장하지 않고 `LOGIN_FAILED`를 돌려준다. 이때 받아 둔 `next.refreshToken`은 `runSerial`을 나온 뒤 `revoke(next.refreshToken)`(Task 6이 이 파일에 만든 도우미)를 한 번 불러 폐기한다. **기다리지 않는다**: 로그인의 응답도, 먼저 온 로그아웃의 응답도 이 호출 때문에 늦어지지 않는다.
5. `AUTH_LOGOUT`(직렬 큐 밖)
   - ① `runSerial` 안에서 `auth`를 읽어 `refreshToken`을 꺼내 두고 **먼저** `saveState({ auth: { state: 'out' }, priceCache: { items: [], fetchedAt: 0 } })`. `inboundQueue`·`inboundState`·`inboundLedger`는 읽지도 쓰지도 않는다.
   - ② 꺼낸 값으로 `revoke(refreshToken)`을 부르고 끝나기를 기다린다(빈 글자거나 글자가 아니면 `revoke`가 보내지 않는다. 한도는 `MBX.LOGOUT_TIMEOUT_MS`). 결과는 보지 않는다.
   - ③ `{ ok: true }`. 서버가 죽었어도 이 기기에서는 로그아웃된다. 이 기기에 저장하지 못했을 때만 `INTERNAL`로 실패한다(로그인이 남았는데 로그아웃됐다고 말하지 않는다).
6. `GET_SERVER_STATUS`(직렬 큐 **안에서** 돈다. `sw.loadState`를 바로 쓰고 `runSerial`·`fetch`를 부르지 않는다). `auth`, `inboundQueue`, `inboundState`를 읽어 만든다.
   - `auth`: `MBX.authStatus(auth, Date.now())`
   - `email`: `'out'`이면 `null`, 아니면 `auth.email`이 글자일 때 그 값(아니면 `null`). `role`: `'out'`이면 `null`, 아니면 `auth.role === 'admin' ? 'admin' : 'counselor'`
   - `queued`: `inboundQueue`의 길이(배열이 아니면 0). `oldestQueuedAt`: 항목들의 `createdAt` 가운데 가장 작은 숫자(없으면 `null`)
   - `sentNamed`, `sentUnnamed`, `dropped`, `rejected`, `clockSkewMs`, `lastOkAt`: `inboundState`의 같은 이름(숫자가 아니면 0)
   - `lastFailCode`: `inboundState.lastFailAt > inboundState.lastOkAt`이고 `lastFailCode`가 글자일 때만 그 값, 아니면 `null`
   - `permission`: `chrome.permissions.contains({ origins: [MBX.SERVER_ORIGIN_PATTERN] })`. 던지거나 패턴이 없으면 `true`(확인할 수 없으면 허용으로 본다)
   - `idToken`·`refreshToken`·`expiresAt`·`name`은 넣지 않는다.
7. 세 핸들러는 `sw.handlers.AUTH_LOGIN = …`처럼 단다. 허용 목록(`lib/settings.js`)에 없으면 라우터가 `REJECTED`로 막으므로 두 곳을 함께 고친다. content script는 `AUTH_LOGIN`·`AUTH_LOGOUT`을 부를 수 없다.
8. 토큰, 코드, verifier, 이메일을 `console.*`에 넣지 않는다.

**먼저 쓸 시험**

`test/sw-auth.test.js`(`swenv.js`에서 `makeEnv, OPTIONS_SENDER, fakeJwt`. `P = 'https://inbound.invalid'`, `TP = P + '/api/auth/extension/token'`, `LP = P + '/api/auth/extension/logout'`, `REDIRECT = 'https://extid.chromiumapp.org/auth'`, `TOK = fakeJwt({ email: 'a@clinicbridge.co.kr', name: '김상담' })`, `IN = (o) => Object.assign({ state: 'in', idToken: TOK, refreshToken: 'R1', expiresAt: Date.now() + 3600000, email: 'a@clinicbridge.co.kr', name: '김상담', role: 'counselor', updatedAt: 1 }, o)`, `EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 }`. `flowOk = (d) => { const u = new URL(d.url); return u.searchParams.get('redirect_uri') + '?code=C1&state=' + u.searchParams.get('state'); }`. `tokenOk = () => ({ status: 200, json: { idToken: TOK, refreshToken: 'R1', expiresIn: 3600 } })`. `login = (env) => env.send({ type: 'AUTH_LOGIN' }, OPTIONS_SENDER)`. 도우미 `gate()`는 `{ promise, open(value) }`를 돌려준다(`promise`는 `open(value)`를 부를 때 그 값으로 resolve 된다. 시험이 응답 시점을 정한다). 도우미 `within(p)` = `Promise.race([p, new Promise((r) => setTimeout(() => r('hung'), 1000))])`(기다리면 안 되는 것을 기다리는 구현에서 시험이 멈추지 않고 실패하게 한다). 모든 시험은 `makeEnv` 뒤 `await env.settle()`부터 한다)
1. 로그인 성공: `routes: { [TP]: tokenOk }`, `env.setAuthFlow(flowOk)` → `await login(env)`가 `{ ok: true, email: 'a@clinicbridge.co.kr', role: 'counselor' }`와 `deepEqual`. `env.authFlows.length === 1`, `Object.keys(env.authFlows[0]).sort()`가 `['interactive', 'url']`, `interactive === true`, `url`이 `P + '/api/auth/extension/start?'`로 시작. 그 주소의 `redirect_uri === REDIRECT`, `code_challenge`와 `state`가 각각 `/^[A-Za-z0-9_-]{43}$/`. `env.store().auth`의 `state 'in'`, `idToken === TOK`, `refreshToken === 'R1'`, `email`, `name === '김상담'`, `role 'counselor'`.
2. 토큰 요청의 모양: 1번과 같은 흐름에서 `env.calls`가 2건(첫째는 `GET /api/health`. 이 파일의 시험 환경은 따로 정하지 않으면 여기에 200으로 답한다), 둘째가 `url === TP`, `method 'POST'`, `headers`가 `{ 'Content-Type': 'application/json' }`와 `deepEqual`, `Object.keys(body).sort()`가 `['code', 'codeVerifier', 'redirectUri']`, `body.code === 'C1'`, `body.redirectUri === REDIRECT`, `body.codeVerifier`가 `/^[A-Za-z0-9_-]{43}$/`이고 `require('node:crypto').createHash('sha256').update(body.codeVerifier).digest('base64url')`이 주소의 `code_challenge`와 같다.
3. 응답에 토큰이 없다: 로그인 성공 뒤 `JSON.stringify(로그인 응답)`과 `JSON.stringify(await env.send({ type: 'GET_SERVER_STATUS' }, OPTIONS_SENDER))`에 `TOK`도 `'R1'`도 `'idToken'`도 `'refreshToken'`도 들어 있지 않다.
4. 보낸 곳 검사: `env.send({ type: 'AUTH_LOGIN' }, env.tabSender(1))`과 `AUTH_LOGOUT`이 `{ ok: false, code: 'REJECTED' }`이고 `env.authFlows.length === 0` · `GET_SERVER_STATUS`는 `env.tabSender(1)`에서도 `ok === true`.
5. 창을 닫음: `setAuthFlow`를 부르지 않는다(가짜가 reject 한다) → `{ ok: false, code: 'LOGIN_FAILED' }`와 `deepEqual`, 나간 요청은 `/api/health`뿐, `env.store().auth`가 `{ state: 'out' }`와 `deepEqual`.
6. 돌아온 주소가 틀림: 다음 각각에서 `LOGIN_FAILED`이고 나간 요청은 `/api/health`뿐 — `state`를 `'WRONG'`으로 바꿔 돌려줌 · `REDIRECT + '?error=access_denied&state=' + 진짜 state` · `REDIRECT + '?state=' + 진짜 state`(code 없음) · `'https://evil.example/auth?code=C1&state=' + 진짜 state` · `REDIRECT + 'EVIL?code=C1&state=' + 진짜 state`(앞부분만 같은 주소) · `undefined`를 돌려줌.
7. 토큰 교환의 실패: `env.setAuthFlow(flowOk)`와 함께 경로를 바꿔 가며 — `() => ({ status: 403, json: { error: { code: 'FORBIDDEN' } } })` → `{ ok: false, code: 'FORBIDDEN' }` · `() => ({ status: 0 })` → `SERVER_DOWN` · `() => ({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } })` → `LOGIN_FAILED` · `() => ({ status: 400, json: { error: { code: 'VALIDATION' } } })` → `LOGIN_FAILED` · `() => ({ status: 500, json: { error: { code: 'INTERNAL' } } })` → `SERVER_DOWN`(계정 탓을 하지 않는다) · `() => ({ status: 200, json: { idToken: TOK, expiresIn: 3600 } })`(갱신 토큰 없음) → `LOGIN_FAILED`. 여섯 경우 모두 뒤에 `env.store().auth`가 `{ state: 'out' }`.
8. 권한이 꺼져 있으면 창을 열지 않는다: `env.deny('https://inbound.invalid/*')` → `{ ok: false, code: 'PERMISSION_OFF' }`, `env.authFlows.length === 0`, `env.calls.length === 0`. 서버가 답하지 않을 때도 같다: `/api/health`가 멈춘 채 `runTimers((t) => t.ms === 10000)` → `SERVER_DOWN`, `env.authFlows.length === 0`, 서버가 살아난 뒤 다시 누르면 로그인된다 · `/api/health`의 네트워크 오류·본문 없는 200·404는 `SERVER_DOWN`, 그 사이 권한이 꺼졌으면 `PERMISSION_OFF`.
9. 만료 상태에서: `makeEnv({ auth: EXPIRED, settings: { slackEnabled: false } })` → 로그인이 실패하면(창 닫음) `env.store().auth`가 `EXPIRED`와 `deepEqual` → `setAuthFlow(flowOk)` + `tokenOk`로 다시 하면 `state 'in'`이고 `await env.settle()` 뒤 `env.badgeTexts`의 마지막이 `''`, `env.titles`의 마지막이 `'Meta Inbox Helper'`.
10. 한 번에 하나: `routes: { [TP]: tokenOk }`, `g = gate()`, `env.setAuthFlow(() => g.promise)` → `p1 = login(env)`, `p2 = login(env)`, `await env.settle()` → `env.authFlows.length === 1` → `g.open(flowOk(env.authFlows[0]))` → 두 결과가 같은 `{ ok: true, … }` → 그 뒤 한 번 더 로그인하면 `env.authFlows.length === 2`이고 두 시작 주소의 `state`와 `code_challenge`가 서로 다르다.
11. 로그인 중 로그아웃: `routes: { [TP]: tokenOk, [LP]: () => new Promise(() => {}) }`(토큰 교환은 성공하고, 폐기 요청은 멈춘다), `g = gate()`, `env.setAuthFlow(() => g.promise)`, `p = login(env)`, `await env.settle()`로 창을 붙잡아 둔 채 `await env.send({ type: 'AUTH_LOGOUT' }, OPTIONS_SENDER)` → 이때 나간 요청은 `/api/health`뿐(저장된 토큰이 없어 로그아웃이 보낼 것이 없다) → `g.open(flowOk(env.authFlows[0]))` → `await within(p)`가 `{ ok: false, code: 'LOGIN_FAILED' }`와 `deepEqual`(폐기를 기다리지 않는다) → `await env.settle()` 뒤 `env.store().auth`가 `{ state: 'out' }`이고(토큰을 받았어도 저장하지 않는다) `env.calls.map((c) => c.url)`이 `[/api/health, TP, LP]`와 `deepEqual`, 셋째의 `body`가 `{ refreshToken: 'R1' }`(버린 토큰을 한 번만 폐기한다). `/api/health`를 기다리는 사이에 온 로그아웃과 로그인이 저장된 바로 뒤에 온 로그아웃도 로그아웃된 채로 끝난다.
12. 로그아웃: `makeEnv({ auth: IN(), priceCache: { items: [{ id: 'p1' }], fetchedAt: 5 }, inboundQueue: [{ id: 'q1', createdAt: 7 }], inboundState: { sentNamed: 3, lastOkAt: 9 } }, { routes: { [LP]: () => ({ status: 204 }) } })` → 응답 `{ ok: true }`와 `deepEqual`. `env.store().auth`가 `{ state: 'out' }`, `priceCache`가 `{ items: [], fetchedAt: 0 }`와 `deepEqual`, `inboundQueue`와 `inboundState`는 넣은 그대로. `env.calls`가 1건: `url === LP`, `method 'POST'`, `body`가 `{ refreshToken: 'R1' }`, `headers`에 `Authorization`이 없다.
13. 서버가 죽어도 로그아웃된다: `[LP]: () => ({ status: 0 })` → `{ ok: true }`, `auth`는 `out` · `[LP]: () => ({ status: 500 })`도 같다 · `makeEnv({ auth: IN() }, { timers: true, routes: { [LP]: (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))) } })`에서 `p = env.send(AUTH_LOGOUT)`, `await env.settle()` → 이때 이미 `env.store().auth`가 `{ state: 'out' }`이고 `env.timers`에 `ms === 3000`이 있다 → `await env.runTimers((t) => t.ms === 3000)` → `await p`가 `{ ok: true }` · 이미 `out`인 상태에서 로그아웃하면 `{ ok: true }`이고 `env.calls.length === 0`.
14. `GET_SERVER_STATUS`, 처음 상태: `makeEnv({})` → 응답이 `{ ok: true, auth: 'out', email: null, role: null, queued: 0, oldestQueuedAt: null, sentNamed: 0, sentUnnamed: 0, dropped: 0, rejected: 0, clockSkewMs: 0, lastOkAt: 0, lastFailCode: null, permission: true }`와 `deepEqual`. `env.calls.length === 0`.
15. `GET_SERVER_STATUS`, 값이 있을 때: `auth: IN({ role: 'admin' })`, `inboundQueue: [{ id: 'a', createdAt: 900 }, { id: 'b', createdAt: 500 }]`, `inboundState`에 `sentNamed: 4, sentUnnamed: 2, dropped: 1, rejected: 3, clockSkewMs: -1200, lastOkAt: 1000, lastFailAt: 2000, lastFailCode: 'SERVER_DOWN'` → `auth 'in'`, `email 'a@clinicbridge.co.kr'`, `role 'admin'`, `queued 2`, `oldestQueuedAt 500`, 숫자들이 그대로, `lastFailCode 'SERVER_DOWN'` · `lastOkAt: 3000`으로 바꾸면 `lastFailCode === null` · `env.deny('https://inbound.invalid/*')` 뒤 `permission === false` · `auth: EXPIRED`면 `auth 'expired'`이고 `email`이 남아 있다.

`test/settings.test.js`(끝에 1건을 더한다)
16. `isAllowed`: `'AUTH_LOGIN'`과 `'AUTH_LOGOUT'`은 `'options'`에서 `true`, `'content'`와 `'reject'`에서 `false` · `'GET_SERVER_STATUS'`는 `'options'`와 `'content'`에서 `true`, `'reject'`에서 `false` · 이미 있던 `'GET_STATUS'`는 `'content'`에서 여전히 `false`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/sw-auth.test.js` → 15 pass.
- `node --test extension/test/sw-refresh.test.js extension/test/sw-server.test.js extension/test/sw-seams.test.js` → 40 pass.
- `node --test extension/test/*.test.js` → 420 pass, 0 fail(404 + 16).
- `grep -c "launchWebAuthFlow" extension/sw/auth.js` → 1.

**범위 밖.** 설정 화면(Task 8–10), `manifest.json`의 `identity` 권한(Task 11. 그 전에는 실제 Chrome에서 `chrome.identity`가 없어 로그인이 `LOGIN_FAILED`로 끝난다), 설정 화면에서 로그인 창을 여는 대안(미룬 D2), 인입 대기열을 채우는 것(3단계. 여기서는 읽기만 한다).

**커밋**

```bash
git add extension/sw/auth.js extension/lib/settings.js extension/test/sw-auth.test.js extension/test/settings.test.js
git commit -m "Add extension login, logout and server status messages"
```

### Task 8: 서버 칩·6단계·5곳의 판정과 설정 화면 순수 함수 (구조 문서 2.5)

**목표.** `lib/status.js`에 서버 칩 판정, 로그인 단계(6단계), 사이트 다섯 곳을 더하고, `options/helpers.js`에 로그인 카드와 표시 글을 만드는 순수 함수를 더한다. 화면의 모양(HTML·CSS)은 건드리지 않는다. `options/options.js`는 한 줄만 고쳐, 단계가 여섯으로 늘어도 이 커밋의 화면이 지금과 똑같이 돌게 한다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/lib/status.js`(전체 83줄), `extension/lib/serverconfig.js`(전체), `extension/lib/badge.js` 1–2줄(Node에서 다른 `lib` 파일을 읽는 방식).
- `extension/options/helpers.js` 1–12줄(`SECTIONS`, `SECTION_NAMES`, `sectionFromHash`, `isSection`), 66–74줄(`hostOf`, `missingOrigins`), 135–144줄(내보내는 방식).
- `extension/options/options.js` 189–213줄(`renderSteps`)만.
- `extension/test/status.test.js` 1–19줄(`ALL_ON`, `base`, `off`, `pick`), 102–117줄(`steps:` 시험 3건), `extension/test/options-helpers.test.js` 1–14줄(모양).
- 구조 문서 "7-5" 표의 `lib/status.js` 줄(줄 554), "7-4" 표의 `GET_SERVER_STATUS` 줄(줄 540).

**만들거나 고칠 파일**
- 고침: `extension/lib/status.js`, `extension/options/helpers.js`, `extension/options/options.js`(`renderSteps`의 한 줄), `extension/test/status.test.js`, `extension/test/options-helpers.test.js`

**인터페이스**

```js
// 입력. 설정 화면이 GET_STATUS 응답에 GET_SERVER_STATUS 응답을 붙여 넘긴다(Task 10). 읽지 못했으면 server 는 null
// st.server = { auth: 'out' | 'in' | 'expired', email, role, permission: boolean, lastFailCode, … } | null
// st.permissions[서버 패턴] = st.server.permission   (withServer 가 넣는다)

// lib/status.js
HOST_ORIGINS                 // 지금 그대로 네 곳(GET_STATUS 가 쓴다. 바꾸지 않는다)
siteOrigins()                // 다섯 곳: HOST_ORIGINS 의 복사본 + MBX.SERVER_ORIGIN_PATTERN. 서버 패턴을 못 찾으면 네 곳
serverStatus(st)             // { tone, label, section }
startSteps(st)               // 여섯 개: ids = ['permissions', 'webhook', 'account', 'deepl', 'slackTest', 'login']

// options/helpers.js
SECTIONS = ['start', 'slack', 'translate', 'quick', 'server', 'help']
SECTION_NAMES.server = '로그인·기록'
hostOf(origin)               // 'http://localhost/*' → 'localhost' (http 도 뗀다)
withServer(st, sv, pattern, allowed)  // 새 객체: st 의 복사본 + server: sv || null + permissions 의 복사본에 [pattern] 을 더한 것
roleLabel(role)              // 'admin' → '관리자', 그 밖 → '상담사'
roleLine(role)               // 아래 글
loginStepText(server)        // 시작하기 6단계의 설명 글
loginRowText(server)         // 현재 상태의 "로그인" 줄 → { tone, text }
loginCardModel(server, busy) // busy = null | 'login' | 'logout' → 아래 모양
loginErrorText(code)         // 로그인 실패 글

// loginCardModel 이 돌려주는 객체(키는 이 열 개, 순서 그대로)
{ mode: 'in' | 'out' | 'expired' | 'unavailable', showExpired, sub, email, roleLine, avatar,
  loginLabel, loginDisabled, logoutLabel, logoutDisabled }
```

**화면 글자(그대로 쓴다)**

| 어디 | 글자 |
| --- | --- |
| 서버 칩 | `확인 불가`, `로그인 필요`, `권한 필요`, `연결 안 됨`, `로그인됨` |
| `roleLine('counselor')` | `상담사 · 예약 등록·수정·상태 변경·매출 입력` |
| `roleLine('admin')` | `관리자 · 예약 등록·수정·상태 변경·매출 입력·예약 삭제` |
| `loginStepText`, 로그인됨 | `<email> · <roleLabel>` (예: `a@clinicbridge.co.kr · 상담사`) |
| `loginStepText`, 로그인 전·만료 | `인입 기록과 예약 등록에 필요합니다. 건너뛰어도 알림과 번역은 동작합니다.` |
| `loginStepText`, `server` 없음 | `로그인 상태를 확인하지 못했습니다.` |
| `loginRowText` | 로그인됨 `{ tone: 'green', text: <email> }` · 만료 `{ tone: 'red', text: '만료됨 · 다시 로그인하세요' }` · 로그인 전 `{ tone: 'gray', text: '로그인 안 됨' }` · `server` 없음 `{ tone: 'gray', text: '확인 불가' }` |
| 카드 `sub`, 로그인됨 | `로그인한 동안 인입 기록과 예약 등록을 씁니다.` |
| 카드 `sub`, 로그인 전·만료 | `회사 Google 계정(@clinicbridge.co.kr)으로 로그인합니다. 로그인하지 않아도 Slack 알림, 번역, 빠른 메시지는 그대로 동작하고, 인입 전송과 예약 등록만 멈춥니다.` |
| 카드 `sub`, `server` 없음 | `로그인 기능을 불러오지 못했습니다. 확장 프로그램을 다시 로드한 뒤 이 화면을 새로고침하세요.` |
| `loginLabel` | `Google로 로그인` · 만료면 `Google로 다시 로그인` · `busy === 'login'`이면 `로그인 창을 여는 중…` |
| `logoutLabel` | `로그아웃` · `busy === 'logout'`이면 `로그아웃하는 중…` |
| `loginErrorText('FORBIDDEN')` | `회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.` |
| `loginErrorText('LOGIN_FAILED')` | `로그인을 끝내지 못했습니다. 회사 Google 계정인지, 서버에 연결되는지 확인한 뒤 다시 시도하세요.` |
| `loginErrorText('SERVER_DOWN')` | `서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.` |
| `loginErrorText('PERMISSION_OFF')` | `서버 주소의 사이트 액세스 권한이 꺼져 있습니다. 시작하기에서 허용하세요.` |
| `loginErrorText(그 밖)` | `로그인하지 못했습니다. 다시 시도하세요.` |

`LOGIN_FAILED`의 글이 계정과 서버를 함께 확인하라고 적는 까닭: 로그인 창이 떠 있는 동안 서버가 꺼지면 로그인 창 단계에서 실패해 이 code가 된다(실제 Chrome에서 확인). 누르기 전부터 꺼져 있으면 `SERVER_DOWN`이다(Task 7). 목업에 없어 이 계획이 정한 글이고 **사용자가 나중에 본다**("사람이 확인할 것" 12번). 구현 세션은 그대로 쓴다.

**지킬 것**
1. `HOST_ORIGINS`, `detectStatus`, `slackStatus`, `translateStatus`, `PERMISSION_OFF`, `originPatternFor`는 바꾸지 않는다.
2. 서버 패턴은 부를 때마다 찾는다: `root.SERVER_ORIGIN_PATTERN`이 있으면 그것, 없고 Node면(`typeof module !== 'undefined' && module.exports`) `require('./serverconfig.js').SERVER_ORIGIN_PATTERN`, 둘 다 아니면 `null`. 파일이 읽히는 순간에 읽지 않는다(service worker에서는 `lib/status.js`가 `lib/serverconfig.js`보다 먼저 읽힌다).
3. `serverStatus(st)`는 위에서부터 처음 맞는 줄을 쓴다.

   | 차례 | 조건 | tone, label, section |
   | --- | --- | --- |
   | 1 | `st.server`가 없다 | `gray`, `확인 불가`, `server` |
   | 2 | `st.server.auth !== 'in'` | `red`, `로그인 필요`, `server` |
   | 3 | `st.server.permission !== true` | `red`, `권한 필요`, `start` |
   | 4 | `st.server.lastFailCode === 'SERVER_DOWN'` | `red`, `연결 안 됨`, `server` |
   | 5 | 그 밖 | `green`, `로그인됨`, `server` |

4. `startSteps(st)`
   - `permissions`: `siteOrigins()`의 모든 곳이 `st.permissions`에서 `true`일 때 `done`.
   - `account`: `st.server`의 `auth`가 `'in'`이나 `'expired'`면 건너뛸 수 없다(Slack을 꺼도 `skip`이 되지 않고 `assetId`가 없으면 `todo`). 그 밖에는 지금과 같다.
   - `login`: `st.server && st.server.auth === 'in'`이면 `done`, 아니면 `todo`. `skip`이 되지 않는다.
   - 나머지 단계와 `step()`의 규칙은 지금과 같다.
5. `withServer(st, sv, pattern, allowed)`: 인자를 바꾸지 않는다. `pattern`이 글자일 때만 `permissions[pattern]`을 넣고 그 값은 `sv ? sv.permission === true : allowed !== false`. `allowed`는 서버 상태를 읽지 못했을 때 설정 화면이 직접 물은 사이트 액세스다(Task 10의 7번). 그것도 물을 수 없으면 허용으로 본다.
6. `loginCardModel(server, busy)`
   - `mode`: `server`가 없으면 `'unavailable'`, 아니면 `server.auth`(`'in'`·`'expired'`가 아닌 값은 `'out'`).
   - `showExpired`: `mode === 'expired'`. `email`·`roleLine`·`avatar`: `mode === 'in'`일 때만 채우고 아니면 `''`. `avatar`는 이메일 첫 글자의 대문자(이메일이 비면 `'?'`).
   - `loginDisabled`: `busy !== null || mode === 'unavailable'`. `logoutDisabled`: `busy !== null`.
7. `options/helpers.js`의 새 함수는 `api` 객체에 더해 내보낸다. DOM·`chrome`을 쓰지 않는다. `fetch(`, `XMLHttpRequest`, `idToken`, `refreshToken`, `launchWebAuthFlow`는 주석에도 쓰지 않는다(Task 10의 시험이 이 파일의 글자를 찾는다).
8. `options/options.js`의 `renderSteps` 첫 줄 `const steps = MBX.startSteps(st);`을 `const steps = MBX.startSteps(st).filter(function (s) { return $('step-' + s.id); });`로 바꾼다. 그 줄만 바꾸고 줄 수를 늘리지 않는다(Task 10이 줄 번호로 찾는다).
   - 까닭: `step-login` 자리는 Task 10이 만든다. 고치지 않으면 `li`가 `null`이라 `renderStatus`가 거기서 던지고, 현재 상태와 Slack·번역 메뉴의 상태 표시가 멈춘다.
   - 이렇게 하면 자리가 없는 단계를 그리지도 세지도 않아, 이 커밋의 화면이 지금과 같다(다섯 단계, `5 / 5 완료`면 완료 카드). `forEach` 안에서 `if (!li) return;`으로 넘기면 던지지는 않지만 `5 / 6 완료`에서 멈추고 완료 카드가 뜨지 않으므로 쓰지 않는다(2026-12-16에 시제품으로 견주었다).
   - 사이트도 네 곳 그대로다. `options.html`이 아직 `serverconfig.js`를 읽지 않아 `siteOrigins()`가 네 곳을 돌려준다(2번).

**고칠 기존 시험** (`test/status.test.js`. 이것만 고친다)
- `ALL_ON`에 `'https://inbound.invalid/*': true`를 더한다.
- `base`의 기본값에 `server: { auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor', permission: true, lastFailCode: null }`을 더한다.
- `steps: all done when every condition holds` → 기대값을 `'done'` 여섯 개로.
- `steps: missing permission, webhook, account, key, test each leave that step open` → 그대로 두고 끝에 `assert.equal(S.startSteps(base({ server: null }))[5].state, 'todo');` 한 줄을 더한다.
- `steps: Slack off marks 2, 3, 5 as skipped …` → 넘기는 객체에 `server: { auth: 'out', permission: true }`를 더하고 기대값을 `['done', 'skip', 'skip', 'todo', 'skip', 'todo']`로.

**먼저 쓸 시험**

`test/status.test.js`(끝에 6건을 더한다. `SERVER = 'https://inbound.invalid/*'`, `sv = (o) => base({ server: Object.assign({}, base().server, o) })`)
1. `siteOrigins()`가 `S.HOST_ORIGINS.concat([SERVER])`와 `deepEqual`이고 길이 5 · `S.HOST_ORIGINS.length === 4` · 돌려받은 배열에 `push` 해도 `S.HOST_ORIGINS.length`와 다음 `siteOrigins().length`가 그대로다.
2. `serverStatus`: `pick(S.serverStatus(base({ server: null })))`이 `['gray', '확인 불가']` · `sv({ auth: 'out' })` → `['red', '로그인 필요']`, `section 'server'` · `sv({ auth: 'expired' })` → `['red', '로그인 필요']`.
3. `serverStatus`: `sv({ permission: false })` → `['red', '권한 필요']`, `section 'start'` · `sv({ lastFailCode: 'SERVER_DOWN' })` → `['red', '연결 안 됨']`, `section 'server'` · `base()` → `['green', '로그인됨']`, `section 'server'` · `sv({ lastFailCode: 'RATE_LIMITED' })` → `green`.
4. 차례: `sv({ auth: 'out', permission: false, lastFailCode: 'SERVER_DOWN' })` → `로그인 필요` · `sv({ permission: false, lastFailCode: 'SERVER_DOWN' })` → `권한 필요`.
5. 단계의 id와 로그인 단계: `S.startSteps(base()).map((s) => s.id)`가 `['permissions', 'webhook', 'account', 'deepl', 'slackTest', 'login']` · `sv({ auth: 'out' })`, `sv({ auth: 'expired' })`, `base({ server: null })` 각각에서 `[5].state === 'todo'` · `base({ slackEnabled: false, server: { auth: 'out', permission: true } })`에서도 `[5].state === 'todo'`(건너뛰지 않는다).
6. 서버와 다른 단계: `S.startSteps(base({ permissions: off(SERVER) }))[0].state === 'todo'` · Slack을 끄고 `assetId: ''`일 때 `[2].state`가 `server.auth`별로 `'in'` → `'todo'`, `'expired'` → `'todo'`, `'out'` → `'skip'`, `server: null` → `'skip'` · 같은 넷에서 `[1].state`는 늘 `'skip'`.

`test/options-helpers.test.js`(끝에 7건을 더한다)
7. `H.SECTIONS`가 `['start', 'slack', 'translate', 'quick', 'server', 'help']`와 `deepEqual` · `H.SECTION_NAMES.server === '로그인·기록'` · `H.sectionFromHash('#server') === 'server'` · `H.isSection('account') === false` · `H.sectionFromHash('#account') === 'start'`.
8. `H.hostOf('http://localhost/*') === 'localhost'` · `H.hostOf('https://inbound.invalid/*') === 'inbound.invalid'` · `H.hostOf('https://hooks.slack.com/*') === 'hooks.slack.com'`.
9. `withServer`: `st = { assetId: 'A1', permissions: { a: true } }`, `sv = { auth: 'in', permission: false }` → 결과의 `server`가 `sv`와 `deepEqual`, `permissions`가 `{ a: true, P: false }`(패턴 `'P'`), `assetId === 'A1'`, `st`는 그대로(`st.server === undefined`, `st.permissions`의 키가 하나) · `sv.permission: true` → `true` · `sv`가 `null` → `server === null`, `permissions.P`는 `allowed`가 `false`면 `false`, `true`거나 없으면 `true` · `sv`가 있으면 `allowed`를 보지 않는다 · `pattern`이 `null` → `permissions`가 `{ a: true }`와 `deepEqual` · `st.permissions`가 없어도 던지지 않는다.
10. `roleLabel('admin') === '관리자'`, `roleLabel('counselor') === '상담사'`, `roleLabel(undefined) === '상담사'` · `roleLine` 두 값이 위 표와 같다 · `loginStepText({ auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor' }) === 'a@clinicbridge.co.kr · 상담사'` · `loginStepText({ auth: 'out' })`, `loginStepText({ auth: 'expired', email: 'a@x' })`가 위 표의 로그인 전·만료 글, `loginStepText(null)`이 `server` 없음의 글.
11. `loginRowText`: 네 경우가 위 표의 객체와 `deepEqual`(`{ auth: 'in', email: 'a@clinicbridge.co.kr' }`, `{ auth: 'expired', email: 'a@clinicbridge.co.kr' }`, `{ auth: 'out' }`, `null`).
12. `loginCardModel`: `({ auth: 'in', email: 'kim@clinicbridge.co.kr', role: 'admin' }, null)`이 `{ mode: 'in', showExpired: false, sub: '로그인한 동안 인입 기록과 예약 등록을 씁니다.', email: 'kim@clinicbridge.co.kr', roleLine: '관리자 · 예약 등록·수정·상태 변경·매출 입력·예약 삭제', avatar: 'K', loginLabel: 'Google로 로그인', loginDisabled: false, logoutLabel: '로그아웃', logoutDisabled: false }`와 `deepEqual` · `busy: 'logout'`이면 `logoutLabel '로그아웃하는 중…'`, `logoutDisabled true` · `({ auth: 'out' }, null)` → `mode 'out'`, `showExpired false`, `email ''`, `avatar ''`, `loginLabel 'Google로 로그인'`, `loginDisabled false`, `sub`가 표의 로그인 전 글 · `({ auth: 'expired', email: 'a@x' }, null)` → `mode 'expired'`, `showExpired true`, `loginLabel 'Google로 다시 로그인'`, `email ''` · `({ auth: 'out' }, 'login')` → `loginLabel '로그인 창을 여는 중…'`, `loginDisabled true` · `(null, null)` → `mode 'unavailable'`, `loginDisabled true`, `sub`가 표의 "불러오지 못했습니다" 글 · `({ auth: 'in', email: '' }, null).avatar === '?'`.
13. `loginErrorText`: `'FORBIDDEN'`, `'LOGIN_FAILED'`, `'SERVER_DOWN'`, `'PERMISSION_OFF'`가 위 표의 글과 같고, `'REJECTED'`, `undefined`, `'INTERNAL'`은 모두 `'로그인하지 못했습니다. 다시 시도하세요.'`.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/status.test.js extension/test/options-helpers.test.js` → 고치기 전의 수 + 13이 통과한다.
- `node --test extension/test/*.test.js` → 433 pass, 0 fail(420 + 13).
- `node --test extension/test/background.test.js` → 그대로 통과한다(`GET_STATUS`의 `permissions`는 네 곳이다).
- `node --check extension/options/options.js` → 오류 없음. `grep -cF "MBX.startSteps(st).filter(" extension/options/options.js` → 1. `git diff --numstat extension/options/options.js` → `1	1`(한 줄만 바뀌었다). 화면의 DOM 시험이 없어 이 세 가지로 본다.

**범위 밖.** `options.html`·`options.css`와 `options.js`의 나머지(Task 10. 그때까지 주소에 `#server`를 직접 넣으면 빈 화면이 나온다. 그리로 가는 메뉴나 버튼은 아직 없다), 로그인 카드의 조작(Task 9), `background.js`.

**커밋**

```bash
git add extension/lib/status.js extension/options/helpers.js extension/options/options.js extension/test/status.test.js extension/test/options-helpers.test.js
git commit -m "Add server status, the login step and login card helpers"
```

### Task 9: options/server.js, 로그인 카드 조작 (구조 문서 2.5)

**목표.** 설정 화면의 로그인 카드를 그리고 [Google로 로그인]·[로그아웃]을 처리하는 작은 조작기를 만든다. 요소와 메시지 보내는 함수를 밖에서 받아 Node에서 가짜 요소로 시험한다. 화면에 붙이는 것은 Task 10이다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/options/helpers.js`에서 함수 `loginCardModel`, `loginErrorText`(Task 8이 만들었다)와 파일 끝의 내보내는 방식(`const api = {` 부터 끝까지).
- 구조 문서 "7-4" 표의 `AUTH_LOGIN`·`AUTH_LOGOUT` 줄(줄 539).

**만들 파일**
- `extension/options/server.js`, `extension/test/options-server.test.js`

**인터페이스**

```js
// 내보내기: Node 는 module.exports = { createServerCard }, 브라우저는 self.MBX_OPT_SERVER = { createServerCard }
createServerCard({ els, send, H, onChanged })   // → { render(server) }

// els: 요소 열두 개(Task 10 이 같은 열쇠로 넘긴다)
//   expired(만료 안내), sub(설명 글), boxIn(로그인됨 줄), av, email, role, logout(버튼),
//   boxOut(로그인 전·만료 줄), login(버튼), loginText(버튼 안의 글), logoutExpired(만료일 때만 보이는 로그아웃 버튼), result(결과 글)
// send(msg): Promise<응답>   — 설정 화면은 chrome.runtime.sendMessage 를 넘긴다
// H: options/helpers.js 의 api (loginCardModel, loginErrorText 를 쓴다)
// onChanged(): 로그인·로그아웃이 끝난 뒤(성공이든 실패든) 한 번 부른다. 설정 화면이 상태를 다시 읽는다
// render(server): GET_SERVER_STATUS 응답 또는 null. 10초마다, 그리고 상태가 바뀔 때 불린다
```

**지킬 것**
1. 이 파일은 `document`, `chrome`, `fetch`, `self.MBX`를 쓰지 않는다. 받은 요소의 `hidden`, `textContent`, `disabled`, `className`, `addEventListener('click', …)`만 쓴다(`classList`·`innerHTML`·`dataset`을 쓰지 않는다. 시험의 가짜 요소가 그 다섯만 가진다). `fetch(`, `chrome.`, `document.`, `idToken`, `refreshToken`은 **주석에도 쓰지 않는다**(시험 8이 파일의 글자를 찾으므로 주석도 걸린다).
2. 안의 상태 셋: `server`(마지막으로 받은 값, 처음엔 `null`), `busy`(`null` | `'login'` | `'logout'`), `message`(`{ text, error, from, code, auth }`, 비었을 때와 처음은 `{ text: '', error: false, from: null, code: null, auth: null }`. `from`은 어느 동작의 글인지다: `'login'` | `'logout'`. `auth`는 누른 때의 로그인 상태다).
3. 그리기(`paint`): `m = H.loginCardModel(server, busy)`로
   - `els.expired.hidden = !m.showExpired` · `els.sub.textContent = m.sub`
   - `els.boxIn.hidden = m.mode !== 'in'` · `els.boxOut.hidden = m.mode === 'in'`
   - `els.av.textContent = m.avatar` · `els.email.textContent = m.email` · `els.role.textContent = m.roleLine`
   - `els.logout.textContent = m.logoutLabel` · `els.logout.disabled = m.logoutDisabled`
   - `els.loginText.textContent = m.loginLabel` · `els.login.disabled = m.loginDisabled`
   - `els.logoutExpired.hidden = m.mode !== 'expired'`, 글과 꺼짐은 `els.logout`과 같다
   - `els.result.textContent = message.text` · `els.result.className = message.error ? 'result error' : 'result'`
4. `render(sv)`: `server = sv || null`. `message`는 그 실패가 더는 맞지 않을 때만 비운다: `from`이 `'login'`이고 `auth`가 `'in'`일 때, 또는 `from`이 `'logout'`이고 `sv`가 있는데 `auth`가 누른 때의 것과 다를 때. 그리고 `paint()`. 로그아웃에 실패하면 `auth`는 누른 때 그대로이므로(`'in'` 또는 `'expired'`), `onChanged`가 일으키는 상태 새로고침(Task 10에서 250ms 뒤)과 10초 새로고침 뒤에도 실패 글이 남는다. 다음에 버튼을 누르면 지워진다(5·6번). `busy`는 바꾸지 않는다(로그인 창이 떠 있는 동안 10초 새로고침이 와도 버튼이 다시 눌리지 않는다).
5. [로그인] 누름: `busy !== null`이면 아무것도 하지 않는다. `busy = 'login'`, `message`를 비우고 `paint()` → `r = await send({ type: 'AUTH_LOGIN' })`(reject 하면 `r = null`) → `busy = null` → `r && r.ok === true`면 `message`를 비우고, 아니면 `message = { text: H.loginErrorText(r && r.code), error: true, from: 'login', code: (r && r.code) || null, auth: auth }` → `paint()` → `onChanged()`.
6. [로그아웃] 누름(`els.logout`과 `els.logoutExpired`가 같은 일을 한다): `busy !== null`이면 아무것도 하지 않는다. `busy = 'logout'`, `message`를 비우고 `paint()` → `r = await send({ type: 'AUTH_LOGOUT' })`(reject 하면 `null`) → `busy = null` → `r && r.ok === true`가 아니면 `message = { text: '로그아웃하지 못했습니다. 다시 시도하세요.', error: true, from: 'logout', auth: 누른 때의 상태 }` → `paint()` → `onChanged()`.
7. `onChanged`가 던져도 삼킨다. 만든 직후에 `paint()`를 한 번 한다(`server`가 `null`이라 "불러오지 못했습니다" 모양이다. 설정 화면이 곧 `render`를 부른다).
8. 응답의 `email`·`role`을 따로 간직하지 않는다(다음 `render`가 준다). 토큰을 다루지 않는다.

**먼저 쓸 시험** (`test/options-server.test.js`. `H = require('../options/helpers.js')`, `{ createServerCard } = require('../options/server.js')`. 가짜 요소 `fe = () => ({ hidden: false, textContent: '', disabled: false, className: '', _h: {}, addEventListener(t, f) { this._h[t] = f; }, click() { return this._h.click ? this._h.click() : undefined; } })`. `mk(send)`는 열두 열쇠에 `fe()`를 하나씩 넣은 `els`, `changed = { n: 0 }`, `card = createServerCard({ els, send, H, onChanged: () => { changed.n++; } })`를 만들어 돌려준다. `gate()`는 `{ promise, open(v), fail(e) }`. `tick = () => new Promise((r) => setImmediate(r))`. `IN = { auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor' }`)
1. 로그인 전: `card.render({ auth: 'out' })` → `els.boxIn.hidden === true`, `els.boxOut.hidden === false`, `els.expired.hidden === true`, `els.loginText.textContent === 'Google로 로그인'`, `els.login.disabled === false`, `els.sub.textContent`가 `회사 Google 계정(@clinicbridge.co.kr)으로`로 시작, `els.result.textContent === ''`, `els.result.className === 'result'`.
2. 로그인됨: `card.render(IN)` → `els.boxIn.hidden === false`, `els.boxOut.hidden === true`, `els.email.textContent === 'a@clinicbridge.co.kr'`, `els.role.textContent === '상담사 · 예약 등록·수정·상태 변경·매출 입력'`, `els.av.textContent === 'A'`, `els.logout.textContent === '로그아웃'`, `els.logout.disabled === false`, `els.sub.textContent === '로그인한 동안 인입 기록과 예약 등록을 씁니다.'`.
3. 만료와 읽지 못함: `card.render({ auth: 'expired', email: 'a@x' })` → `els.expired.hidden === false`, `els.loginText.textContent === 'Google로 다시 로그인'`, `els.boxOut.hidden === false` · 만든 직후(`render`를 부르기 전)와 `card.render(null)` 뒤에는 `els.login.disabled === true`이고 `els.sub.textContent`가 `로그인 기능을 불러오지 못했습니다.`로 시작.
4. 로그인 누름: `g = gate()`, `sent = []`, `send = (m) => { sent.push(m); return g.promise; }`, `card.render({ auth: 'out' })` → `els.login.click()` → `els.loginText.textContent === '로그인 창을 여는 중…'`, `els.login.disabled === true`, `sent`가 `[{ type: 'AUTH_LOGIN' }]`와 `deepEqual` → 한 번 더 `els.login.click()` 해도 `sent.length === 1` → `g.open({ ok: true, email: 'a@clinicbridge.co.kr', role: 'counselor' })`, `await tick()` → `changed.n === 1`, `els.login.disabled === false`, `els.result.textContent === ''`.
5. 로그인 실패: 응답 `{ ok: false, code: 'FORBIDDEN' }` → `els.result.textContent === '회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.'`, `els.result.className === 'result error'`, `els.loginText.textContent === 'Google로 로그인'`, `changed.n === 1` · `{ ok: false, code: 'LOGIN_FAILED' }` → `로그인을 끝내지 못했습니다.`로 시작 · `send`가 reject → `'로그인하지 못했습니다. 다시 시도하세요.'`이고 버튼이 다시 눌린다(`disabled === false`).
6. 로그아웃 누름: `card.render(IN)`, `g = gate()` → `els.logout.click()` → `els.logout.textContent === '로그아웃하는 중…'`, `els.logout.disabled === true`, 보낸 것이 `[{ type: 'AUTH_LOGOUT' }]` → `g.open({ ok: true })`, `await tick()` → `changed.n === 1`, `els.logout.disabled === false`, `els.result.textContent === ''`.
7. 로그아웃 실패: `card.render(IN)` 뒤 `els.logout.click()`, 응답 `{ ok: false, code: 'REJECTED' }` → `els.result.textContent === '로그아웃하지 못했습니다. 다시 시도하세요.'`, `className === 'result error'`, `els.logout.disabled === false`, `changed.n === 1` · **그 뒤 `card.render(IN)`을 두 번 불러도 그 글과 `'result error'`가 남아 있다**(설정 화면이 상태를 다시 읽는 것과 같다. `auth`가 `'in'`이면 무조건 비우는 구현은 여기서 실패한다), `card.render(null)` 뒤에도 남고, `card.render({ auth: 'out' })` 뒤에는 `''`다 · `send`가 reject 해도 같은 글이 나오고 `card.render(IN)` 뒤에 남아 있다 · 만료 상태에서 `els.logoutExpired`를 눌러 실패한 글도 만료인 동안 남고 `out`이 되면 지워진다(이 버튼은 만료일 때만 보인다).
8. 새로고침과 섞일 때: 로그인을 누른 채(`g`가 열리지 않음) `card.render({ auth: 'out' })`를 불러도 `els.login.disabled === true`이고 글이 `로그인 창을 여는 중…` · 로그인이 `FORBIDDEN`으로 끝난 뒤 `card.render({ auth: 'out' })`를 불러도 실패 글이 남아 있고, `card.render(IN)`을 부르면 `els.result.textContent === ''` · `onChanged`가 던지는 조작기에서 로그인을 끝내도 unhandled rejection이 없다(`await tick()`이 조용히 끝난다) · `fs.readFileSync`로 읽은 `options/server.js`의 글에 `fetch(`, `chrome.`, `document.`, `idToken`, `refreshToken`이 없다.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/options-server.test.js` → 8 pass.
- `node --test extension/test/*.test.js` → 441 pass, 0 fail(433 + 8).

**범위 밖.** `options.html`에 요소를 넣고 `options.js`에서 이 조작기를 만드는 것(Task 10), 인입 기록 카드와 "서버로 보내는 것" 카드(3단계).

**커밋**

```bash
git add extension/options/server.js extension/test/options-server.test.js
git commit -m "Add the login card controller for the options page"
```

### Task 10: 설정 화면에 메뉴 "로그인·기록", 서버 칩, 6단계·5곳을 넣는다 (구조 문서 2.5)

**목표.** 설정 화면에 메뉴 "로그인·기록"과 로그인 카드, 서버 칩, 시작하기의 6단계와 다섯 곳, 현재 상태의 "로그인" 줄을 넣고 Task 8·9의 함수에 잇는다. 기존 메뉴의 동작은 바뀌지 않는다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- `extension/options/options.html`의 다음 범위만: 10–22줄(상단, `chips`), 26–34줄(메뉴), 38–88줄(시작하기: 처음 설정 카드, 현재 상태 카드), 92–96줄(`slack-perm-alert`. 경고 줄의 모양), 336–350줄(빠른 메시지의 끝, 도움말의 시작), 391–397줄(`<script>`).
- `extension/options/options.js`의 다음 범위만(1,056줄이다. 통째로 읽지 않는다): 1–10줄, 44–80줄(`setMsg`, `el`, `dot`, `setDd`), 83–113줄(`showSection`, `focusTarget`), 168–252줄(`STEP_TEXT`, `renderChip`, `renderSteps`, `renderHosts`, `renderNow`), 281–345줄(`renderStatus`, `refreshStatus`, `refreshSoon`, `initStatus`, `initPermissions`), 1036–1056줄(`init`).
- `extension/options/options.css` 28–41줄(`.chip`), 53–66줄(`nav .badge`, `.alert`), 77–88줄(`.btn`), 133–146줄(시작하기), 247–256줄(도움말).
- `extension/options/server.js`(전체. `createServerCard`의 `els` 열쇠), `extension/options/helpers.js`에서 `withServer`, `loginStepText`, `loginRowText`, `SECTIONS`.
- `extension/lib/status.js`에서 `siteOrigins`, `serverStatus`.
- 목업 `docs/superpowers/mockups/extension-update-mockup.html` 834–844줄(`optAccount`의 로그인 카드)과 855–866줄(`optStart`). 읽기만 한다.

**만들거나 고칠 파일**
- 고침: `extension/options/options.html`, `extension/options/options.js`, `extension/options/options.css`
- 만듦: `extension/test/options-page.test.js`

**넣을 마크업** (id와 글자는 그대로. 들여쓰기는 주변에 맞춘다)

① 상단 칩: `chip-translate` 버튼 바로 뒤에

```html
<button type="button" class="chip" id="chip-server" data-go="server"><span class="dot" aria-hidden="true"></span><span class="k">서버</span><span class="v">확인 중</span></button>
```

② 메뉴: `data-nav="quick"` 항목과 `data-nav="help"` 항목 사이에

```html
<li><button type="button" data-nav="server" data-go="server"><svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="6.5" r="3"/><path d="M3.5 15c.6-2.7 2.8-4 5.5-4s4.9 1.3 5.5 4"/></svg><span>로그인·기록</span><i class="badge" id="nav-server-badge" hidden><span class="vh">확인 필요</span></i></button></li>
```

③ 시작하기의 처음 설정 카드
- 설명 글을 `위에서부터 차례로 끝내면 알림, 번역, 인입 기록, 예약 등록이 모두 동작합니다.`로 바꾼다.
- `0 / 5 완료` → `0 / 6 완료`.
- `perm-help` 안의 `위 네 곳이` → `위 다섯 곳이`.
- `step-slackTest` 항목 바로 뒤에

```html
<li class="step" id="step-login"><span class="mark"></span><div><b>Google 로그인</b><small class="desc"></small></div><div class="step-act"><button type="button" class="btn sm" data-go="server">로그인하기</button></div></li>
```

④ 현재 상태 카드: `<dt>최근 오류</dt><dd id="st-error">-</dd>` 바로 뒤에 `<dt>로그인</dt><dd id="st-login">-</dd>`.

⑤ 새 메뉴 화면: 빠른 메시지 `</section>`(패널의 끝)과 `<!-- ================= 도움말 ================= -->` 사이에

```html
<!-- ================= 로그인·기록 ================= -->
<section class="panel" id="sec-server" data-section="server" aria-labelledby="h-server" hidden>
  <h1 id="h-server" tabindex="-1">로그인·기록</h1>

  <section class="card" id="card-login" aria-labelledby="h-login" hidden>
    <h2 id="h-login">로그인</h2>
    <div class="alert" id="login-expired" hidden>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 2 1.5 13.5h13Z" stroke-linejoin="round"/><path d="M8 6.5v3.2"/><circle cx="8" cy="11.6" r=".5" fill="currentColor"/></svg>
      <span><b>로그인이 만료됐습니다.</b> 다시 로그인할 때까지 인입 전송과 예약 등록이 멈춥니다. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.</span>
    </div>
    <p class="sub" id="login-sub"></p>
    <div class="acct" id="acct-in" hidden><span class="av" id="acct-av" aria-hidden="true"></span><span class="who"><b id="acct-email"></b><small id="acct-role"></small></span><button type="button" class="btn" id="btn-logout">로그아웃</button></div>
    <div class="acct" id="acct-out"><button type="button" class="btn pri lg gbtn" id="btn-login"><span class="gm" aria-hidden="true">G</span><span id="btn-login-text">Google로 로그인</span></button><button type="button" class="btn lg" id="btn-logout-expired" hidden>로그아웃</button></div>
    <p class="result" id="login-result" role="status"></p>
  </section>
</section>
```

⑥ 도움말의 첫 항목 글에서 `네 곳이 모두 "허용"인지` → `다섯 곳이 모두 "허용"인지`.

⑦ `<script>`: `../lib/slack.js` 뒤, `../lib/status.js` 앞에 `<script src="../lib/serverconfig.js"></script>`. `helpers.js` 뒤, `options.js` 앞에 `<script src="server.js"></script>`. 그 밖의 `lib` 파일(`authstate.js`, `pkce.js`, `kst.js`)은 넣지 않는다.

**`options.css`에 더할 것** (`/* ---- 도움말 ---- */` 줄 바로 앞에 `/* ---- 로그인·기록 ---- */` 묶음으로. 기존 규칙은 바꾸지 않는다)

```css
.btn.lg { height: 36px; font-size: 14px; padding: 0 14px; }
.card h2 + .alert { margin-top: 12px; }
.acct { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.acct .av { width: 36px; height: 36px; border-radius: 50%; background: var(--blue-bg); color: var(--blue); display: grid; place-items: center; font-weight: 700; flex: none; }
.acct .who { flex: 1; min-width: 160px; }
.acct .who b { display: block; overflow-wrap: anywhere; }
.acct .who small { color: var(--t2); font-size: 13px; }
.gbtn { display: inline-flex; align-items: center; gap: 8px; }
.gbtn .gm { width: 18px; height: 18px; border-radius: 50%; background: #fff; color: var(--blue); display: grid; place-items: center; font-weight: 800; font-size: 12px; }
```

좁은 창을 위해 메뉴 규칙(`nav .badge`) 뒤에 세 줄을 더한다: `nav { min-width: 0; }`, `nav .badge { position: relative; }`(메뉴 줄이 페이지를 넓히지 않고 안에서 가로로 밀린다), `nav ul { scroll-padding-inline: 120px; }`(키보드로 옮긴 메뉴가 다 보인다. 가장 넓은 메뉴보다 커야 한다).

`--blue-bg`가 `options.css`의 `:root`에 없으면 목업의 값(`extension-update-mockup.html`의 `:root`에서 `--blue-bg`를 찾는다)을 `:root`에 더한다.

**`options.js`에서 고칠 곳** (함수 이름으로 찾는다)
1. `STEP_TEXT`
   - `permissions`를 `{ done: '다섯 곳이 모두 허용되어 있습니다.', todo: '번역, Slack 알림, 로그인이 동작하려면 다섯 곳 모두 허용돼 있어야 합니다.' }`로.
   - `login: { done: '', todo: '' }`를 더한다(글은 아래 2번이 넣는다).
2. `renderSteps`: `desc`를 정하는 줄들 뒤에 `if (s.id === 'login') desc = H.loginStepText(st.server);` 한 줄. 그 밖은 그대로(단계 수는 `steps.length`로 이미 계산한다). Task 8이 첫 줄에 넣은 `.filter(…)`와 그 주석은 지워 `const steps = MBX.startSteps(st);`로 되돌린다(`step-login`이 생겨 더는 필요 없다. 남겨 두면 자리가 빠진 단계를 조용히 숨긴다).
3. `renderHosts`와 `initPermissions`: `MBX.HOST_ORIGINS` 네 군데를 모두 `MBX.siteOrigins()`로 바꾼다. 그래서 다섯째 줄(서버 주소)이 보이고 [권한 허용]이 서버 주소까지 한 번에 요청한다.
4. `renderNow`: 끝에 `const lr = H.loginRowText(st.server); setDd('st-login', lr.tone, lr.text);`.
5. 로그인 카드: 모듈 변수 `let serverCard = null;`과 함수 `initServerCard()`를 `initStatus` 앞에 더한다. `initServerCard`는 `self.MBX_OPT_SERVER`가 있을 때만
   `serverCard = self.MBX_OPT_SERVER.createServerCard({ els: { expired: $('login-expired'), sub: $('login-sub'), boxIn: $('acct-in'), av: $('acct-av'), email: $('acct-email'), role: $('acct-role'), logout: $('btn-logout'), boxOut: $('acct-out'), login: $('btn-login'), loginText: $('btn-login-text'), logoutExpired: $('btn-logout-expired'), result: $('login-result') }, send: function (m) { return chrome.runtime.sendMessage(m); }, H: H, onChanged: function () { loginFocusBack = true; refreshSoon(); } });` 모듈 변수 `let loginFocusBack = false;`를 `serverCard` 옆에 둔다(아래 6번이 쓴다).
   카드는 만들자마자 "로그인 기능을 불러오지 못했습니다"를 그리므로 마크업의 `card-login`에 `hidden`을 두고, `initStatus`의 첫 `tick`이 끝났을 때(응답이 왔든 실패했든) `$('card-login').hidden = false`로 연다. 그래서 `tick`은 `refreshStatus().catch(…)`에 `.then(function () { $('card-login').hidden = false; })`을 잇는다.
6. `renderStatus`: 번역 칩 줄 뒤에 `const sv = MBX.serverStatus(st); renderChip('chip-server', '서버', sv); $('nav-server-badge').hidden = sv.tone !== 'red' || sv.section !== 'server';`(사이트 액세스만 꺼진 것은 시작하기에서 고치므로 이 메뉴에 점을 붙이지 않는다), 그리고 끝에 `if (serverCard) serverCard.render(st.server);`. 그 바로 뒤에 `if (loginFocusBack) { loginFocusBack = false; const focused = document.activeElement; if (!focused || focused === document.body || focused.closest('[hidden]')) (!$('login-result').textContent ? $('h-server') : $('acct-in').hidden ? $('btn-login') : $('btn-logout')).focus(); }`. 누른 버튼이 꺼지거나 숨겨져 키보드 focus가 `body`로 떨어진 것을 돌려준다. 답이 아주 빠르면 브라우저가 focus를 떼기 전이라 방금 숨긴 버튼에 아직 남아 있으므로, 숨긴 곳 안에 있을 때도 돌려준다(실제 Chrome에서 확인). 실패했으면(결과 글이 있으면) 다시 누를 버튼으로, 성공했으면 화면 제목으로 보낸다(로그인 직후 Space를 눌러 로그아웃되지 않게). 사용자가 다른 곳으로 옮긴 focus는 빼앗지 않는다.
7. `refreshStatus`: `GET_STATUS` 응답 `r`을 받은 뒤(실패면 지금처럼 `null`을 돌려준다) `GET_SERVER_STATUS`를 보낸다. 응답이 `ok === true`일 때만 `sv`로 쓰고, reject 하거나 `ok`가 아니면 `sv = null`. `sv`가 `null`이고 `MBX.SERVER_ORIGIN_PATTERN`이 글자면 `await chrome.permissions.contains({ origins: [MBX.SERVER_ORIGIN_PATTERN] })`를 `allowed`로 쓴다(던지면 `true`). 이것이 없으면 사이트 액세스를 꺼 둔 채 서버 상태를 읽지 못했을 때 시작하기 1단계가 "다섯 곳이 모두 허용"이라고 틀리게 말한다. `const st = H.withServer(r, sv, MBX.SERVER_ORIGIN_PATTERN, allowed); renderStatus(st); return st;`. `lastStatus`도 이 `st`가 된다(`renderStatus`가 넣는다).
8. `initStatus`의 `storage.onChanged` 조건에 `changes.auth || changes.inboundState`를 더한다. **변경 알림을 다시 읽으라는 신호로만 쓴다**(`changes.auth.newValue`를 읽지 않는다).
9. `init()`: `initPermissions();` 뒤, `initStatus();` 앞에 `initServerCard();`.

**지킬 것**
1. 설정 화면은 `chrome.storage.local`의 `auth`를 읽지 않는다(`loadSettings`·`loadQuickReplies`가 읽는 열쇠는 그대로다). `fetch`·`XMLHttpRequest`를 쓰지 않는다. 로그인 정보는 `st.server`(= `GET_SERVER_STATUS` 응답)에서만 온다. 시험 6·8이 세거나 찾는 글자(`MBX.siteOrigins()`, `MBX.HOST_ORIGINS`, `네 곳`, `fetch(`, `XMLHttpRequest`, `idToken`, `refreshToken`, `launchWebAuthFlow`, `changes.auth.newValue`)는 주석에도 쓰지 않는다.
2. 기존 다섯 메뉴의 마크업과 동작, 기존 id는 바꾸지 않는다. 위에 적힌 글자 넷(설명 글, `0 / 6 완료`, `다섯 곳` 둘)과 `STEP_TEXT.permissions`만 바뀐다.
3. `data-go="server"`는 기존 `initNavigation`이 처리한다(새 클릭 처리기를 만들지 않는다). `showSection`은 `H.SECTION_NAMES`와 `[data-section]`으로 돌므로 고치지 않는다.
4. 사용자 글자를 `innerHTML`로 넣지 않는다(이메일은 `textContent`로 들어간다. Task 9의 조작기가 그렇게 한다).
5. 이 작업의 시험은 파일의 글자를 읽는 정적 시험이고, 시험 8만 가짜 DOM(`fakedom.js`)에서 실제 `options.html`과 스크립트를 돌려 배선을 본다. 브라우저에서 보이는 모양은 "사람이 확인할 것" 12번이고 이 작업의 완료 조건이 아니다. 보고에 "브라우저에서 열어 보지 않았다"고 적는다.

**먼저 쓸 시험** (`test/options-page.test.js`. `html`, `js`, `css`를 `fs.readFileSync`로 읽는다. `H = require('../options/helpers.js')`. `count = (s, sub) => s.split(sub).length - 1`)
1. 새 id가 `options.html`에 정확히 한 번씩 있다(`count(html, 'id="' + id + '"') === 1`): `chip-server`, `nav-server-badge`, `sec-server`, `h-server`, `card-login`, `h-login`, `login-expired`, `login-sub`, `acct-in`, `acct-av`, `acct-email`, `acct-role`, `btn-logout`, `btn-logout-expired`, `acct-out`, `btn-login`, `btn-login-text`, `login-result`, `step-login`, `st-login`.
2. 메뉴와 화면의 순서: `html`의 `data-nav="…"` 값을 나온 순서대로 모으면 `H.SECTIONS`와 `deepEqual` · `data-section="…"` 값의 순서도 `H.SECTIONS`와 같다 · `H.SECTIONS`의 각 `s`에 대해 `id="sec-<s>"`와 `id="h-<s>"`가 있다.
3. 새 화면의 자리: `html.indexOf('id="sec-quick"') < html.indexOf('id="sec-server"') < html.indexOf('id="sec-help"')` · `sec-server`의 여는 태그에 ` hidden`이 있다 · `<span>로그인·기록</span>`과 `<h1 id="h-server" tabindex="-1">로그인·기록</h1>`이 있다 · `id="card-login"`이 `sec-server`와 `sec-help` 사이에 있고 그 여는 태그에 ` hidden`이 있다 · `js`에 `$('card-login').hidden = false`가 정확히 한 번 있다.
4. 서버 칩: `id="chip-server"`가 `id="chip-translate"` 뒤, `</header>` 앞에 있다 · 그 버튼의 태그에 `data-go="server"`가 있고 이어서 `<span class="k">서버</span>`가 나온다.
5. 6단계: `html`에서 `<li class="step" id="step-…"`의 id를 순서대로 모으면 `['step-permissions', 'step-webhook', 'step-account', 'step-deepl', 'step-slackTest', 'step-login']` · `step-login` 항목 안에 `<b>Google 로그인</b>`과 `data-go="server">로그인하기</button>`이 있다 · `0 / 6 완료`가 있고 `0 / 5 완료`가 없다 · `위에서부터 차례로 끝내면 알림, 번역, 인입 기록, 예약 등록이 모두 동작합니다.`가 있다.
6. 다섯 곳: `count(html, '네 곳') === 0`, `count(js, '네 곳') === 0`, `count(html, '다섯 곳') === 2`, `js`에 `다섯 곳이 모두 허용되어 있습니다.`가 있다 · `count(js, 'MBX.HOST_ORIGINS') === 0`이고 `count(js, 'MBX.siteOrigins()') === 4`.
7. 스크립트: `html`의 `<script src="…">` 값을 순서대로 모으면 `['../lib/constants.js', '../lib/settings.js', '../lib/quickreplies.js', '../lib/slack.js', '../lib/serverconfig.js', '../lib/status.js', 'helpers.js', 'server.js', 'options.js']`와 `deepEqual`.
8. 경계: `js`와 `options/helpers.js`, `options/server.js`의 글 어디에도 `fetch(`, `XMLHttpRequest`, `idToken`, `refreshToken`, `launchWebAuthFlow`가 없다 · `js`가 `/storage\.local\.get\([^)]*auth/`에 맞지 않고 `changes.auth.newValue`가 없다 · `js`에 `'GET_SERVER_STATUS'`, `H.withServer(`, `MBX.serverStatus(`, `H.loginRowText(`, `H.loginStepText(`, `createServerCard(`가 각각 있다 · `js`에 `await chrome.permissions.contains(`와 `MBX.SERVER_ORIGIN_PATTERN, allowed)`가 있고 `MBX.startSteps(st).filter(`는 없다(`await`를 빠뜨리면 Promise가 늘 허용으로 읽힌다) · `js`에 `focused.closest('[hidden]')`과 `loginFocusBack = true; refreshSoon();`이 있다 · `createServerCard`에 넘기는 열두 열쇠(`expired:`, `sub:`, `boxIn:`, `av:`, `email:`, `role:`, `logout:`, `boxOut:`, `login:`, `loginText:`, `logoutExpired:`, `result:`)가 `js`에 있다 · 배선(가짜 DOM): 로그인됨·로그인 전·만료·사이트 액세스 꺼짐·못 읽음에서 칩, 점, 단계 수와 글, 카드를 보고, 로그인·로그아웃이 끝난 뒤 focus가 제목이나 다시 누를 버튼으로 가는지(누른 버튼이 숨겨진 채 focus를 쥔 경우 포함), 사용자가 옮긴 focus는 그대로인지 본다.
9. 글자와 모양: `html`에 `<b>로그인이 만료됐습니다.</b> 다시 로그인할 때까지 인입 전송과 예약 등록이 멈춥니다. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.`가 있다 · `<dt>로그인</dt><dd id="st-login">`이 `id="st-error"` 뒤에 있다 · `id="login-expired"`와 `id="acct-in"`의 여는 태그에 ` hidden`이 있고 `id="acct-out"`에는 없다 · `id="btn-login"`의 태그에 `class="btn pri lg gbtn"`이 있다 · `css`에 `.acct {`, `.gbtn {`, `.btn.lg {`와 좁은 창의 세 줄(`nav { min-width: 0; }`, `nav .badge { position: relative; }`, `nav ul { scroll-padding-inline: 120px; }`)이 있다.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/options-page.test.js` → 9 pass.
- `node --test extension/test/manifest.test.js` → 그대로 통과한다(운영 안내 카드가 Slack 메뉴에 있는지 보는 시험이 있다. 이 파일은 고치지 않는다).
- `node --test extension/test/*.test.js` → 450 pass, 0 fail(441 + 9).
- `node --check extension/options/options.js` → 오류 없음.

**범위 밖.** 인입 기록 카드, "서버로 보내는 것" 카드, 현재 상태의 "마지막 서버 전송"·"보내지 못한 인입" 줄, Slack 메뉴와 도움말에 더해지는 안내(모두 3단계), `manifest.json`(Task 11), `background.js`. 이 커밋부터 Task 11 전까지는 화면이 서버 주소의 허용을 묻지만 `manifest.json`에 그 host가 없어 시작하기 1단계를 끝낼 수 없다(추정. Slack·번역은 그대로다). 그래서 `extension/`은 Task 11까지 마친 뒤에 Chrome에 불러온다.

**커밋**

```bash
git add extension/options/options.html extension/options/options.js extension/options/options.css extension/test/options-page.test.js
git commit -m "Add the login and records menu to the options page"
```

### Task 11: manifest.json과 개발용 사본 도구 (구조 문서 2.6)

**목표.** `manifest.json`에 `identity` 권한과 서버 host(자리 표시)를 더하고, 서버 주소를 로컬로 바꾼 사본을 `dist/extension-dev/`에 만드는 `tools/make-dev-build.mjs`를 만든다.

**먼저 읽을 것**
- 이 계획 파일의 `## Global Constraints` 절(줄 9–39). 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다). 이 작업의 글은 아래 `## 미룬 작업` 제목 앞에서 끝난다. 그 뒤는 이 작업이 아니다.
- `extension/manifest.json`(전체 56줄), `extension/test/manifest.test.js`(전체 26줄), `extension/lib/serverconfig.js`(전체), `extension/lib/status.js`의 `siteOrigins`.
- `extension/background.js`의 첫 줄(`importScripts(…)`)과 `const SW_EXTRA_FILES = …` 한 줄(`grep -n "SW_EXTRA_FILES\|^importScripts" extension/background.js`로 찾는다. 파일을 통째로 읽지 않는다).
- 저장소 최상위 `.gitignore`에서 `dist/` 줄(이미 있다. 고치지 않는다).
- 구조 문서 "7-2" 표의 `tools/make-dev-build.mjs` 줄과 "설정 상수가 사는 곳"(줄 506, 508), "7-5" 표의 `manifest.json` 줄(줄 558).

**만들거나 고칠 파일**
- 고침: `extension/manifest.json`, `extension/test/manifest.test.js`
- 만듦: `extension/tools/make-dev-build.mjs`, `extension/test/devbuild.test.js`

**인터페이스**

```
manifest.json
  "permissions":      ["storage", "alarms", "clipboardWrite", "identity"]
  "host_permissions": 지금 네 줄 + "https://inbound.invalid/*"        (다섯째 줄로)
  그 밖의 키는 그대로. "key", "oauth2", "identity.email" 을 더하지 않는다. content_scripts 는 그대로

node extension/tools/make-dev-build.mjs [--server <주소>] [--out <폴더>]
  --server   기본 http://localhost:3000      /^(https?):\/\/([^\/:?#]+)(?::\d+)?$/ 에 맞아야 한다(끝의 '/' 와 경로 없음)
  --out      기본 <저장소 최상위>/dist/extension-dev   (저장소 최상위 = 이 파일에서 두 단계 위)
  끝나는 값  0 = 만들었다, 1 = 만들지 않았다(이유를 stderr 한 줄로)
  표시 파일  <out>/.mbx-dev-build   내용: {"server":"<주소>"} + 줄바꿈
```

**지킬 것**
1. Chrome 문서의 근거(2026-12-16에 확인): `identity` 권한은 설치 경고가 없다(https://developer.chrome.com/docs/extensions/reference/permissions-list). host 권한의 match pattern은 `http`·`https`만 되고 경로는 있어야 하지만 무시되며, `http://localhost/*`는 "Matches any localhost port"다(https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns). 그래서 개발용 사본의 host는 포트 없이 `http://localhost/*`다. 실재하지 않는 자리 표시 host로 로드되는지는 문서에 없어 사람이 확인한다.
2. `manifest.json`에서 바꾸는 것은 위 두 줄뿐이다. 서버 주소는 `lib/serverconfig.js`의 `SERVER_BASE_URL`과 이 host 한 줄, 두 곳에만 있다.
3. 도구는 Node 기본 모듈만 쓴다(`node:fs`, `node:path`, `node:url`, `node:process`). 원본 `extension/` 아래의 파일을 **절대 고치지 않는다**(읽기만 한다).
4. 도구의 차례
   - ① 인자를 읽는다. 모르는 인자나 값이 빠진 인자, 규칙에 안 맞는 `--server` → 1.
   - ② `--out`의 절대 경로가 `extension/` 폴더 자신이거나 그 안이거나, `extension/`을 품는 폴더(저장소 최상위 등)면 → 1.
   - ③ `out`이 이미 있으면: 비어 있거나 표시 파일 `.mbx-dev-build`가 있을 때만 통째로 지우고 계속한다. 표시 파일이 없고 비어 있지 않으면 아무것도 지우지 않고 → 1.
   - ④ `extension/`을 `out`으로 복사한다. 최상위의 `test/`와 `tools/`, 그리고 이름이 `.`으로 시작하는 파일은 빼놓는다.
   - ⑤ `out/lib/serverconfig.js`: 글자 `https://inbound.invalid`가 **정확히 한 번** 나와야 하고(아니면 → 1) 그것을 `--server` 값으로 바꾼다.
   - ⑥ `out/manifest.json`: `host_permissions`에 `https://inbound.invalid/*`가 정확히 한 번 있어야 하고(아니면 → 1) 그것을 `'<scheme>://<호스트>/*'`(포트를 뺀다)로 바꾼다. 2칸 들여쓰기 JSON + 줄바꿈으로 쓴다. 다른 키는 그대로다.
   - ⑦ `out` 안의 `.js`·`.json`·`.html`·`.css` 파일에 `inbound.invalid`가 남아 있으면 → 1(다른 곳에 주소를 적어 둔 것이다).
   - ⑧ 표시 파일을 쓰고, stdout에 `out`의 경로와 "chrome://extensions 에서 이 폴더를 불러온 뒤 확장 ID를 서버의 EXT_REDIRECT_URIS 에 넣으세요" 한 줄을 찍고 0.
   - ①–⑦에서 1로 끝날 때는 만들다 만 `out`을 남기지 않는다(자기가 만든 것만 지운다. ③에서 거절한 폴더는 건드리지 않는다).
5. 개발용 사본에도 `key`를 넣지 않는다. 그래서 확장 ID는 폴더 경로에 따라 정해지고, 사람이 그 ID를 서버 설정에 넣는다("사람이 확인할 것" 3번).
6. `extension/tools/`는 확장 프로그램에 실리지 않는다(`manifest.json`이 가리키지 않고, 도구가 사본에서 뺀다). `dist/`는 이미 git 제외다. 시험은 `dist/`에 쓰지 않고 임시 폴더에 쓴다.

**고칠 기존 시험** (`test/manifest.test.js`. 둘째 시험만 고친다)
- 제목을 `permissions are exactly storage, alarms, clipboardWrite, identity`로, 기대값을 `['alarms', 'clipboardWrite', 'identity', 'storage']`와 host 다섯 줄(정렬하면 `'https://api-free.deepl.com/*', 'https://api.deepl.com/*', 'https://business.facebook.com/*', 'https://hooks.slack.com/*', 'https://inbound.invalid/*'`)로 바꾼다. 첫째·셋째 시험은 그대로 둔다.

**먼저 쓸 시험**

`test/manifest.test.js`(끝에 2건을 더한다)
1. 주소가 한 곳에서 온다: `require('../lib/serverconfig.js').SERVER_ORIGIN_PATTERN`이 `m.host_permissions`에 들어 있다 · `[...require('../lib/status.js').siteOrigins()].sort()`가 `[...m.host_permissions].sort()`와 `deepEqual`.
2. 더하지 않은 것과 파일: `m.key === undefined`, `m.oauth2 === undefined`, `m.permissions`에 `'identity.email'`·`'clipboardRead'`가 없다 · `JSON.stringify(m.content_scripts)`에 `serverconfig`·`authstate`·`pkce`·`sw/`가 없다 · `background.js`의 글에서 `/const SW_EXTRA_FILES = (\[[^\]]*\]);/`로 꺼낸 배열(작은따옴표를 큰따옴표로 바꿔 `JSON.parse`)이 `['lib/serverconfig.js', 'lib/kst.js', 'lib/pkce.js', 'lib/authstate.js', 'sw/server.js', 'sw/auth.js']`와 `deepEqual`이고 그 파일이 모두 `extension/` 아래에 있다.

`test/devbuild.test.js`(`child_process.spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' })`로 돌린다. `TOOL = path.join(__dirname, '../tools/make-dev-build.mjs')`. 시험마다 `tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbx-dev-'))`를 만들고 `out = path.join(tmp, 'out')`을 쓴 뒤 `fs.rmSync(tmp, { recursive: true, force: true })`로 지운다. `EXT = path.join(__dirname, '..')`)
3. 기본값: `--out out`만 주면 `status === 0`. `out/manifest.json`의 `host_permissions`가 `['https://business.facebook.com/*', 'https://hooks.slack.com/*', 'https://api.deepl.com/*', 'https://api-free.deepl.com/*', 'http://localhost/*']`와 `deepEqual`, `permissions`와 `content_scripts`와 `name`이 원본과 `deepEqual`. `require(path.join(out, 'lib/serverconfig.js'))`의 `SERVER_BASE_URL === 'http://localhost:3000'`, `SERVER_ORIGIN_PATTERN === 'http://localhost/*'`. `out/.mbx-dev-build`의 `JSON.parse`가 `{ server: 'http://localhost:3000' }`.
4. 주소를 줌: `--server https://staging.example.com --out out` → `SERVER_BASE_URL === 'https://staging.example.com'`, host 다섯째 줄이 `'https://staging.example.com/*'` · `--server http://127.0.0.1:8080` → host가 `'http://127.0.0.1/*'`.
5. 실리는 것: `out/test`와 `out/tools`가 없다 · 원본 `manifest.json`이 가리키는 파일(`background.service_worker`, `options_ui.page`, `icons`의 셋, `content_scripts[0].js`와 `css` 전부)이 `out`에 있다 · `out/background.js`의 `SW_EXTRA_FILES`(2번과 같은 방법으로 꺼낸다)와 첫 줄 `importScripts('…', …)`의 파일이 모두 `out`에 있다 · `out/options/server.js`가 있다.
6. 자리 표시가 남지 않는다: `out`을 끝까지 돌며 `.js`·`.json`·`.html`·`.css` 파일 어디에도 `inbound.invalid`가 없다 · 원본 `extension/manifest.json`과 `extension/lib/serverconfig.js`의 글은 돌리기 전과 같다(`inbound.invalid`가 그대로 있다).
7. 틀린 주소: `--server` 값이 `localhost:3000`, `http://localhost:3000/`, `http://localhost:3000/x`, `ftp://x` 각각일 때 `status === 1`, `stderr`가 비어 있지 않고 `out`이 생기지 않는다 · `--server`만 주고 값이 없어도, 모르는 인자 `--nope`를 줘도 1.
8. 남의 폴더를 지우지 않는다: `out`을 미리 만들고 `keep.txt`를 넣은 뒤 돌리면 `status === 1`이고 `keep.txt`가 남아 있으며 `out/manifest.json`이 없다 · 빈 `out`을 미리 만들면 0 · 한 번 만든 `out`에 `stale.txt`를 넣고 다시 돌리면 0이고 `stale.txt`가 없다.
9. 원본 안에는 만들지 않는다: 도구와 원본을 임시 폴더에 복사한 사본 저장소에서 돌린다(**진짜 `extension/`을 `--out`으로 주는 시험을 쓰지 않는다.** 도구의 검사가 한 줄만 틀려도 시험이 원본을 지운다). 사본의 `extension/tools/x-devbuild-test`, `extension/`, 그 윗폴더일 때 `status === 1`이고, 첫째 경로가 생기지 않았고, 사본의 파일이 그대로다.

**돌릴 명령과 기대 결과** (저장소 최상위에서)
- `node --test extension/test/manifest.test.js extension/test/devbuild.test.js` → 12 pass(기존 3 + 새 9).
- `node --test extension/test/*.test.js` → 459 pass, 0 fail(450 + 9).
- `node extension/tools/make-dev-build.mjs` → 0으로 끝나고 `dist/extension-dev/manifest.json`이 있다. `git status --short dist/`가 아무것도 내지 않는다(git 제외). 이 폴더는 커밋하지 않는다.
- `git status --short extension/`에 이 작업의 네 파일만 있다(새 폴더는 `extension/tools/` 한 줄로 보인다).

**보고에 적을 것.** 실제 Chrome에 올려 보지 않았다. 로그인 한 바퀴(로컬 서버 + `dist/extension-dev/`)는 사람이 한다(이 계획 파일 위쪽의 "사람이 확인할 것" 1–12번). 그리고 이것을 적는다: **2단계만으로는 서버를 꺼도 서버 칩이 "로그인됨"으로 남는다.** 칩의 "연결 안 됨"은 `inboundState.lastFailCode`·`lastFailAt`을 쓰는 코드가 3단계에 생긴 뒤에야 나온다(기획서 §4가 요구하는 표시다).

**범위 밖.** `key`, 실제 서버 주소, Cognito 확인(미룬 D1), 설정 화면에서 로그인 창을 여는 대안(미룬 D2), `content_scripts`에 새 파일을 넣는 것(4단계), 사본을 zip으로 묶거나 배포하는 것.

**커밋**

```bash
git add extension/manifest.json extension/test/manifest.test.js extension/tools/make-dev-build.mjs extension/test/devbuild.test.js
git commit -m "Declare the identity permission and server host, and add a dev build tool"
```

## 미룬 작업

**여기부터는 Task 11이 아니다.** 어느 Task에도 들지 않으며, 구현 세션은 이 절의 일을 하지 않는다. 실제 서버 주소, AWS(Cognito), Google 계정, 실제 Chrome이 있어야 하고 사람이 함께 한다.

### Deferred D1: 확장 ID 고정, 실제 주소, Cognito 확인 (구조 문서 2.7)

필요한 것: 실제 서버 주소(1단계의 미룬 작업이 끝나 있어야 한다), Cognito 사용자 풀과 익스텐션용 app client, 회사 Google 계정, Chrome이 깔린 PC 두 대.

1. **`key`로 확장 ID를 고정한다.** Chrome 문서의 방법(https://developer.chrome.com/docs/extensions/reference/manifest/key): 확장 프로그램을 묶어 Chrome 웹 스토어 개발자 대시보드에 올리고(게시하지 않는다) Package 탭의 "View public key"에서 받은 공개 키를 `manifest.json`의 `"key"`에 넣는다. 개인 키(`.pem`)를 직접 만든 경우 그 파일은 저장소 밖에 두고 커밋하지 않는다. 그 뒤 `chrome://extensions`에서 ID를 읽어 적어 둔다.
2. **실제 주소를 넣는다.** `extension/lib/serverconfig.js`의 `SERVER_BASE_URL` 한 줄과 `extension/manifest.json`의 `host_permissions` 다섯째 줄, 두 곳뿐이다. `extension/test/` 안의 `https://inbound.invalid`(시험이 쓰는 값)를 같은 주소로 함께 바꾸고 `node --test extension/test/*.test.js`가 459건 그대로 통과하는지 본다. `tools/make-dev-build.mjs`가 찾는 자리 표시 글자(`https://inbound.invalid`)도 새 주소로 바꾼다(도구 안에 상수로 한 번 있다).
3. **서버 설정.** 서버의 `EXT_REDIRECT_URIS`에 `https://<고정된 ID>.chromiumapp.org/auth`를 넣는다. Cognito 익스텐션 app client의 콜백 주소에 같은 주소를 등록한다.
4. **Cognito가 `chromiumapp.org` 콜백을 받는지 확인한다.** 실제 Chrome에서 로그인 한 바퀴를 돈다. 받지 않으면 익스텐션은 그대로 두고 서버만 바꾼다: `EXT_AUTH_RELAY=1`, Cognito 콜백을 `<서버 주소>/api/auth/extension/callback`으로 등록한다(구조 문서 4-2의 대안).
5. **두 번째 PC에서 ID가 같은지 확인한다.** 같은 `key`가 든 폴더를 다른 PC에 불러와 `chrome://extensions`의 ID가 1번에서 적은 것과 같은지, 그 PC에서도 로그인되는지 본다.
6. 회사 도메인이 아닌 Google 계정으로 로그인하면 둘 가운데 하나가 보이는지: pre sign-up 트리거가 거절하면 Cognito가 `error=`로 돌려보내므로 "로그인을 끝내지 못했습니다. 회사 Google 계정인지, 서버에 연결되는지 확인한 뒤 다시 시도하세요.", 트리거를 지나 서버의 403에 걸리면 "회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.". 그리고 한 시간 넘게 켜 둔 뒤에도 로그인이 유지되는지(실제 토큰의 갱신) 본다.
7. 위 "사람이 확인할 것" 1–12번을 실제 주소로 한 번 더 한다.
8. **이 작업이 끝나기 전에는 `extension/` 폴더를 다른 사람에게 나눠 주지 않는다.** 서버 주소가 자리 표시라, 받은 사람마다 빨간 "로그인 필요"와 "5 / 6"이 보이는데 로그인은 할 수 없다.
9. **갱신 토큰의 유효 기간을 사람이 정한다**(구조 문서 4-1). 기본값이면 로그인한 때부터 30일마다 모든 브라우저에서 로그인이 풀리고, 3단계부터는 풀린 채 72시간이 지나면 보관하던 인입이 버려진다. 길게 잡으면 퇴사한 사람의 계정을 막는 절차가 함께 있어야 한다.
10. ID 토큰의 유효 시간이 5분보다 긴지 본다. 5분 이하면 1분 알람마다, 요청마다 갱신한다.
11. 로그인 창이 뜨자마자 닫히고 "로그인을 끝내지 못했습니다…"가 보이면 `EXT_REDIRECT_URIS`의 주소가 다른지 먼저 본다(추정: 서버가 400으로 답하는 것은 확인했고, 창이 닫히는 것은 보지 않았다). 창 없이 "서버에 연결하지 못했습니다…"가 보이면 `<서버 주소>/api/health`가 로그인이나 다른 주소로 넘기는 일 없이 200 `{ "ok": true }`를 주는지 본다(넘기는 응답은 실패로 본다).
12. 새 판을 받은 뒤 새로고침 없이 Chrome을 다시 켜도 익스텐션이 켜져 있는지 본다. 꺼지면 Slack 알림도 멈춘다.

### Deferred D2: 설정 화면에서 로그인 창을 여는 대안

"사람이 확인할 것" 4번에서 service worker의 `chrome.identity.launchWebAuthFlow` 호출로 로그인 창이 뜨지 않을 때만 한다. 뜨면 하지 않는다.

- 바뀌는 곳은 `sw/auth.js`의 `launchFlow(url)` 하나와 설정 화면 쪽 한 군데다. PKCE 값 만들기, 돌아온 주소 검사, 토큰 교환, 저장은 지금처럼 service worker가 한다.
- 모양: `AUTH_LOGIN`을 둘로 나눈다. `AUTH_LOGIN_BEGIN`(service worker가 verifier·state를 만들어 **메모리와 `chrome.storage.session`**에 두고 시작 주소만 돌려준다) → 설정 화면이 `chrome.identity.launchWebAuthFlow({ url, interactive: true })`를 부른다 → `AUTH_LOGIN_FINISH { redirectUrl }`(service worker가 검사하고 교환한다). verifier와 토큰은 설정 화면으로 가지 않는다. 설정 화면은 여전히 `fetch`를 하지 않는다.
- 이것을 하게 되면 이 계획의 Global Constraints 5–6번은 그대로 지켜지지만 메시지 종류가 둘 늘므로 구조 문서 7-4를 먼저 고친다.
