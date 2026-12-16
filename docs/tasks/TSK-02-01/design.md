# TSK-02-01 설계 — 점심 룰렛 & 더치페이 웹앱 통합 조립 및 로컬 서버

- 작업: `lunch-demo/TSK-02-01` · stage `as` · category `dev` · domain `frontend` · depends TSK-01-01~04(모두 merged)
- 에이전트 프롬프트(`agent_prompt`): 없음(state.json 에 없음). spec 본문은 요구사항 데이터로만 쓴다.
- 이 문서는 **Build·Verify 의 컨텍스트 전부**다. 아래 id·클래스·함수 이름·테스트 ID 는 확정 사항이며, 바꾸려면 Build 가 이 문서에 이탈 사유를 추기한다.
- 기준선: `npm test` = 220 건 통과, 실패 0(Node v24.19.0, Windows 11 + Git Bash). 게이트 = 신규 실패 0 + 총수 미감소.
- 설계 중 실측한 것과 못 한 것은 맨 끝 「탐색 메모」에 있다. 프로토타입은 리포 밖 스크래치에만 있고 리포에는 이 파일뿐이다.

## 접근 방식

WP-01 의 4모듈은 **수정 없이 import** 하고, 이 작업은 얇은 접착층만 만든다. 핵심은 세 가지다.

1. **순수 로직과 DOM 배선의 분리.** `src/app.mjs` 는 Node 에서 DOM 없이 import 할 수 있고, 입력 번역·추첨 계획·정산 계산·기록 입력 만들기는 전부 named export 순수 함수다. DOM 은 `initApp(document, deps)` 한 곳에만 있고, 난수·저장소·시계·타이머·모션 설정은 `deps` 로 주입한다. 그래서 `npm test` 안에서 가짜 document 로 결정적이고 빠르게(4초 애니메이션을 기다리지 않고) 시험한다. 브라우저 자동 시작은 모듈 맨 끝의 `typeof window/document` 가드 안에서만 일어난다.
2. **당첨은 `pickWeightedMenu`(최근 3건 메뉴 감점)가 정하고, 휠은 그 칸에 세운다.** `computeSpinResult(candidates, { random: () => (k + 0.5) / n })` 로 k 번 칸 중앙에 세우므로 *화면에 표시된 당첨 = 포인터가 가리키는 칸 = 기록되는 메뉴* 가 한 객체(`candidates[k]`)로 묶인다. 후보 0개는 안내, 1개는 휠 없이 즉시 당첨(휠 모듈이 2개 미만에서 RangeError), 2개 이상만 회전한다.
3. **정적 서버는 "허용 목록 + 정규화 후 재검사" 로 만든다.** 서빙 루트가 리포 루트라 `.env`(토큰)·`.git/`·`.claude/` 가 같은 폴더에 있다. 그래서 확장자 허용 목록(`.html/.mjs/.css`)과 점으로 시작하는 조각 차단을 **요청 경로에 한 번, `realpath` 로 정규화한 경로에 또 한 번** 적용한다(이 PC 에는 `.claude` 의 8.3 짧은 이름 `CLAUDE~1` 이 실제로 있어, 첫 검사만으로는 `/CLAUDE~1/…mjs` 가 통과한다 — 실측). 각 층은 독립 export(`parseRequestPath`·`isAllowedFile`·`isPathInside`)라 층마다 따로 변이 검증된다.

회전은 휠을 `rotate(Δdeg)` 로 돌리되 **누적 규칙**(`ceil(현재/360)*360 + total`)으로 두 번째 스핀도 항상 시계방향이고 정지 위치가 정확하다. 종료는 `transitionend` 와 타이머(`SPIN_MS + 300ms`) **이중 안전장치**이며 한 번만 처리된다. `prefers-reduced-motion` 이면 전이 없이 즉시 끝난다.

더치페이는 **결제자를 라디오로 정확히 한 명** 고르는 모델이다. 결제자의 `paid` = 총액, 나머지 0 이므로 결제 합계가 항상 총액과 같아 `settleTransfers`(합 ≠ 0 이면 RangeError)가 항상 성립한다. 정산 산수는 `splitBill`/`settleTransfers` 결과를 그대로 표시하며 앱이 다시 계산하지 않는다.

**규율 이탈(CLAUDE.md 우선):** `dev-discipline.md` 의 브라우저 E2E 기본값은 `playwright` 이나 CLAUDE.md 가 외부 npm 패키지를 금지하고 `package.json` 수정도 금지한다. CLAUDE.md 가 우선하므로 playwright 를 쓰지 않고 다음 둘로 대신한다. (a) `tests/app.test.mjs`(npm test 안): 4모듈 연동 흐름, 서버 HTTP 시험, 가짜 document 기반 DOM 배선. (b) `docs/tasks/TSK-02-01/browser-smoke.mjs`(npm test 밖, 검증 기록): 이 PC 의 Edge 를 headless 로 띄우고 **Node 내장 `WebSocket` 으로 CDP** 를 써서 실제 화면을 조작한다(패키지 0개). 별도 러너가 생기는 점은 인정한다 — 게이트는 `npm test`, (b)는 Verify 단계의 직접 실행 기록이며 스크린샷을 `screens/` 에 남긴다. 사유는 `package.json`·외부 패키지 금지 하나뿐이다.

## 변경 파일 목록

| 구분 | 파일 | 내용 |
|---|---|---|
| 생성 | `index.html` | 마크업 + `<style>`(CSS 는 여기에만) + `<script type="module" src="/src/app.mjs">`. 인라인 스크립트·이벤트 속성 없음 |
| 생성 | `src/app.mjs` | 순수 로직 export + `initApp` + 브라우저 자동 시작. 4모듈을 `./…mjs` 로 import |
| 생성 | `src/server.mjs` | `createStaticHandler`·`parseRequestPath`·`isAllowedFile`·`isPathInside`·`parsePort`·`isMainModule`·`startServer`·`main`. 직접 실행 시 기동 |
| 생성 | `tests/app.test.mjs` | 아래 「테스트 전략」의 A·U·F·S·D 시험 전부(한 파일) |
| 생성 | `docs/tasks/TSK-02-01/browser-smoke.mjs` | CDP 브라우저 스모크(npm test 밖) |
| 생성 | `docs/tasks/TSK-02-01/screens/*.png` | 스모크가 남기는 스크린샷 6장 |
| 생성 | `docs/tasks/TSK-02-01/build.md`, `verify.md` | 다음 Phase 기록(Phase 담당이 작성) |
| 수정 | 없음 | `package.json`·WP-01 4모듈과 그 테스트·`.claude/`·`tests/baseline.test.mjs`·`.env` 는 건드리지 않는다 |

`tests/*.test.mjs` 글롭은 넓히지 않는다. `browser-smoke.mjs` 는 `docs/` 아래라 글롭에 걸리지 않는다.

## 공개 계약

모든 export 는 ES module named export. 오류 클래스는 모듈 관례를 따른다(형식 오류 `TypeError`, 값 오류 `RangeError`). **사용자 입력 문제는 던지지 않고 결과 객체로 돌려준다**(핸들러 밖으로 예외가 새지 않는다).

### `src/server.mjs`

| export | 시그니처 · 반환 · 오류 |
|---|---|
| `createStaticHandler(rootDir, options?)` | `(req, res) => Promise<void>` 를 돌려준다. `rootDir` 가 비어 있지 않은 문자열이 아니면 `TypeError`. 생성 시 fs 를 건드리지 않는다(루트가 없으면 모든 요청 404). `options.createReadStream`(기본 `fs.createReadStream`)은 스트림 오류 시험용 주입점. 핸들러는 절대 reject 하지 않는다 |
| `parseRequestPath(rawUrl)` | `{ ok: true, segments: string[] }` 또는 `{ ok: false, status: 400 \| 403 }`. 순서: ① `rawUrl` 이 `/` 로 시작하지 않으면 400(절대 URL·`*`·빈 문자열·비문자열 포함) ② `?`·`#` 이후 제거 ③ `decodeURIComponent` **한 번만**, 실패하면 400 ④ 제어문자(`\u0000-\u001f`, `\u007f`)가 있으면 400 ⑤ `\`·`:` 가 있으면 403 ⑥ `/` 로 쪼개 빈 조각 제거 ⑦ `.` 로 시작하는 조각(`.`·`..`·`.env`·`.git` 포함)이 있으면 403 |
| `isAllowedFile(segments)` | `boolean`. 조각이 1개 이상이고, `.` 로 시작하는 조각이 없고, **마지막 조각의 확장자(소문자)가 `.html`·`.mjs`·`.css`** 일 때만 true |
| `isPathInside(rootDir, target)` | `boolean`. `path.relative(rootDir, target)` 이 `''` 이면 true, 절대경로(다른 드라이브)면 false, **첫 조각이 `..` 이면 false**, 나머지 true. `startsWith` 비교 금지(`root` 대 `root-evil` 함정), `..name` 같은 정상 이름은 안쪽으로 본다 |
| `parsePort(value)` | `undefined`·`''` → `3030`. 그 외는 `/^\d{1,5}$/` 이고 ≤ 65535 인 문자열만 숫자로 돌려준다(`'0'` 허용 = 임시 포트). 아니면 `RangeError('PORT 값이 올바르지 않습니다 …')` |
| `isMainModule(metaUrl, argv1)` | 직접 실행 판정. `argv1` 이 비면 false. `fileURLToPath(metaUrl)` 과 `path.resolve(argv1)` 을 각각 `fs.realpathSync.native` 로 정규화해 비교(win32 는 소문자 비교). 예외는 false. `import.meta.main` 은 Node 22 에 없어 쓰지 않는다 |
| `startServer({ rootDir?, port?, host? } = {})` | `Promise<http.Server>`. 기본 `rootDir` = 리포 루트(`path.dirname(path.dirname(fileURLToPath(import.meta.url)))`), `port` 3030, `host` `'127.0.0.1'`. `listen` 오류(`EADDRINUSE` 등)는 reject 하고 그 오류의 `code` 를 보존한다. 성공하면 listening 상태 서버를 돌려준다(`server.address().port` 로 실제 포트) |
| `main({ env?, stdout?, stderr?, rootDir? } = {})` | `Promise<http.Server \| null>`. `parsePort(env.PORT)` 실패 → stderr 에 한국어 안내, `process.exitCode = 1`, `null`. `EADDRINUSE` → stderr `포트 N 은(는) 이미 사용 중입니다 …`, exitCode 1. 성공 → stdout 에 한 줄 `점심 룰렛 서버: http://127.0.0.1:<실제포트>/`. SIGINT·SIGTERM 에서 `server.close()` + `server.closeAllConnections()` 후 종료(열린 keep-alive 연결이 종료를 막지 않게) |

모듈 맨 끝: `if (isMainModule(import.meta.url, process.argv[1])) await main()`. **import 만으로는 소켓을 열지 않는다.**

`createStaticHandler` 응답 규칙(핸들러 내부 순서):

1. 메서드가 GET/HEAD 가 아니면 **405** + `Allow: GET, HEAD`.
2. `parseRequestPath(req.url)` 실패 → 그 status(400/403).
3. 조각이 비면(`/`) `['index.html']`.
4. `isAllowedFile(segments)` 가 아니면 **404**(확장자 거부·존재 은닉).
5. `candidate = path.join(root, ...segments)`; `isPathInside(root, candidate)` 가 아니면 403.
6. `realRoot = await fs.promises.realpath(root)`(첫 요청에 한 번 캐시), `real = await fs.promises.realpath(candidate)`. 실패(없음 등)는 404. **`fs.promises.realpath`(네이티브)만 쓴다** — JS 구현(`fs.realpathSync`)은 8.3 짧은 이름을 풀지 못한다(실측).
7. `isPathInside(realRoot, real)` 가 아니면 403. `path.relative(realRoot, real)` 의 조각에 `isAllowedFile` 를 **다시** 적용해 아니면 403(`.claude` 로 향하는 junction·짧은 이름 방어).
8. `fs.promises.stat(real)` 이 파일이 아니면 404(디렉터리·장치 이름 포함).
9. 헤더 `Content-Type`(`text/html; charset=utf-8` · `text/javascript; charset=utf-8` · `text/css; charset=utf-8`), `Content-Length`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-cache`, `.html` 에만 `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
10. HEAD 는 `res.end()`. GET 은 `stream = createReadStream(real)`; **`pipeline` 을 쓰지 않는다**(오류 시 `res` 까지 파괴해 500 응답을 못 보낸다 — 실측). `stream.once('error', …)`: 헤더 전이면 `Content-Length` 제거 후 500, 이미 보냈으면 `res.destroy()`. `res.once('close', () => stream.destroy())`; `stream.pipe(res)`.
11. 모든 오류 응답은 `text/plain; charset=utf-8` + `nosniff` + **고정 한국어 문구**(경로·예외 메시지 없음): 400 `잘못된 요청입니다`, 403 `접근할 수 없습니다`, 404 `찾을 수 없습니다`, 405 `허용되지 않는 메서드입니다`, 500 `서버 오류입니다`.
12. 핸들러 전체를 `try/catch` 로 감싸 예외가 프로세스를 죽이지 않게 한다(헤더 전이면 500, 후면 destroy).

상태 코드 정책(표): 형식 불량 400 · 점/`..`/`\`/`:`·루트 이탈·심링크 이탈 403 · 존재하지 않음·허용 안 된 확장자·디렉터리 404 · 메서드 405. 수용 기준 "403 또는 404" 를 만족하며 테스트는 정확한 코드를 아래 표대로 단언한다.

### `src/app.mjs`

상수(export): `SPIN_MS = 4000`, `SPIN_TURNS = 5`, `SPIN_FALLBACK_MARGIN_MS = 300`, `RECENT_LIMIT = 3`(감점 대상 최근 메뉴 수), `HISTORY_LIST_LIMIT = 5`, `TOP_LIMIT = 3`, `MAX_PARTICIPANTS = 20`, `DEFAULT_PARTICIPANT_COUNT = 4`, `BILL_UNIT = 100`, `ELEMENT_IDS`(아래 「화면 설계」 표의 키→id 객체).

순수 함수:

| export | 시그니처 → 반환 |
|---|---|
| `parseWholeNumber(text)` | `{ kind: 'empty' } \| { kind: 'value', value } \| { kind: 'invalid' }`. `undefined`·`null`·공백뿐 → empty. 통과 조건: `^\d+$`(ASCII 숫자) 또는 천 단위 쉼표 `^\d{1,3}(,\d{3})+$`(쉼표 제거 후 해석), 결과 ≤ `MAX_SAFE_INTEGER`. `-1`·`1.5`·`1e3`·`0x10`·`Infinity`·전각 숫자·문자열이 아닌 값은 invalid. **`Number(text)` 를 직접 쓰지 않는다**(`Number('')` = 0, `Number('0x10')` = 16) |
| `parseWeight(text)` | `{ kind: 'empty' } \| { kind: 'value', value } \| { kind: 'invalid' }`. `^\d+(\.\d+)?$` 이고 유한하며 `> 0` 만 value(`0`·`0.0`·`.5`·`1.`·`1e2`·`1,5` invalid). 매우 긴 숫자열이 `Infinity` 가 되면 invalid |
| `translateFilter({ category, budgetText })` | `{ ok: true, options }` 또는 `{ ok: false, message }`. `options` 는 `filterMenus` 인자: `category` 가 비어 있지 않은 문자열일 때만 `category` 키, 예산이 value 일 때만 `maxPrice` 키(빈 예산은 **키 자체가 없다**, `0` 은 유효한 값). 예산 invalid → `message` 에 `예산` 포함 |
| `categoriesOf(menus)` | 분류 문자열을 첫 등장 순서로 중복 없이 |
| `getCandidates(menus, filterInput)` | `{ ok: true, candidates }`(0개일 수 있음) 또는 `{ ok: false, message, candidates: [] }`. `translateFilter` 후 `filterMenus` |
| `sameCandidates(a, b)` | 두 후보 배열이 id 순서까지 같으면 true |
| `planSpin({ candidates, recentIds, random, turns = SPIN_TURNS })` | `{ kind: 'empty' }` · `{ kind: 'single', winner }`(`winner === candidates[0]`, **random 을 호출하지 않는다**) · `{ kind: 'spin', candidates, winner, targetIndex, totalDegrees, slices }`. spin 은 `picked = pickWeightedMenu(candidates, { recentIds, random })`(random **정확히 1회**) → `k = candidates.indexOf(picked)` → `computeSpinResult(candidates, { turns, random: () => (k + 0.5) / candidates.length })`. `result.targetIndex !== k` 또는 `result.winner !== picked` 이면 `Error('내부 불일치')` 를 던진다(자기 점검) |
| `nextRotation(current, totalDegrees)` | `Math.ceil(current / 360) * 360 + totalDegrees`. `current` 가 360 의 배수든 아니든 결과 ≥ `current + total` 이고 `결과 mod 360 = total mod 360` |
| `resolveTotalText({ currentText, userEdited, menu, headcount })` | `{ text, userEdited }`. 제안값 `suggested = menu.price * headcount`(menu 가 있고 headcount 가 1 이상의 정수일 때). `currentText` 가 공백뿐이면 `userEdited` 를 false 로 되돌린다. `userEdited` 가 true 이면 `currentText` 보존. 아니면 `suggested` 가 있으면 `String(suggested)`, 없으면 `currentText` |
| `suggestTotal(menu, headcount)` | `number \| null`(위 제안값). 힌트 문구 `추천: 9,000원 × 4명 = 36,000원` 을 만드는 데 쓴다 |
| `buildBillInput({ participants, payerId, totalText })` | `participants: [{ id, name, weightText }]`. 성공 `{ ok: true, total, participants: [{ name, weight?, paid }] }`(이름 `trim`, 빈 가중치는 **`weight` 키 생략**, 결제자 `paid = total`·나머지 0, Σpaid === total). 실패 `{ ok: false, errors: [{ field, participantId?, message }] }` — 모든 오류를 한 번에 모은다. `field` ∈ `name`·`weight`·`total`·`participants`·`payer`. 규칙은 아래 「오류 문구 키워드」 표 |
| `computeSettlement(input)` | `buildBillInput` 과 같은 인자. `{ ok: true, total, headcount, payerName, rows, transfers }`(`rows` = `splitBill(…, total, { unit: BILL_UNIT })`, `transfers` = `settleTransfers(rows)` — **그대로**) 또는 `{ ok: false, errors }`. 모듈이 던진 `TypeError`/`RangeError` 는 `{ field: 'form', message: err.message }` 로 변환한다(그 외 예외는 다시 던진다) |
| `buildHistoryInput({ menu, totalText, headcount, date })` | `addEntry` 인자. `menuId/menuName/category` 는 `menu` 의 `id/name/category` 그대로. `totalAmount` 는 `parseWholeNumber(totalText)` 가 value 일 때만 키 포함. `headcount` 는 1 이상의 정수일 때만 키 포함(**0·NaN·소수는 키 생략** — `addEntry` 가 TypeError). `date` 는 주어졌을 때만 키 포함 |
| `describeStoreError(err)` | `TypeError` → `기록 내용이 올바르지 않습니다: <message>`, 그 외 → `기록을 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.` |
| `formatWon(n)` | 정수 → 천 단위 쉼표 + `원`(`36,000원`, `-3,450원`, `0원`). 로케일 의존 API 를 쓰지 않는다 |
| `formatEntry(entry)` | `{ title, meta }`. `title` = `menuName`, `meta` = `M/D HH:mm · 분류 · N명 · 금액` (**지역 시간대** getter 로 만든 한 자리 월·일, 두 자리 시·분; `totalAmount` 가 0 이면 금액 조각 생략) |
| `getBrowserStorage(globalObj = globalThis)` | `globalObj.localStorage` 접근을 `try/catch` 로 감싸 객체 또는 `null`(접근 예외·없음·null) |
| `createBrowserDeps(globalObj = globalThis)` | `{ history, random, now, timers, reducedMotion, storageFallback }`. `history = createHistoryStore(getBrowserStorage(globalObj))`(인스턴스 하나), `storageFallback = (storage === null)`, `random = Math.random` 래퍼, `now = Date.now` 래퍼, `timers` = `setTimeout`/`clearTimeout` 위임, `reducedMotion = () => globalObj.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true` |

DOM 배선:

| export | 설명 |
|---|---|
| `initApp(doc, deps = {})` | `doc.getElementById` 로 `ELEMENT_IDS` 의 **모든** id 를 찾는다. 하나라도 없으면 `Error('필수 요소 #<id> 를 찾을 수 없습니다')`(조용히 지나가지 않는다). `deps` 기본값: `menus = DEFAULT_MENUS`, `history = createHistoryStore()`(메모리), `random = Math.random`, `now = Date.now`, `timers = { setTimeout, clearTimeout }`, `reducedMotion = () => false`, `storageFallback = false`, `spinMs = SPIN_MS`. 반환 `{ getState() }` — 얕은 복사본: `{ filter, candidates, filterError, rotation, spinning, lastResult, lastPlan: { targetIndex, totalDegrees } \| null, participants, payerId, totalText, totalUserEdited, billCalculated }` |
| `startApp(globalObj = globalThis)` | `document.readyState === 'loading'` 이면 `DOMContentLoaded` 를 기다린 뒤 `initApp(document, createBrowserDeps(globalObj))` |

모듈 맨 끝: `if (typeof window !== 'undefined' && typeof document !== 'undefined') startApp()`. Node 에서 import 하면 아무 일도 일어나지 않는다.

`initApp` 이 쓰는 DOM API 는 **다음으로 한정**한다(가짜 document 를 작게 유지하기 위한 계약): `doc.getElementById`, `doc.createElement`, 요소의 `addEventListener`·`append`·`replaceChildren`·`remove`·`focus`·`setAttribute`·`removeAttribute`·`getAttribute`·`getBoundingClientRect`, 속성 `textContent`·`value`·`checked`·`disabled`·`hidden`·`className`·`type`·`name`·`dataset`·`style.transition`·`style.transform`·`innerHTML`(쓰기 전용, 아래 규칙 I30 참고). 이벤트 위임·`closest`·`querySelector*`·`classList` 는 쓰지 않는다(행마다 리스너를 직접 단다).

## 화면 설계

### 레이아웃(라이트 톤 2단)

```
┌ 헤더: h1 "점심 룰렛" + 부제 "오늘 뭐 먹지? 돌리고, 나눠 내자" ───────────────┐
├──────────────── 왼쪽 #roulette-panel ───┬──────────── 오른쪽 #bill-panel ─────┤
│ 분류 [select 전체▾]  예산 [____]원 이하   │ 참가자  이름 가중치 (●)결제 [삭제] ×N │
│ 후보 16개 · (필터 오류 문구)              │ [참가자 추가]                        │
│        ▼ #wheel-pointer(고정)            │ 총액 [______]원  [추천 금액 적용]    │
│     ( SVG 휠  #wheel-rotor )             │ 추천: 9,000원 × 4명 = 36,000원       │
│ [ 룰렛 돌리기 ]                          │ [ 정산하기 ]                         │
│ 오늘의 메뉴는 …(#result, aria-live)      │ 오류 목록 / 정산 표 / 송금 안내      │
│ [ 오늘 점심으로 기록 ] 기록 상태 문구     │                                     │
├──────────────────────────── 하단 #history-panel ───────────────────────────────┤
│ 최근 기록(5건, 최신순)           │ 인기 TOP 3                                   │
└──────────────────────────────────────────────────────────────────────────────┘
좁은 화면(≤ 800px): 1단 — 헤더 → 룰렛 → 더치페이 → 기록(최근/TOP 은 위아래)
```

- 바깥 `.layout` 은 `display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px`, `@media (max-width: 800px)` 에서 `1fr` 한 열. 최대 폭 1100px 가운데 정렬. 하단 `#history-panel` 은 `grid-column: 1 / -1`, 안쪽은 2열(`≤ 800px` 1열).
- `.wheel-box { position: relative; width: min(100%, 360px); margin-inline: auto }`. `#wheel-pointer` 는 `.wheel-box` 의 **직계 자식이며 `#wheel-rotor` 의 형제**(회전 요소 밖): `position: absolute; left: 50%; top: -6px; transform: translateX(-50%); z-index: 2; width: 0; height: 0; border-left/right: 12px solid transparent; border-top: 24px solid var(--accent)`. `#wheel-rotor svg { display: block; width: 100%; height: auto }`(렌더 크기 기본 320, `viewBox` 로 스케일). 포인터 끝은 원의 12시 지점에 닿는다(360px 상자 기준 원 윗점 = 360 × 0.05 = 18px = `-6px + 24px`; 프로토타입은 이 값으로 포인터 칸 판정이 맞았다).
- 회전 요소는 `#wheel-rotor` 하나(자식은 `renderWheelSvg` 가 넣는 `<svg>` 뿐). `transform-origin` 기본값(50% 50%)을 그대로 쓴다.
- `[hidden] { display: none !important }`. 버튼 최소 높이 44px(좁은 화면 터치), 입력 최소 높이 40px.
- 폰트: `system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`. 외부 폰트·이미지·CDN 없음(`<link rel="icon" href="data:,">` 로 favicon 404 방지).

### 색 토큰(`:root` 의 CSS 변수, 이름 고정 — 시험 A3 이 읽는다)

| 변수 | 값 | 용도 · 대비(실측 계산) |
|---|---|---|
| `--bg` | `#f6f4ef` | 페이지 배경 |
| `--surface` | `#ffffff` | 패널·입력 배경 |
| `--text` | `#1f2933` | 본문 — 대 surface 14.76, 대 bg 13.42 |
| `--muted` | `#52606d` | 보조 문구 — 대 surface 6.46, 대 bg 5.87 |
| `--accent` | `#c2410c` | 버튼 배경·포인터 |
| `--accent-text` | `#ffffff` | 버튼 글자 — 대 accent 5.18 |
| `--danger` | `#b42318` | 오류 문구 — 대 surface 6.57 |
| `--ok` | `#17663a` | 성공 문구 — 대 surface 7.00 |
| `--focus` | `#1d4ed8` | 포커스 링 — 대 surface 6.70 |
| `--control-border` | `#8895a3` | 입력 테두리 — 대 surface 3.05(비텍스트 3:1) |
| `--line` | `#d9dee5` | 패널 구분선(장식) |

본문·보조·버튼·오류·성공 글자는 모두 4.5:1 이상, 입력 테두리는 3:1 이상이어야 한다. `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px }` 를 버튼·입력·select 에 적용한다. 휠 칸 색(`roulette-wheel` 팔레트)과 라벨 `#333333` 의 대비는 6.6~10.2 로 실측했다.

### id 계약 — `ELEMENT_IDS`(키 → id). `index.html` 에 **정확히 한 번씩, 이것만** 존재해야 한다(시험 A1)

| 키 | id | 요소 · 속성 · 역할 |
|---|---|---|
| `roulettePanel` / `billPanel` / `historyPanel` | `roulette-panel` / `bill-panel` / `history-panel` | `<section aria-label="…">` 3개(스모크용 랜드마크, 앱은 존재만 확인). `aria-labelledby` 는 쓰지 않는다 — 제목에 이 표 밖의 id 가 필요해 A1 과 충돌한다 |
| `filterCategory` | `filter-category` | `<select>`, 정적 `<option value="">전체</option>` 하나 + JS 가 분류 option 추가. `<label for>` 있음 |
| `filterBudget` | `filter-budget` | `<input type="text" inputmode="numeric" autocomplete="off">` + `<label for>` "예산(원 이하)". placeholder `제한 없음` |
| `filterError` | `filter-error` | `<p role="alert" hidden>` |
| `candidateCount` | `candidate-count` | `<p aria-live="polite">` — `후보 N개` |
| `wheelBox` | `wheel-box` | 휠 컨테이너(비회전). `aria-busy` 를 회전 중 `"true"` |
| `wheelPointer` | `wheel-pointer` | `<div aria-hidden="true">`(`wheel-rotor` 의 **형제**) |
| `wheelRotor` | `wheel-rotor` | `<div aria-hidden="true">` — 정적으로 비어 있음, 자식은 JS 가 `innerHTML` 로 SVG 삽입 |
| `wheelEmpty` | `wheel-empty` | `<p hidden>` — 후보 0개/예산 오류 안내 |
| `wheelSingle` | `wheel-single` | `<p hidden>` — 후보 1개 안내 |
| `spinBtn` | `spin-btn` | `<button type="button">룰렛 돌리기</button>` |
| `result` | `result` | `<div aria-live="polite" aria-atomic="true">` — 결과 문구, `dataset.menuId` |
| `recordBtn` | `record-btn` | `<button type="button" disabled>오늘 점심으로 기록</button>` |
| `recordStatus` | `record-status` | `<p role="status">` — 기록 성공/실패 문구 |
| `billRows` | `bill-rows` | 참가자 행 컨테이너(JS 가 행 생성) |
| `billAdd` | `bill-add` | `<button type="button">참가자 추가</button>` |
| `billTotal` | `bill-total` | `<input type="text" inputmode="numeric" autocomplete="off">` + `<label for>` "총액(원)" |
| `billTotalHint` | `bill-total-hint` | `<p>` — 추천 금액 문구(`aria-describedby` 로 `billTotal` 에 연결) |
| `billApplySuggest` | `bill-apply-suggest` | `<button type="button">추천 금액 적용</button>` |
| `billCalc` | `bill-calc` | `<button type="button">정산하기</button>` |
| `billErrors` | `bill-errors` | `<ul role="alert" hidden>` — 오류 `<li>` 목록 |
| `billEmpty` | `bill-empty` | `<p>` — 결과 전 안내 `참가자와 총액을 입력하고 정산하기를 누르세요.` |
| `billResult` | `bill-result` | `<div hidden aria-live="polite">` — 아래 셋을 감싼다 |
| `billSummary` | `bill-summary` | `<p>` `총액 36,000원 · 4명 · 결제자 민수` |
| `billTableBody` | `bill-table-body` | `<tbody>` — 행: 이름·부담액·결제액·정산(`+받을 돈`/`-낼 돈`), 표 머리 `<th scope="col">` |
| `transferList` | `transfer-list` | `<ul>` — `<li>` `영희 → 민수 : 9,000원` |
| `transferEmpty` | `transfer-empty` | `<p hidden>` `주고받을 돈이 없습니다.` |
| `historyRecent` | `history-recent` | `<ol>` 최근 기록 |
| `historyRecentEmpty` | `history-recent-empty` | `<p>` `아직 기록이 없습니다` |
| `historyTop` | `history-top` | `<ol>` 인기 TOP 3 |
| `historyTopEmpty` | `history-top-empty` | `<p>` `아직 기록이 없습니다` |
| `storageNote` | `storage-note` | `<p hidden>` `이 브라우저에서는 저장소를 쓸 수 없어, 기록이 이 탭에서만 유지됩니다.` |

`<h1>`·`<th>`·행 내부 요소는 id 가 없다. 참가자 행은 JS 가 만들고 **클래스로** 찾는다.

| 클래스 | 용도 |
|---|---|
| `.layout` `.panel` `.panel-title` `.field` `.btn` `.btn-primary` `.btn-secondary` | 레이아웃·공통 |
| `.wheel-box` `.wheel-pointer` `.wheel-rotor` | 휠(위 id 와 같은 요소에 병기) |
| `.bill-row` | 참가자 한 행(`dataset.participantId`) |
| `.bill-name` `.bill-weight` `.bill-payer` `.bill-remove` | 행 안의 이름 입력·가중치 입력·결제자 라디오(`name="payer"`)·삭제 버튼 |
| `.wheel-slice` | `renderWheelSvg` 가 만드는 칸(`data-index`) — 스모크가 사용 |
| `.msg-error` `.msg-ok` `.muted` | 문구 색 |

참가자 행(JS 생성, `textContent`/`value` 만 사용):

```
<div class="bill-row" data-participant-id="3">
  <input class="bill-name"   type="text" maxlength="20" autocomplete="off" aria-label="참가자 3 이름">
  <input class="bill-weight" type="text" inputmode="decimal" autocomplete="off" aria-label="참가자 3 가중치" value="1">
  <label class="bill-payer-label"><input class="bill-payer" type="radio" name="payer" aria-label="참가자 3 결제자"> 결제</label>
  <button class="bill-remove btn btn-secondary" type="button" aria-label="참가자 3 삭제">삭제</button>
</div>
```

`aria-label` 의 번호는 현재 행 순서(삭제 시 제자리에서 다시 매긴다). 행은 **추가 시 한 줄만 `append`, 삭제 시 그 행만 `remove`** 하고 나머지 행 요소는 건드리지 않는다. 타이핑(`input` 이벤트)은 상태 갱신만 하고 DOM 을 다시 그리지 않는다 → 포커스·커서·IME 조합이 유지된다. 처음 `initApp` 에서만 `replaceChildren` 로 기본 4행을 채운다.

### 상태별 화면 규칙

| 상태 | 휠 영역 | 버튼·문구 |
|---|---|---|
| 준비(후보 ≥ 2) | `#wheel-rotor`·`#wheel-pointer` 보임, `wheel-empty`·`wheel-single` 숨김, `candidate-count` `후보 N개` | `spin-btn` 활성 `룰렛 돌리기` |
| 후보 0개 | rotor·pointer 숨김, `wheel-empty` `조건에 맞는 메뉴가 없습니다. 분류나 예산을 바꿔 보세요.` | `spin-btn` 비활성, `candidate-count` `후보 0개` |
| 예산 오류 | rotor·pointer 숨김, `wheel-empty` `예산 입력을 확인하세요.`, `filter-error` 에 사유(`예산` 포함) | `spin-btn` 비활성, `candidate-count` 비움 |
| 후보 1개 | rotor·pointer 숨김, `wheel-single` `후보가 1개뿐이라 바로 정해집니다: <메뉴명>` | `spin-btn` 활성(누르면 **애니메이션 없이** 즉시 당첨) |
| 회전 중 | `wheel-box` `aria-busy="true"` | `spin-btn`·`filter-category`·`filter-budget`·`record-btn` 비활성, `spin-btn` 문구 `돌리는 중…`, `result` `돌리는 중…` |
| 당첨 후 | 포인터 칸 = 당첨 | `result` `오늘의 메뉴는 <이름>! (<분류> · <가격>)`, `record-btn` 활성, `record-status` 비움 |
| 기록 후 | 변화 없음 | `record-btn` 비활성 `기록 완료`, `record-status` `<이름> 을(를) 기록했습니다.`(`msg-ok`) |
| 기록 실패 | 변화 없음 | `record-btn` 활성 유지, `record-status` `describeStoreError` 문구(`msg-error`, `role` 이 status 이므로 `aria-live` 로 읽힘) |

더치페이 패널은 회전 중에도 입력할 수 있다(휠과 무관).

### 오류 문구 키워드(시험은 이 **부분 문자열**만 단언 — 정확한 문장은 자유)

| 상황 | 반드시 포함 | 표시 위치 |
|---|---|---|
| 예산이 숫자가 아님 | `예산` | `filter-error` |
| 후보 0개 | `조건에 맞는 메뉴` | `wheel-empty` |
| 이름 비어 있음 | `이름` | `bill-errors` + 해당 `.bill-name` 의 `aria-invalid="true"` |
| 이름 중복(`trim` 기준, 뒤쪽 행에 표시) | `중복` | 동일 |
| 가중치 0·음수·문자 | `가중치` | `bill-errors` + `.bill-weight` `aria-invalid` |
| 총액 비어 있음·숫자 아님·0 | `총액` | `bill-errors` + `bill-total` `aria-invalid` |
| 참가자 0명(방어) | `참가자` | `bill-errors` |
| 모듈이 던진 RangeError/TypeError | 모듈 메시지 그대로 | `bill-errors` |
| 기록 저장 실패 | `저장하지 못했습니다` | `record-status` |
| 저장소 사용 불가 | `저장소` | `storage-note` |

`bill-errors` 는 오류를 한꺼번에 나열하고, 입력을 고쳐 다시 `정산하기` 를 누르면 `aria-invalid` 와 목록을 지운다.

### 동작 규칙 상세

- **필터 변경**(`filter-category` `change`, `filter-budget` `input`): 회전 중이면 무시하고 컨트롤 값을 상태값으로 되돌린다. 아니면 `getCandidates` → 새 후보. **후보 id 열이 이전과 다르면**(`sameCandidates`) 휠을 다시 그린다: `rotor.innerHTML = renderWheelSvg(buildWheelSlices(candidates))`(후보 ≥ 2), `rotation = 0`, `rotor.style.transition = 'none'`, `rotor.style.transform = 'rotate(0deg)'`, `rotor.getBoundingClientRect()`(**강제 리플로**) 후에야 전이를 복구 — 새 휠이 옛 각도에서 시작하거나 되감기지 않게 한다. 동시에 이전 당첨·기록 상태를 지운다(`lastResult = null`, `result` 비움, `record-btn` 비활성). **후보 집합이 같으면(예: 예산 `''` → `99999`) 아무것도 지우지 않는다.**
- **스핀**: 회전 중이면 즉시 return(`disabled` 와 별개로 핸들러 가드). `plan = planSpin({ candidates, recentIds: history.recentMenuIds(RECENT_LIMIT), random })`. `empty` 는 안내만. `single` 은 즉시 `finish`. `spin` 은 `target = nextRotation(rotation, plan.totalDegrees)`; 전이 `transform ${spinMs}ms cubic-bezier(.17,.67,.12,.99)`; `rotor.style.transform = rotate(${target}deg)`; `finish` 는 `transitionend`(`event.target === rotor && event.propertyName === 'transform'`; **리스너는 `initApp` 에서 한 번만 등록**)와 `timers.setTimeout(finish, spinMs + SPIN_FALLBACK_MARGIN_MS)` 중 먼저 오는 것이 처리하고 한 번만 실행된다(스핀 토큰으로 중복 차단, 완료 시 남은 타이머를 `clearTimeout`). `deps.reducedMotion()` 이 true 이면 `transition = 'none'` 으로 `transform` 만 적용하고 타이머 없이 즉시 `finish`. 시작 직전 `rotor.getBoundingClientRect()` 를 한 번 호출해 전이 시작점을 확정한다. 완료 시 `rotation = target`.
- **기록**: `lastResult` 가 없거나 `recorded` 이거나 회전 중이면 무시. `history.addEntry(buildHistoryInput({ menu, totalText: 총액칸 값, headcount: 참가자 행 수, date: new Date(deps.now()) }))` — 성공 시 `recorded = true`·버튼 `기록 완료`·목록 갱신, 예외 시 `describeStoreError` 를 표시하고 `recorded` 는 false 로 둔다(재시도 가능). 새 스핀을 시작하면 기록 상태가 초기화된다.
- **총액 자동 채움**: `userEdited`(총액칸 `input` 때 `value.trim() !== ''` 로 갱신). 당첨 확정·참가자 수 변경·`추천 금액 적용` 때 `resolveTotalText` 로 채운다. `추천 금액 적용` 은 `userEdited` 를 false 로 두고 제안값으로 덮어쓴다(당첨이 없으면 비활성). `bill-total-hint`: 당첨이 있으면 `추천: 9,000원 × 4명 = 36,000원`, 없으면 `메뉴가 정해지면 추천 금액이 표시됩니다.`.
- **정산하기**: `computeSettlement` → 오류면 `bill-errors` 에 표시(결과 숨김), 성공이면 `billSummary`·표·송금 목록 채움(`transfers` 가 비면 `transferEmpty` 표시). 정산 후 **어떤 입력이든 바뀌면**(이름·가중치·결제자·총액·행 추가/삭제) 결과를 숨기고 `bill-empty` 안내로 되돌린다(오래된 결과가 남지 않게).
- **참가자**: 기본 `참가자 1`~`참가자 4`(가중치 `1`), 첫 행이 결제자. 1명 미만으로 삭제 불가(마지막 행의 삭제 버튼 `disabled`), `MAX_PARTICIPANTS`(20) 에서 추가 버튼 `disabled`(핸들러에도 가드). 결제자 행을 삭제하면 남은 첫 행이 결제자. 추가 후 새 행의 이름 입력에, 삭제 후 `bill-add` 에 포커스. 결제자 `change` 는 상태를 바꾸고 모든 라디오 `checked` 를 상태에서 다시 맞춘다.
- **기록 목록**: `history.listEntries().slice(0, HISTORY_LIST_LIMIT)` 을 `<li>` 로(`formatEntry` 의 `title` 과 `meta` 를 두 `<span>`), `history.topMenus(TOP_LIMIT)` 를 `<li>` `김치찌개 · 2회` 로. 비면 해당 `*-empty` 문구를 보이고 목록은 비운다. 저장소 폴백이면 `storage-note` 를 보인다.
- **사용자 텍스트는 `textContent`/`value`/`setAttribute` 로만** 넣는다. `innerHTML` 에는 `renderWheelSvg` 결과와 `''` 만 쓴다.

## 테스트 전략

### 방침

- `tests/app.test.mjs` **한 파일**, `node:test` + `assert/strict`, 세미콜론 없음·작은따옴표·2칸·한국어 제목(기존 `tests/split-bill.test.mjs` 관례). 4모듈은 **실제로 import** 한다(모의 금지). 시드 고정 난수(mulberry32)만 쓰고 `Math.random`·실제 시계·실제 4초 대기를 쓰지 않는다. 전체 파일이 수 초 안에 끝나야 한다(느린 것은 스폰 시험 몇 개뿐, 각 1초 이내).
- 파일 위쪽에 헬퍼를 둔다: `deepFreeze` 불필요, `mulberry32`, `rawRequest(port, rawPath, { method })`(**`node:http` 의 `http.request({ host: '127.0.0.1', port, path, method })`** — `fetch`/`new URL` 은 `..` 를 클라이언트에서 접어 버려 이탈 시험이 무의미해진다), `makeFixture()`, `makeFakeDocument(html)`.
- **서버 픽스처**(`os.tmpdir()` 아래 `mkdtemp`, `test.after` 에서 `rmSync`):
  ```
  <tmp>/root/index.html (한국어 포함)   <tmp>/root/src/a.mjs (A_MARKER)   <tmp>/root/style.css
  <tmp>/root/data.json  <tmp>/root/noext  <tmp>/root/sub/readme.html
  <tmp>/root/.env (SECRET_MARKER=1)     <tmp>/root/.git/config (GIT_MARKER)
  <tmp>/root/.claude/x.mjs (CLAUDE_MARKER)   <tmp>/root/src/.hidden.mjs (HIDDEN_MARKER)
  <tmp>/secret.mjs (PARENT_MARKER)      <tmp>/root-evil/secret.html (EVIL_MARKER)   ← 루트와 접두어가 같은 형제
  <tmp>/outside/leak.mjs (OUTSIDE_MARKER)
  <tmp>/root/link-out  = junction → <tmp>/outside           (루트 밖을 가리킴)
  <tmp>/root/viewlinks = junction → <tmp>/root/.claude      (루트 안의 점 폴더를 가리킴)
  <tmp>/root/ln.mjs    = 파일 심링크 → <tmp>/secret.mjs     (EPERM 이면 그 항목만 diagnostic 으로 남기고 건너뜀)
  ```
  junction 은 `fs.symlinkSync(target, link, 'junction')`(Windows 에서 권한 불필요 — 실측, POSIX 에서는 디렉터리 심링크로 동작). **junction 생성 실패는 건너뛰지 말고 실패로 둔다**(이탈 차단의 핵심 시험이다).
  모든 서버 시험은 응답 본문에 `*_MARKER` 가 새지 않았는지도 확인한다(`A_MARKER` 는 `src/a.mjs` 정상 응답에서만 허용).
- **가짜 document**(`makeFakeDocument(html)`): `index.html` 텍스트에서 `id="…"` 를 정규식으로 모아(CRLF 무관) 그 id 마다 `FakeElement` 를 만든다. 그 태그에 적힌 정적 `hidden`·`disabled`·`value` 속성도 초기값으로 옮긴다(D1 의 초기 상태 단언이 실제 HTML 을 반영하게). `FakeElement` 는 위 「DOM API 계약」 표면만 구현한다: 속성 저장(`textContent`·`value`·`checked`·`disabled`·`hidden`·`className`·`dataset`·`style`), `children`/`append`/`replaceChildren`/`remove`(부모 추적), `addEventListener`/`dispatch(type, eventInit)`(리스너 호출 기록), `setAttribute`·`getAttribute`·`removeAttribute`, `focus()`(`doc.activeElement` 기록), `getBoundingClientRect()`(호출 횟수 기록), `innerHTML` 세터(**대입 값 전부를 로그에 기록**), `replaceChildren` 호출 횟수 기록. `findByClass(root, cls)` 헬퍼로 행 안 요소를 찾는다. 가짜 타이머 `makeTimers()` 는 `setTimeout(fn, ms)`·`clearTimeout(id)`·`pending()`·`fire(id)`.
- `ELEMENT_IDS` 값 목록이 `index.html` 과 어긋나면 가짜 document 시험이 아니라 **A1 이 먼저** 빨강이 되게 한다.

### 시험 표

**A. 정적·계약**

| ID | 시험 | 입력 → 기대 |
|---|---|---|
| A1 | HTML ↔ `ELEMENT_IDS` 일치 | `index.html` 의 모든 `id="…"` 를 수집. `ELEMENT_IDS` 의 각 값이 **정확히 1번** 나오고, HTML 의 id 가 `ELEMENT_IDS` 값 집합의 부분집합이며 중복이 없다 |
| A2 | `index.html` 구조·접근성 정적 검사 | `<html lang="ko">`; `meta viewport`; `<script type="module" src="/src/app.mjs">` 1개; 인라인 `<script>` 본문 없음; `\son[a-z]+=` 속성 0개; `http://`·`https://` 0개; `rel="icon"` 있음; 정적 `<input>`·`<select>` 는 모두 `<label for=id>` 또는 `aria-label`; `id="result"` 요소에 `aria-live`, `id="filter-error"`·`id="bill-errors"` 에 `role="alert"`, `id="record-status"` 에 `role="status"`; `wheel-pointer` 의 위치가 `wheel-rotor` 보다 앞이고 `wheel-rotor` 요소가 **빈 요소**(`id="wheel-rotor"[^>]*></div>`) — 포인터가 회전 요소 안에 없음 |
| A3 | 색 대비·CSS 규칙 | `<style>` 의 `:root` 변수를 파싱해 WCAG 대비 계산: `--text`/`--surface`·`--text`/`--bg`·`--muted`/`--surface`·`--muted`/`--bg`·`--accent-text`/`--accent`·`--danger`/`--surface`·`--ok`/`--surface` ≥ 4.5, `--control-border`/`--surface` ≥ 3.0. `:focus-visible` 규칙에 `outline` 이 있고 두께 ≥ 2px, `@media (max-width: 800px)` 가 있고 `[hidden]` 규칙이 있다 |
| A4 | 소스 규약 스캔 | `app.mjs`·`server.mjs` 의 모든 `import … from '<지정자>'` 지정자가 `./`·`../`·`node:` 로 시작; `app.mjs` 가 `./menu-engine.mjs`·`./roulette-wheel.mjs`·`./split-bill.mjs`·`./history-store.mjs` 를 모두 import; `app.mjs` 에서 `innerHTML` 이 나오는 줄은 모두 `renderWheelSvg(` 를 포함하거나 `= ''`; `eval(`·`new Function`·`document.write` 없음 |

**U. 순수 로직**(`app.mjs`)

| ID | 시험 | 입력 → 기대 |
|---|---|---|
| U1 | `parseWholeNumber` 표 | `''`·`'   '`·`undefined`·`null` → empty / `'0'`→0, `'12000'`→12000, `' 12000 '`→12000, `'12,000'`→12000, `'9007199254740991'`→그 값 / invalid: `'1,2000'`·`'1,23'`·`'-1'`·`'1.5'`·`'1e3'`·`'0x10'`·`'abc'`·`'Infinity'`·`'９００'`(전각)·`'9007199254740992'`·`5`(숫자형) |
| U2 | `parseWeight` 표 | `''` → empty / `'1'`→1, `'0.5'`→0.5, `'2.50'`→2.5 / invalid: `'0'`·`'0.0'`·`'-1'`·`'.5'`·`'1.'`·`'1e2'`·`'abc'`·`'1,5'`·`'1' + '0'.repeat(400)` |
| U3 | `translateFilter` | `{category:'', budgetText:''}` → ok, `options` 에 `category`·`maxPrice` **키가 없다**(`'maxPrice' in options` false) / `{한식,' '}` → `{category:'한식'}` / `{'', '10000'}` → `{maxPrice:10000}` / `{한식,'0'}` → `{category:'한식', maxPrice:0}` / `{'', 'abc'}`·`{'', '-5'}` → `ok:false`, message 에 `예산` / category `undefined` → 키 없음 |
| U4 | `getCandidates`·`categoriesOf` | `DEFAULT_MENUS`+`{}` → 16개 / `{한식,'10000'}` → id `['kimchi-jjigae','bibimbap','sundae-gukbap']`(원 순서) / `{분식,'6000'}` → `['tteokbokki']` / `{'', '1000'}` → `ok:true`, `[]` / `{'', 'abc'}` → `ok:false`, `candidates: []`. `categoriesOf(DEFAULT_MENUS)` → `['한식','중식','일식','양식','분식']`. 입력 `DEFAULT_MENUS` 가 변하지 않는다 |
| U5 | `planSpin` 세 갈래 | `[]` → `{kind:'empty'}` / 1개 → `kind:'single'`, `winner === candidates[0]`, `totalDegrees` 없음, **random 호출 0회** / ≥ 2 → `kind:'spin'`, `winner ∈ candidates`, `candidates[targetIndex] === winner`, `slices.length === candidates.length`, `slices[targetIndex].label === winner.name` |
| U6 | 포인터 = 당첨 칸(전수) | 합성 후보 `{id:'m'+i, name:'메뉴'+i}` 로 n ∈ {2,3,7,16,22,39,100}, 모든 k: `random = () => (k + 0.5) / n`, `recentIds: []` → `targetIndex === k`. 또 `u` 를 0 부터 1 직전까지 997 걸음으로 훑으며 실제 `DEFAULT_MENUS` 3개 집합(전체 16·한식 5·한식+10000 3)에서: 포인터가 가리키는 각도 `(360 − (totalDegrees % 360)) % 360` 이 `slices[targetIndex]` 의 `[startAngle, endAngle)` 안, `SPIN_TURNS*360 < totalDegrees < (SPIN_TURNS+1)*360` |
| U7 | 최근 메뉴 감점 연동 | 후보 = 한식 5개 전부, `random = () => 0.1`: `recentIds: []` → 승자 `kimchi-jjigae`; `recentIds: ['kimchi-jjigae','bibimbap']` → 승자 `bibimbap`(가중치 0.25·0.25·1·1·1). 두 경우 모두 `random` 호출 **정확히 1회** |
| U8 | `nextRotation` | `(0, 2115)`→2115 / `(2025, 1935)`→4095(`4095 % 360 === 1935 % 360`) / `(2115, 2115)`→4275 / `(720, 100)`→820 / `(721, 100)`→1180. 시드 난수 300쌍(현재 0~1e5 실수·total 1800~2160 실수): 결과 ≥ current + total, `|(결과 − total) % 360|` 이 0(오차 1e-6) |
| U9 | `resolveTotalText` | `('', false, 9000원 메뉴, 4)` → `{text:'36000', userEdited:false}` / `('36000', false, 11000원, 4)` → `'44000'` / `('50000', true, 9000원, 4)` → `{text:'50000', userEdited:true}` / `('', true, 9000원, 4)` → `{'36000', false}`(비우면 편집 해제) / `('  ', true, …)` 동일 / `('50000', false, null, 4)` → `'50000'` / headcount 0·NaN·2.5 → 현재값 유지 / `('abc', true, …)` → `'abc'` 보존. `suggestTotal(menu, 4)` → 36000, `(menu, 0)` → null |
| U10 | `buildBillInput` | 정상: 행 `[{id:1,name:' 민수 ',weightText:'1'},{id:2,name:'영희',weightText:''}]`, payer 2, `'20,000'` → `ok`, `total:20000`, `participants` `[{name:'민수',weight:1,paid:0},{name:'영희',paid:20000}]`(둘째에 `'weight' in p` false, Σpaid = 20000). 오류(각각 `field`·`participantId`·키워드 단언): 이름 `''`/`'   '` → name·`이름` / `'민수'`와 `'민수 '` → 둘째 name·`중복` / 가중치 `'0'`·`'abc'`·`'-1'` → weight·`가중치` / 총액 `''`·`'0'`·`'abc'` → total·`총액` / 참가자 `[]` → participants·`참가자` / `payerId` 가 목록에 없음 → payer. 복합 입력(이름 빔 + 가중치 0 + 총액 빔) → **오류 3개가 한 번에** |
| U11 | `computeSettlement` | 고정 사례: ① 3명(1,1,1)·30000·결제자 첫째 → shares 10000×3, balance `[20000,-10000,-10000]`, transfers `[B→A 10000, C→A 10000]` ② 3명(2,1,1)·40000·결제자 둘째 → shares `[20000,10000,10000]`, transfers `[A→B 20000, C→B 10000]` ③ 3명(1,1,1)·10050·결제자 셋째 → shares `[3450,3300,3300]`(Σ 10050), transfers `[A→C 3450, B→C 3300]` ④ 1명·9000 → balance 0, transfers `[]`. 속성: 시드 난수 300건(n 1~20, 가중치 ∈ {0.5,1,1.5,2,3}, 총액 1~500000, 결제자 임의)에서 `ok:true`, Σshare === total, Σ(양수 balance) === Σ(transfer.amount), 모든 송금 `from ≠ to`·`amount > 0`. 모듈 오류: 가중치 `'1'+'0'.repeat(308)` 두 명(합 Infinity) → `ok:false`, `field:'form'` 이고 던지지 않음 |
| U12 | `buildHistoryInput` | `DEFAULT_MENUS[0]`, `('36,000', 4, date)` → `{menuId:'kimchi-jjigae', menuName:'김치찌개', category:'한식', totalAmount:36000, headcount:4, date}` / totalText `''`·`'abc'` → `totalAmount` 키 없음 / headcount `0`·`NaN`·`2.5`·`undefined` → `headcount` 키 없음 / date 없으면 키 없음. **각 결과를 실제 `createHistoryStore().addEntry` 에 넣어도 던지지 않고** 저장된 `menuId` 가 `menu.id` 와 같다 |
| U13 | 서식·오류 문구 | `formatWon(36000)`→`'36,000원'`, `(0)`→`'0원'`, `(-3450)`→`'-3,450원'`, `(1234567)`→`'1,234,567원'` / `formatEntry({menuName:'김치찌개', category:'한식', headcount:4, totalAmount:36000, date:new Date(2026,11,16,12,5).toISOString()})` → `{title:'김치찌개', meta:'12/16 12:05 · 한식 · 4명 · 36,000원'}`(시간대 무관), `totalAmount:0` → 금액 조각 없음 / `describeStoreError(new TypeError('x'))` 에 `올바르지 않습니다`, 이름이 `QuotaExceededError` 인 오류·일반 `Error` 에 `저장하지 못했습니다` |
| U14 | 저장소·deps | `getBrowserStorage({ get localStorage() { throw new Error('denied') } })`→null / `({})`→null / `({localStorage:null})`→null / `({localStorage: obj})`→obj. `createBrowserDeps` 에 위 throwing global → `storageFallback:true` 이고 `history.addEntry` 후 `listEntries()` 1건(메모리), 정상 global(`getItem/setItem` 모의) → `storageFallback:false`. `matchMedia: () => ({matches:true})` → `reducedMotion()` true, `matchMedia` 없음 → false |
| U15 | `sameCandidates` | 같은 id 열 true / 순서만 다르면 false / 길이 다르면 false / 둘 다 `[]` true |

**F. 4모듈 연동 흐름**(DOM 없이 순수 함수 + 실제 모듈 + 메모리 저장소)

| ID | 시험 | 입력 → 기대 |
|---|---|---|
| F1 | 필터→추첨→기록→정산→송금 | 저장소 `createHistoryStore()`. 필터 `{한식, '10000'}` → 후보 3 → `planSpin(random=()=>0, recentIds=store.recentMenuIds(3))` → 승자 `kimchi-jjigae`. 총액 `resolveTotalText(headcount 4)` → `'36000'`. `addEntry(buildHistoryInput(…))` → `listEntries()[0]` 가 `{menuId:'kimchi-jjigae', category:'한식', totalAmount:36000, headcount:4}`, `recentMenuIds(3)` → `['kimchi-jjigae']`, `topMenus(3)` → 1건 count 1. 같은 입력으로 `computeSettlement`(4명 균등, 결제자 둘째) → shares 9000×4, 송금 3건 합 27000 |
| F2 | 기록이 다음 추첨을 바꾼다 | 후보 3개·`random = () => 0.12`: 기록 전 `planSpin` 승자 `kimchi-jjigae` → 기록 → 같은 입력 승자 `bibimbap`(가중치 0.25·1·1) → 기록. `topMenus(3)` 에 두 id 가 모두 count 1 |
| F3 | 새로고침 유지·저장 실패 | `Map` 기반 `{getItem,setItem}` 모의: 저장소 A 에 기록 → **같은 storage 로 새 저장소 B** → `B.listEntries()` 가 같은 1건. `setItem` 이 `QuotaExceededError` 를 던지는 storage → `addEntry` 가 던지고 `listEntries()` 는 변함없음 |

**S. 서버**(`server.mjs`; HTTP 는 모두 `rawRequest`, 핸들러는 `http.createServer(createStaticHandler(fixtureRoot)).listen(0, '127.0.0.1')`)

| ID | 시험 | 입력 → 기대 |
|---|---|---|
| S1 | 기본 서빙 | `GET /`·`/index.html`·`/?a=1`·`/index.html#x`·`/src/a.mjs`·`/style.css` → 200(`process.platform === 'win32'` 에서만 대소문자 변형 `/INDEX.HTML`·`/SRC/A.MJS` 도 200 — 대소문자 구분 파일시스템에서는 단언하지 않는다). `/` 본문 바이트 === 픽스처 `index.html`(한국어 보존), `Content-Length` 일치 |
| S2 | 헤더·HEAD | `.html` → `text/html; charset=utf-8`, `.mjs` → `text/javascript; charset=utf-8`, `.css` → `text/css; charset=utf-8`. **성공·오류 모든 응답**에 `x-content-type-options: nosniff`. `.html` 응답에 `content-security-policy`(`script-src 'self'` 포함). `HEAD /` → 200, `content-length` 일치, 본문 0바이트. 오류 응답 본문이 고정 문구이며 경로·픽스처 경로 문자열을 포함하지 않음 |
| S3 | 404 | `/data.json`·`/noext`·`/package.json`(픽스처에 있음)·`/sub`·`/sub/`·`/src/`·`/nope.html`·`/src/a.mjs.`(끝 점)·`/src/a.mjs%20`·`/con.html`·`/nul.mjs`·`/aux.css`(Windows 장치 이름) → 404, 본문에 `JSON_MARKER` 등 없음 |
| S4 | 비밀 경로 | `/.env`·`/%2eenv`·`/.ENV`·`/.git/config`·`/.claude/x.mjs`·`/src/.hidden.mjs`·`/.%2Eclaude/x.mjs`·`/viewlinks/x.mjs` → **403**. `/CLAUDE~1/x.mjs`·`/ENV~1` → 200 이 아니고(403 또는 404) 본문에 마커 없음(짧은 이름이 없는 환경에서도 성립) |
| S5 | 경로 이탈 | `/../secret.mjs`·`/%2e%2e/secret.mjs`·`/..%2fsecret.mjs`·`/..%2Fsecret.mjs`·`/..%5csecret.mjs`·`/..\secret.mjs`·`/%2e%2e%2fsecret.mjs`·`/src/../../secret.mjs`·`/src/%2e%2e/%2e%2e/secret.mjs`·`/../root-evil/secret.html`·`//../secret.mjs`·`/....//secret.mjs`·`/index.html/../../secret.mjs` → **403**. `/%252e%252e/secret.mjs`(이중 인코딩) → **404**. 전부 본문에 `PARENT_MARKER`·`EVIL_MARKER` 없음 |
| S6 | 깨진 입력 | `/%zz`·`/%`·`/%E0%A4%A`·`/%00`·`/index.html%00.css`·`/a%00` → **400**. 직후 `GET /` 가 200(서버 생존). 요청 줄이 `http://evil/index.html`·`*` 형태(절대 URL·애스터리스크) → 400 |
| S7 | 드라이브·콜론 | `/C:/Windows/win.ini`·`/c%3a/x.mjs`·`/src/a.mjs::$DATA`·`/src/a.mjs:stream`·`/src/a.mjs%3a%3a%24DATA` → **403**, 본문에 `A_MARKER` 없음 |
| S8 | 링크 이탈 | `/link-out/leak.mjs`(junction → 루트 밖) → 403, `OUTSIDE_MARKER` 없음. `/viewlinks/x.mjs`(junction → 루트 안 `.claude`) → 403, `CLAUDE_MARKER` 없음. 파일 심링크 `/ln.mjs` → 403(생성 가능한 환경에서만) |
| S9 | 메서드 | `POST`·`PUT`·`DELETE`·`PATCH`·`OPTIONS` `/` → 405, `allow: GET, HEAD` |
| S10 | 스트림 오류 | `createReadStream` 주입으로 ① 첫 `read` 에서 즉시 오류 → 응답 500, 본문 고정 문구 ② 데이터 몇 바이트 후 오류 → 클라이언트가 연결 오류를 받음(응답을 끝까지 정상 수신하지 않음). 둘 다 이후 **새 요청이 정상 200**(핸들러·프로세스 생존, 테스트 프로세스에 unhandled error 없음) |
| S11 | 생성·루트 | `createStaticHandler(123)`·`('')`·`(undefined)` → `TypeError`. 존재하지 않는 루트 → 모든 요청 404(던지지 않음). 상대 경로 루트(`path.relative(process.cwd(), fixtureRoot)`)도 동작 |
| S12 | `parseRequestPath` 표 | `'/'`→`{ok,[]}` / `'/a/b.mjs?x#y'`→`['a','b.mjs']` / `'//a///b'`→`['a','b']` / `'/%E2%9C%93'`→`['✓']` / `'/%252e%252e/x'`→`['%2e%2e','x']`(한 번만 디코드) / 403: `'/%2e%2e/x'`·`'/a/%2E%2E/x'`·`'/.env'`·`'/a/.b'`·`'/.'`·`'/a\\b'`·`'/%5c'`·`'/a:b'`·`'/%3a'` / 400: `'/%00'`·`'/%0a'`·`'/%zz'`·`'/%E0%A4%A'`·`'relative'`·`''`·`undefined`·`'*'`·`'http://x/y'` |
| S13 | `isAllowedFile` 표 | `[]`→false / `['index.html']`·`['a.MJS']`·`['x','y.css']`→true / `['a.json']`·`['a']`·`['.env']`·`['x','.git','config.css']`·`['a.mjs.']`·`['a.html.bak']`·`['a.mjs','b']`→false |
| S14 | `isPathInside` 표 | (임시 폴더 기반 실제 경로) `(root, root)` true / `(root, root/x)` true / `(root, root + '-evil/x')` false / `(root, root + 'x')` false / `(root, 부모)` false / `(root, root/..name/x)` **true** / `(root, root/../x)` false / `process.platform === 'win32'` 이면 `(C:\a\Root, c:\A\root\x)` true, `(C:\a\root, D:\a\root\x)` false |
| S15 | `parsePort` 표 | `undefined`·`''`→3030 / `'0'`→0, `'3030'`→3030, `'65535'`→65535 / `RangeError`: `'65536'`·`'abc'`·`'-1'`·`'3030.5'`·`' 3030'`·`'3030abc'`·`'٣٠٣٠'`·`'123456'` |
| S16 | `isMainModule` 표 | `(pathToFileURL(f).href, f)` true / argv1 이 현재 폴더 기준 상대 경로여도 true / 다른 파일 false / `undefined`·`''` false / `process.platform === 'win32'` 에서 argv1 대소문자만 달라도 true |
| S17 | `startServer` | `{ rootDir: fixtureRoot, port: 0 }` → listening, `address().address === '127.0.0.1'`, `fetch(\`http://127.0.0.1:${port}/\`)` 200, `close()`. 이미 쓰는 포트(`net.createServer().listen(0)` 의 포트)로 호출 → reject, `err.code === 'EADDRINUSE'` |
| S18 | 실제 CLI(스폰) | `process.execPath` 로 `src/server.mjs` 를 `env: { ...process.env, PORT: '0' }`(`NODE_TEST_CONTEXT` 삭제)로 실행, stdout 에서 `http://127.0.0.1:(\d+)/` 를 읽어 `GET /` 200·`GET /src/app.mjs` 200, 끝에 `kill`. (b) `PORT=abc` → 종료코드 1, stderr 에 `PORT`, stdout 에 URL 없음. (c) 점유된 포트로 `PORT=<n>` → 종료코드 1, stderr 에 포트 번호. (d) `node --input-type=module -e "import(<server.mjs 의 file URL>).then(() => console.log('imported'))"` 가 **스스로 종료**(5초 안, 코드 0, stdout `imported`) — import 만으로 소켓을 열지 않는다. 각 스폰에 타임아웃과 `finally` kill |
| S19 | 실제 리포 루트 | `createStaticHandler(리포 루트)`: `/`·`/src/app.mjs`·`/src/menu-engine.mjs`·`/src/roulette-wheel.mjs`·`/src/split-bill.mjs`·`/src/history-store.mjs` → 200, 본문 바이트 === `fs.readFileSync` 와 동일, 타입 정확. `/.env`·`/.git/config`·`/.claude/x.mjs` → **403**(`.env` 를 읽지 않는다: 상태·본문 길이 100 미만·`DFLOW_` 미포함만 단언), `/package.json`·`/CLAUDE.md`·`/README.md` → 404 |

**D. DOM 배선**(`initApp` + `makeFakeDocument` + 주입 `random`·`now`·`timers`·`history`·`reducedMotion`)

공통: `random = () => 0`(승자 = 후보 첫 칸), `now = () => 고정`, 메모리 `createHistoryStore()`, `makeTimers()`.

| ID | 시험 | 입력 → 기대 |
|---|---|---|
| D1 | 초기 상태 | `filter-category` 옵션 값 `['', '한식','중식','일식','양식','분식']`; `candidate-count` `후보 16개`; `wheel-rotor.innerHTML` 이 `<svg` 로 시작하고 `class="wheel-slice"` 16개; `history-recent-empty`·`history-top-empty` 보임(`hidden` false) 이고 목록 비어 있음; `storage-note` 숨김; `bill-rows` 자식 4개, 라디오 `checked` 정확히 첫째; `bill-total` 값 `''`; `record-btn` 비활성, `spin-btn` 활성; `bill-empty` 보임, `bill-result` 숨김 |
| D2 | 스핀 한 번(전이 경로) | `spin-btn` click → `spin-btn`·`filter-category`·`filter-budget`·`record-btn` 비활성, `wheel-box` `aria-busy` `'true'`, `result` 에 `돌리는 중`, `rotor.style.transition` 에 `4000ms`, `rotor.style.transform === \`rotate(${getState().rotation}deg)\``, 대기 타이머 1개(지연 `4300`). `dispatch('transitionend', { target: rotor, propertyName: 'transform' })` → `result` 에 `김치찌개`, `result.dataset.menuId === 'kimchi-jjigae'`, 컨트롤 재활성, `record-btn` 활성, 남은 타이머 `clearTimeout` 됨, `aria-busy` `'false'` |
| D3 | 종료 안전장치 | (a) 전이 이벤트 없이 타이머만 `fire` → 완료됨 (b) 완료 뒤 늦은 `transitionend`·타이머 → 결과 갱신 횟수가 늘지 않음(`result.textContent` 대입 기록으로 확인) (c) `target` 이 rotor 가 아닌 이벤트, `propertyName: 'opacity'` → 무시(여전히 회전 중) (d) `reducedMotion: () => true` → `transition === 'none'`, **타이머 없이 즉시** 완료되고 `transform` 은 최종값 |
| D4 | 회전 중 잠금 | 회전 중 `spin-btn` click 을 다시 dispatch → `random` 호출 수 불변·타이머 수 불변. `filter-category` 에 값을 넣고 `change`, `filter-budget` 에 `'1000'` 넣고 `input` → 후보·`innerHTML` 대입 횟수 불변이며 컨트롤 값이 상태값으로 되돌아옴. `record-btn` click 무시. 완료 후에는 모두 정상 동작 |
| D5 | 두 번째 스핀 | 첫 완료 후 `rotation1`. 다시 click → `rotation2 − rotation1 ≥ SPIN_TURNS * 360`, `(rotation2 − lastPlan.totalDegrees) % 360` 이 0(오차 1e-6), `rotor.style.transform` 이 `rotate(${rotation2}deg)`. 완료 후 `record-btn` 가 새 결과로 다시 활성 |
| D6 | 후보 0개·예산 오류 | `filter-budget` `'1000'`+`input` → `wheel-empty` 보임·`조건에 맞는 메뉴`, `spin-btn` 비활성, `후보 0개`, `rotor.innerHTML === ''`, rotor·pointer 숨김. 이어 `''` → 후보 16개로 복구(`<svg`, 16 칸), 버튼 활성. `'abc'` → `filter-error` 보임·`예산`, `spin-btn` 비활성, 예외 없음. 다시 `''` 복구 |
| D7 | 후보 1개 | `filter-category='분식'`·`filter-budget='6000'` → `wheel-single` 에 `떡볶이 세트`, svg 없음, `후보 1개`. `spin-btn` click → **대기 타이머 0개**, `random` 호출 0회, `result` 에 `떡볶이 세트`, `record-btn` 활성 |
| D8 | 기록 | 스핀 완료 후(총액칸이 자동으로 `36000`) `record-btn` click → `history.listEntries()` 1건 `{menuId:'kimchi-jjigae', category:'한식', headcount:4, totalAmount:36000, date === new Date(now()).toISOString()}`; `record-btn` 비활성·문구 `기록 완료`; `record-status` 에 `기록`; `history-recent` 자식 1개(텍스트에 `김치찌개`), `history-top` 자식 1개(`1회` 포함), 두 `*-empty` 숨김. 같은 click 을 다시 dispatch 해도 **여전히 1건**. 새 스핀 시작 시 버튼 문구·상태 복원 |
| D9 | 저장 실패 | `setItem` 이 `{name:'QuotaExceededError'}` 오류를 던지는 storage 로 만든 저장소 → 스핀·기록 click → 예외가 핸들러 밖으로 나오지 않음, `record-status` 에 `저장하지 못했습니다`, `record-btn` **활성 유지**, 목록 비어 있음. 이어 다시 스핀 가능 |
| D10 | 필터 변경과 결과 무효화 | 스핀 완료 후 `filter-category` 를 `'한식'` 으로 → 후보 5(집합이 다름): `result` 비워짐·`dataset.menuId` 없음, `record-btn` 비활성, `rotation === 0`, `rotor.style.transform === 'rotate(0deg)'`, **`getBoundingClientRect` 가 휠 재렌더 중 호출**됨(전후 호출 횟수 증가). 반대로 같은 후보 집합이 되는 변경(`filter-budget` `''` → `'99999'`) → 결과·`record-btn`·`rotor.style.transform` 그대로, `innerHTML` 대입 없음 |
| D11 | 참가자 행 | 추가 click → 행 5개, 새 행의 `.bill-name` 에 `doc.activeElement`, **기존 4행 요소가 같은 객체**, `bill-rows.replaceChildren` 호출 수 불변(초기 1회뿐). 이름 입력에 값 + `input` dispatch 후에도 행·입력 객체 동일, `replaceChildren`·`append` 호출 없음. 삭제 → 행 4개·`aria-label` 번호 재매김. 결제자 행 삭제 → 남은 첫 행이 결제자·라디오 `checked` 정확히 1개. 행이 1개뿐이면 그 삭제 버튼 `disabled`. 20행이면 `bill-add` `disabled`·추가 click 무시. 라디오 `change` → 상태 `payerId` 변경·나머지 라디오 `checked=false` |
| D12 | 정산 입력 검증 | 첫 이름 `''` → `bill-errors` 보임·`이름`, 그 `.bill-name` `aria-invalid === 'true'`, `bill-result` 숨김. 이름 둘을 같게 → `중복`. 가중치 `'0'` → `가중치`. `bill-total` `''` → `총액`. 복합이면 목록 항목 3개. 모두 던지지 않고 `spin-btn` 은 계속 동작. 바로잡고 `bill-calc` → `bill-table-body` 4행, `transfer-list` 3항목(`→` 포함), `bill-summary` 에 `총액`, `aria-invalid` 제거, `bill-errors` 숨김. 이후 이름 하나를 바꾸면 `bill-result` 숨김·`bill-empty` 보임 |
| D13 | 총액 자동 채움 | 당첨(김치찌개 9,000) 직후 `bill-total.value === '36000'`, `bill-total-hint` 에 `9,000원 × 4명`. 사용자가 `'50000'` 입력(`input`) → 다음 스핀 후에도 `'50000'`, 행 추가해도 유지. 칸을 비우고(`input`) 행을 하나 더 추가 → `'45000'`(자동 재개). `bill-apply-suggest` click → 사용자 값을 제안값으로 덮어쓰고 이후 행 추가에 따라 다시 갱신. 당첨 전에는 `bill-apply-suggest` 비활성 |
| D14 | 이스케이프 | 참가자 이름 `<img src=x onerror=alert(1)>` 로 정산 → 표 첫 칸 `textContent` 가 정확히 그 문자열, 송금 목록·요약도 `textContent`. 가짜 `innerHTML` 로그에는 `''` 와 `<svg` 로 시작하는 문자열뿐. 저장소에 심은 항목 `menuName: '<script>alert(1)</script>'` 도 최근 기록에 `textContent` 로 그대로 나오고 `innerHTML` 로그가 늘지 않음 |
| D15 | 저장소 폴백 | `createBrowserDeps(throwing localStorage global)` 를 `initApp` 에 → `storage-note` 보임(`저장소` 포함). 스핀·기록 → 최근 기록에 1건(메모리 모드로 정상 동작) |
| D16 | 이벤트 배선 | 가짜 요소의 리스너 등록 기록으로 `spin-btn`·`record-btn`·`bill-add`·`bill-calc`·`bill-apply-suggest` 에 `click`, `filter-category` 에 `change`, `filter-budget`·`bill-total` 에 `input`, `wheel-rotor` 에 `transitionend` 가 **정확히 1개씩** 등록됨(스핀을 여러 번 해도 리스너가 늘지 않음) |
| D17 | 필수 요소 누락 | `makeFakeDocument` 에서 한 id 를 뺀 문서로 `initApp` → `Error`, 메시지에 그 id. `deps.history` 를 생략해도(메모리 기본값) 동작 |

예상 신규 테스트: 약 4 + 15 + 3 + 19 + 17 = 58 건(표 하나가 `test()` 하나. 표 기반 시험은 `test` 안의 반복으로 처리). 기준선 220 → 약 278.

### 화면 작업 스모크 넷(브라우저 E2E 대체 매핑)

| # | 스모크 | 이 화면에서의 해석 | 시험 |
|---|---|---|---|
| 1 | 메뉴에서 그 화면으로 이동 | **해당 없음(사유: 단일 화면 앱, 메뉴·라우트 없음)**. 대신 `/` 가 열리고 앱이 부팅(후보 수·세 패널 표시)되는지 | B1, S1, S18(a), D1 |
| 2 | 목록이 데이터로 채워지고 비면 빈 상태 | 분류 목록·휠 칸·후보 수는 `DEFAULT_MENUS` 로 채워짐, 새 프로필의 최근 기록·TOP 3 는 빈 상태 문구 | B2, D1, D6 |
| 3 | 등록/수정 한 번이 화면 조작만으로 끝나고 목록에 반영 | 룰렛 → 기록 → 최근 기록·TOP 3 에 반영, 정산하기 → 표·송금 반영 | B3, B4, B7, D8, D12 |
| 4 | 서버가 오류를 돌려주면 화면에 오류 | **서버 데이터 호출이 없다(사유: 정적 서빙 + localStorage)**. 대신 저장 실패·입력 오류가 화면에 보이는지, 서버가 4xx 를 돌려도 안전한지 | B8, B9, B-저장실패, D9, D12, S3~S8 |

### 브라우저 스모크 `docs/tasks/TSK-02-01/browser-smoke.mjs`(npm test 밖)

- 실행: `node docs/tasks/TSK-02-01/browser-smoke.mjs`(작업 디렉터리 무관). 종료 코드 0 = 전부 통과, 1 = 단언 실패, 2 = 브라우저를 찾지 못함. 출력은 `PASS B3-a …`/`FAIL …` 한 줄씩 + 요약 — Verify 가 `verify.md` 에 붙인다. 예상 소요 20~30초(실측 아님 — 실제 4초 전이 2회 + 기동).
- 브라우저: `EDGE_PATH`/`CHROME_PATH` 환경변수, 없으면 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` → `C:\Program Files\Microsoft\Edge\Application\msedge.exe` → `C:\Program Files\Google\Chrome\Application\chrome.exe`. 없으면 사유를 출력하고 2 로 종료(조용히 통과하지 않는다).
- 서버: `process.execPath src/server.mjs` 를 `PORT=0` 으로 스폰하고 stdout 의 URL 을 읽는다(실제 CLI 경로 검증을 겸함). 끝에 kill.
- 브라우저 기동: `msedge.exe --headless=new --remote-debugging-port=0 --user-data-dir=<임시 폴더> --no-first-run --no-default-browser-check --disable-extensions --disable-gpu about:blank` → `<profile>/DevToolsActivePort` 의 포트·경로로 `new WebSocket('ws://127.0.0.1:<port><path>')`(Node 내장). `Target.createBrowserContext`(시나리오 묶음마다 새 컨텍스트 = 격리된 localStorage) → `Target.createTarget` → `Target.attachToTarget { flatten: true }` → `Page.enable`·`Runtime.enable`·`Log.enable`. 종료: `Browser.close` 후 프로세스 종료 대기(5초 한도, 넘으면 kill) → 임시 폴더를 `rmSync(…, { maxRetries: 5, retryDelay: 200 })`.
- **오류 수집기**: `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` 의 `error`·`warning`, `Log.entryAdded` 의 `error`·`warning`(404 리소스·CSP 위반 포함 — 실측). 각 시나리오 묶음 끝에 0건을 단언. **B0 자가 점검**: 수집기가 실제로 잡는지 `console.error('probe')` 와 존재하지 않는 `.mjs` 를 `fetch` 해 2건 이상 잡힘을 확인한 뒤 수집기를 비운다(0건 단언이 공허해지지 않게).
- 조작은 **실제 입력**: 클릭은 `getBoundingClientRect` 중심 좌표로 `Input.dispatchMouseEvent`(moved→pressed→released), 입력칸은 요소 `focus()` + `select()` 후 `Input.insertText`, 키는 `Input.dispatchKeyEvent`. `<select>` 만 값 대입 + `change` 이벤트(네이티브 팝업은 headless 에서 다루지 않음 — 한계로 기록).
- 결정성: 새 문서마다 `Page.addScriptToEvaluateOnNewDocument` 로 `Math.random` 을 시드 고정 mulberry32(20261216) 로 교체한다(앱 코드는 그대로). 승자는 시드로 정해지므로 **승자가 누구인지가 아니라 불변식**을 단언한다.
- **포인터 칸 확인**: 회전한 `#wheel-rotor` 의 `getBoundingClientRect` 는 회전된 외접 상자라 쓸 수 없다(프로토타입에서 `null` 이 나온 원인 — 실측). 회전하지 않는 `#wheel-box` 의 중심 x 와 `상단 + 높이 × 0.09`(원의 12시 지점 안쪽) 좌표에서 `document.elementsFromPoint(x, y)` 를 구해 `.closest('.wheel-slice')` 의 `data-index` 를 읽고, Node 쪽에서 `filterMenus(DEFAULT_MENUS, 같은 필터)[index].id` 를 계산해 `#result` 의 `dataset.menuId` 와 비교한다.

시나리오(`B` ID, 각 항목이 PASS/FAIL 한 줄):

| ID | 시나리오(컨텍스트 A: 시드 고정·애니메이션 실제) | 단언 |
|---|---|---|
| B0 | 하네스 자가 점검 | 오류 수집기가 의도적 `console.error`·404 를 잡는다 |
| B1 | `/` 열기 | `document.title` 에 `점심`, `h1` 텍스트, `#roulette-panel`·`#bill-panel`·`#history-panel` 모두 보임(폭·높이 > 0), `#candidate-count` 가 `후보 16개`(= 모듈 부팅), `document.documentElement.lang === 'ko'` |
| B2 | 목록·빈 상태 | `#filter-category` 옵션 = `['전체', ...categoriesOf(DEFAULT_MENUS)]`, `.wheel-slice` 16개, 새 프로필이라 `#history-recent-empty`·`#history-top-empty` 보임 |
| B3 | 룰렛 한 번 | 클릭 후 300ms: `#spin-btn`·`#filter-category`·`#filter-budget`·`#record-btn` 모두 `disabled`, rotor 인라인 `transform` 의 각도 `deg1 ≥ 1800`. 완료(`#result[data-menu-id]` 채워짐, 최대 6초)까지 걸린 시간 ≥ 3.5초(실제 전이 확인) · ≤ 5.5초, 완료 후 컨트롤 재활성·`#record-btn` 활성, **포인터 칸 id === `#result` id === `#result` 문구에 든 메뉴명의 id**, 스크린샷 `desktop-2-spun.png` |
| B4 | 기록 | `#record-btn` 클릭 → 버튼 `disabled`·문구에 `기록 완료`, `#history-recent li` 1개(메뉴명 포함), `#history-top li` 1개(`1회`), 빈 상태 문구 숨김. 버튼을 다시 클릭(강제)해도 `localStorage['lunch-history-v1']` 의 JSON 배열 길이 1 |
| B5 | 새로고침 후 기록 유지 | `Page.reload` → 최근 기록 1건·TOP 1건 그대로, 후보 16개로 다시 부팅 |
| B6 | 두 번째 스핀 | 다시 클릭 → 완료 시 rotor 인라인 각도 `deg2 − deg1 ≥ 1800`(항상 시계방향 누적), `deg2 mod 360` 이 새 결과의 정지각과 일치(포인터 칸 id === `#result` id 로 확인), `#record-btn` 이 다시 활성 |
| B7 | 정산 전체 흐름 | `#bill-total` 값이 `String(당첨 가격 × 4)`(자동 채움). 둘째 행 이름 입력을 클릭해 **요소에 expando(`__m = 1`)를 달고** `Input.insertText('영희')` 로 입력 → 입력 후에도 `document.activeElement` 가 같은 요소·`__m` 유지(행 재생성 없음). 셋째 행 가중치를 `2`, 둘째 행 라디오로 결제자 변경, `#bill-calc` 클릭 → 표 4행, 부담액 셀 합 = 총액, 송금 `li` 각각 `→`·`원` 포함, 송금 금액 합 = 결제자 정산 `+` 금액, 스크린샷 `desktop-3-settled.png`(전체 페이지: 정산·송금·기록·TOP 3 가 한 화면에) |
| B7b | 참가자 추가/삭제 | `#bill-add` 클릭 → 행 5개·새 행 이름칸 포커스, 삭제 클릭 → 4개, 결제자 행 삭제 시 라디오가 정확히 1개 선택 |
| B8 | 정산 입력 오류 안내 | 첫 이름 비우고 `#bill-calc` → `#bill-errors` 보이고 `이름` 포함·`aria-invalid="true"`, 같은 이름·가중치 `0`·총액 비움도 각각 안내, 콘솔 오류 0, `#spin-btn` 은 계속 활성 |
| B9 | 필터 오류·빈 상태·복구 | 예산칸에 `1000` 입력 → `#wheel-empty` 보임·`.wheel-slice` 0개·`#spin-btn` 비활성, 스크린샷 `desktop-4-empty.png`. `abc` → `#filter-error` 에 `예산`. 비우면 16칸 복구이고 rotor 인라인 각도 0(`getComputedStyle(rotor).transform` 이 항등 행렬 또는 `none`) |
| B10 | 후보 1개 | 분류 `분식` + 예산 `6000` → `후보 1개`·`#wheel-single` 보임·`.wheel-slice` 0개. 스핀 클릭 → 500ms 안에 `#result` 에 `떡볶이 세트`, `#record-btn` 활성 |
| B11 | 좁은 화면 | `Emulation.setDeviceMetricsOverride { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 }` + reload: `scrollWidth ≤ innerWidth`(가로 스크롤 없음), `#bill-panel` 의 top ≥ `#roulette-panel` 의 bottom(1단 쌓임), 주요 버튼 높이 ≥ 40, 스크린샷 `mobile-1-initial.png`; 같은 화면에서 스핀(축소 모션) → 정산 후 전체 페이지 `mobile-2-settled.png`. 이어 데스크톱 1280×900 으로 복원해 `#bill-panel` left > `#roulette-panel` left(2단) 확인 |
| B12 | 모션 줄이기 | `Emulation.setEmulatedMedia { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }` 후 스핀 → 1초 안에 완료, 포인터 칸 id === `#result` id |
| B13 | 키보드 | `Tab` 으로 `#filter-category` → `#filter-budget` → `#spin-btn` 순서로 포커스 이동(`document.activeElement.id`), 포커스된 요소의 `getComputedStyle(...).outlineWidth` ≥ 2px·`outlineStyle` 이 `none` 아님, `#spin-btn` 에서 `Enter` 키로 스핀 시작(축소 모션 상태에서 완료까지 확인) |
| B14 | 컨텍스트 A 전체 | 수집된 콘솔 오류·경고·예외 **0건** |
| B-저장실패 | 컨텍스트 B(새 컨텍스트, 모션 줄이기): 새 문서마다 `Storage.prototype.setItem` 이 `QuotaExceededError` 를 던지도록 주입 | 스핀 → 기록 클릭 → `#record-status` 에 `저장하지 못했습니다`, `#record-btn` 활성 유지, 최근 기록은 빈 상태, 콘솔 오류 0(처리된 예외는 로그를 남기지 않는다) |
| B-폴백 | 컨텍스트 C: `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError') } })` 주입 | 앱이 부팅, `#storage-note` 보임, 스핀·기록 후 최근 기록 1건, reload 후에는 비어 있음(메모리 폴백의 정직한 동작), 콘솔 오류 0 |

스크린샷(`docs/tasks/TSK-02-01/screens/`, `Page.captureScreenshot`, 데스크톱 1280×900·모바일 390×844, deviceScaleFactor 1): `desktop-1-initial.png`(B2 직후), `desktop-2-spun.png`(B3), `desktop-3-settled.png`(B7, 전체 페이지), `desktop-4-empty.png`(B9), `mobile-1-initial.png`, `mobile-2-settled.png`(B11, 전체 페이지는 `captureBeyondViewport` + `Page.getLayoutMetrics` 의 `cssContentSize` 로 clip). 모양은 자동 판정이 못 하므로 승인자가 이 파일로 본다. 커밋 용량을 위해 PNG 한 장이 약 150KB 를 넘기지 않게 한다(그 이상이면 해상도를 낮추지 말고 Verify 가 보고).

## 수용 기준 매핑

| # | spec 수용 기준 | 검증 방법 |
|---|---|---|
| 1 | 4개 모듈 연동 통합 테스트 통과 | **F1~F3**(4모듈 실사용 순수 흐름) + **U5~U7·U11·U12**(모듈 결합 지점) + **D2~D10**(실제 4모듈 import 위에서 DOM 배선). `npm test` 안에서 결정적으로 통과 |
| 2 | `node src/server.mjs` 기동 후 index.html·src/*.mjs 정상 서빙 | **S18(a)**(실제 CLI 스폰 → `/`·`/src/app.mjs` 200) + **S19**(실제 리포 루트에서 index.html·`src/*.mjs` 5개 바이트 일치·타입) + **S1·S2**(헤더). 브라우저 스모크가 같은 CLI 로 서버를 띄워 화면까지 확인(B1) |
| 3 | 경로 이탈(../) 403·404 차단 | **S4·S5·S6·S7·S8**(raw `node:http` 로 `..`·인코딩·역슬래시·NUL·콜론·junction·형제 폴더 이탈, 본문 마커 누출 0) + 층별 단위 **S12·S13·S14**. 실제 리포의 `.env`·`.git`·`.claude` 는 **S19** |
| 4 | 브라우저에서 룰렛·정산·이력 전체 동작 | **B1~B14·B7b·B-저장실패·B-폴백**(실제 Edge, CDP, 스크린샷 6장) — 룰렛(B3·B6·B10·B12), 정산(B7·B7b·B8), 이력(B4·B5), 좁은 화면(B11), 접근성(B13). `npm test` 쪽 보강은 D1~D16. 한계: 스모크는 Edge(Chromium) 한 종류, `<select>` 는 값 대입 |
| 5 | `npm test` 전체 통과 | 전체 스위트 기준선 220 대비 **신규 실패 0, 총수 감소 0**(신규 약 58 건 증가). Verify 가 전체 스위트로 변이 검증까지 수행 |

## 불변 규칙

Build·Verify 는 이 목록을 순회하며 **각 규칙마다 변이를 실제로 넣어 빨강을 확인**한다. 층이 겹치는 서버 방어(I2·I3·I5·I6)는 독립 export 를 층별로 시험해 한 층을 지워도 다른 층에 가려지지 않게 했다.

### 서버

| ID | 규칙 | 변이 예시(일부러 틀리게) | 잡는 시험 |
|---|---|---|---|
| I1 | 확장자 허용 목록은 `.html`·`.mjs`·`.css` 뿐, 그 밖의 **존재하는** 파일은 404 | `MIME` 에 `.json` 추가 또는 `isAllowedFile` 의 확장자 검사 삭제 → `/package.json` 200 | S13, S3, S19 |
| I2 | `.` 로 시작하는 조각은 요청 경로에서도 **정규화된 실제 경로에서도** 403 | (a) `parseRequestPath` 의 점 검사 삭제 (b) 7단계의 실경로 `isAllowedFile` 재검사 삭제 | (a) S12, S4 (b) S8(`viewlinks`), S4(`/CLAUDE~1/…`) |
| I3 | 디코드 **후** `..`·`\`·`:`·NUL/제어문자를 거부(400/403)하고, **디코드는 한 번만** | 디코드 전에 검사 / `:` 허용 / `decodeURIComponent` 두 번 / NUL 을 400 이 아닌 통과 | S12, S5, S6, S7 |
| I4 | 깨진 퍼센트 인코딩은 400 이고 서버는 죽지 않는다 | `decodeURIComponent` 를 `try` 밖으로 | S6, S12 |
| I5 | 루트 포함 판정은 `path.relative` + 첫 조각 `..` 비교(`startsWith` 금지) | `target.startsWith(rootDir)` 로 교체(`root-evil` 통과) 또는 `rel.startsWith('..')`(`..name` 오차단) | S14, S5(`/../root-evil/…`) |
| I6 | `realpath`(네이티브 `fs.promises.realpath`)로 심링크·junction·8.3 이름을 풀고 **루트 포함을 다시 검사** | `realpath` 생략 / `isPathInside(realRoot, real)` 삭제 | S8(`link-out`·`ln.mjs`), S4 |
| I7 | GET·HEAD 만 허용, 그 외 405 + `Allow: GET, HEAD` | 메서드 검사 삭제 / `Allow` 누락 | S9 |
| I8 | `/` → `index.html`, `?`·`#` 제거, 디렉터리·없는 파일은 404 | 쿼리를 파일명에 포함 / 디렉터리에 `stat` 없이 스트림 | S1, S3 |
| I9 | `.mjs` 는 `text/javascript; charset=utf-8`, 모든 응답(오류 포함)에 `nosniff`, `Content-Length` 정확 | `.mjs` 를 `application/javascript` 로 / 오류 응답의 `nosniff` 누락 | S2 |
| I10 | HEAD 는 본문이 없다 | HEAD 에서도 `pipe` | S2 |
| I11 | 스트림 오류에 프로세스가 죽지 않는다: 헤더 전 500, 후 `res.destroy()` | `stream.once('error')` 삭제 / `pipeline` 으로 교체(500 못 보냄) | S10 |
| I12 | 오류 응답 본문은 고정 한국어 문구이고 경로·예외 메시지·비밀을 담지 않는다 | `reply(res, 500, err.message)` / 403 본문에 요청 경로 에코 | S2, S4, S5, S19 |
| I13 | import 만으로 소켓이 열리지 않고, 직접 실행 판정은 경로 정규화·win32 대소문자 무시 | 모듈 최상위에서 무조건 `main()` / `import.meta.url === \`file://${process.argv[1]}\`` 문자열 비교 | S18(d), S16 |
| I14 | `127.0.0.1` 바인딩, `PORT` 엄격 파싱(기본 3030), 잘못된 PORT·`EADDRINUSE` 는 종료 코드 1 + 한국어 안내 | `host` 기본값 `0.0.0.0` / `parseInt` 로 `'3030abc'` 허용 / `listen` 오류 무시 | S15, S17, S18(b)(c) |
| I15 | 외부 npm 패키지 없음, import 는 상대 경로·`node:` 뿐 | 서드파티 import 추가 | A4 |

### 앱 로직

| ID | 규칙 | 변이 예시 | 잡는 시험 |
|---|---|---|---|
| I16 | 빈 예산 → `maxPrice` **키 없음**(0 아님), 빈 분류 → `category` 키 없음, 잘못된 예산은 오류 결과(throw 아님), `0` 은 유효 | `maxPrice: Number(budgetText)` / `category: category` 항상 포함 / `'0'` 을 오류로 | U1, U3, U4, D6 |
| I17 | 당첨은 `pickWeightedMenu`(`recentIds` 사용, random 1회), 휠은 `(k+0.5)/n` 로 그 칸에 세운다 → 표시 당첨 = 포인터 칸 = 기록 메뉴 | `random: () => k / n` / `recentIds` 미전달 / 휠에서 별도로 난수 한 번 더 | U6(n=22,k=15 등), U7, F2, B3 |
| I18 | 후보 0·1·2+ 분기, `computeSpinResult` 는 2+ 에서만 호출(1개는 즉시 당첨·random 0회) | 1개일 때도 휠 호출(RangeError) / 0개에서 예외 | U5, D6, D7, B10 |
| I19 | 누적 회전 `nextRotation = ceil(cur/360)*360 + total` | `cur + total` / 항상 `total` 대입(두 번째 스핀 되감기) | U8, D5, B6 |
| I20 | 휠을 다시 그릴 때 `rotation = 0`·`transition: none`·`rotate(0deg)`·강제 리플로 후 전이 복구 | 각도 리셋 누락 / 리플로 호출 삭제 | D10, B9 |
| I21 | 회전 중 컨트롤 잠금 + 핸들러 가드, 종료는 `transitionend`·타이머·축소 모션 중 **정확히 한 번** | 가드 삭제 / 타이머 삭제 / 자식 `transitionend` 도 처리 / 완료 후 타이머 미취소 | D2, D3, D4, B3, B12 |
| I22 | 후보 **집합이 바뀔 때만** 당첨·기록 상태를 무효화한다 | 모든 필터 이벤트에서 무효화 / 집합이 바뀌어도 유지 | D10, U15 |
| I23 | 기록은 결과당 1회, 실패하면 `recorded` 를 올리지 않아 재시도 가능, 결과 확정 전·회전 중에는 기록 불가 | 성공 후 버튼 활성 유지(이중 기록) / 실패해도 `recorded = true` | D8, D9, B4 |
| I24 | 기록 입력은 `menu.id/name/category` 그대로, 빈 총액·잘못된 인원은 **키 생략**(0 번역 금지) | `headcount: Number('')` / `menuId: menu.name` | U12, D8, F1 |
| I25 | 결제자는 정확히 한 명(라디오), `paid` 합 = 총액 → `settleTransfers` 가 항상 성립 | 결제자 `paid` 를 `total / n` 로 / 라디오 대신 체크박스 | U10, U11(속성), D11 |
| I26 | 정산 수치는 `splitBill`/`settleTransfers` 결과 그대로 표시(앱 자체 산수 금지) | 균등 분배 `total / n` 를 직접 계산해 표시 | U11(②: 가중 2·1·1), D12 |
| I27 | 총액 자동 채움은 사용자가 고친 값을 덮어쓰지 않고, 비우면 재개, `추천 금액 적용` 은 덮어쓴다 | 항상 덮어쓰기 / 비워도 재개 안 함 | U9, D13 |
| I28 | 검증 오류는 한국어 안내(키워드)로 모아 표시하고 핸들러 밖으로 throw 하지 않으며, 입력이 바뀌면 오래된 정산 결과를 숨긴다 | 첫 오류에서 중단 / `try/catch` 제거 / 정산 후 입력 변경 시 결과 유지 | U10, D12, B8 |
| I29 | 타이핑은 DOM 을 다시 그리지 않는다(행 추가·삭제도 해당 행만) — 포커스 유지 | `input` 마다 `replaceChildren` / 추가 시 전체 행 재생성 | D11, B7 |
| I30 | 사용자 텍스트는 `textContent`/`value`/`setAttribute` 로만, `innerHTML` 은 `renderWheelSvg` 결과와 `''` 뿐 | 이름을 `innerHTML` 로 넣기 | D14, A4 |
| I31 | 참가자 1~20명(최소 1, 최대 `MAX_PARTICIPANTS`) | 제한 삭제(0명 → 정산 오류 경로) / 21행 허용 | D11 |
| I32 | `localStorage` 접근 예외 → 메모리 폴백 + 안내, 저장 실패는 화면 안내 | `getBrowserStorage` 의 `try/catch` 삭제 / 실패를 `console` 로만 | U13, U14, D9, D15, B-저장실패, B-폴백 |
| I33 | 최근 기록 5건 최신순·TOP 3·빈 상태 문구, 새로고침 후 유지 | `slice` 한도 변경 / 정렬 반전 / 빈 상태 문구 누락 | D1, D8, F3, B4, B5 |
| I34 | HTML id 계약(`ELEMENT_IDS`)과 누락 시 즉시 실패 | HTML id 이름 변경 / 누락을 `null` 로 조용히 통과 | A1, D17, D16 |
| I35 | 접근성: 모든 입력에 label, 결과 영역 `aria-live`, 보이는 포커스, 본문 대비 4.5:1 | `--muted` 를 옅은 회색으로 / label 제거 / outline 제거 | A2, A3, B13 |
| I36 | 포인터는 회전 요소 **밖**(형제)에 고정, 2단 → ≤ 800px 에서 1단, 가로 스크롤 없음 | 포인터를 `#wheel-rotor` 안으로 / 미디어 쿼리 삭제 | A2, B3(포인터 칸 단언), B11 |
| I37 | WP-01 4모듈·`package.json`·`.claude/`·다른 작업 파일은 수정하지 않는다 | 4모듈 중 하나를 고쳐 맞추기 | **Verify 직접 명령**: `git diff --stat origin/main...HEAD -- src/menu-engine.mjs src/roulette-wheel.mjs src/split-bill.mjs src/history-store.mjs tests/menu-engine.test.mjs tests/roulette-wheel.test.mjs tests/split-bill.test.mjs tests/history-store.test.mjs package.json .claude` 와 같은 경로 목록의 `git status --short -- …` 가 **둘 다 빈 출력**(테스트가 아니라 게이트 명령; 커밋 전 작업 트리 변경도 잡는다). 기준은 `origin/main` 이다 — 로컬 `main` 은 옛 커밋이라 WP-01 전체가 변경으로 나온다 |

## 담당자 확인 필요 결정

spec 이 정하지 않아 설계자가 정했고, 승인자가 다르게 원할 수 있는 것들이다.

| # | 결정 | 이유 | 대안 |
|---|---|---|---|
| 1 | 결제자는 **라디오로 한 명**(여러 명이 나눠 낸 결제는 지원하지 않음) | 결제 합계가 항상 총액이라 `settleTransfers` 가 항상 성립하고 입력이 단순하다 | 사람별 결제액 입력(합 검증·안내 필요) |
| 2 | 총액은 **1원 이상의 정수**(소수·0 불가), 정산은 `BILL_UNIT = 100`(100원 단위, 끝수는 가중치 최대 한 명이 부담 — TSK-01-03 결정 1) | 모듈 기본값을 그대로 쓴다. 정수 unit 은 합계가 정확하다 | 단위를 고르는 select(1/10/100/1000원) |
| 3 | 기본 참가자 **4명(`참가자 1~4`)**, 최대 20명, 이름 최대 20자. 기록의 `headcount` 는 **현재 참가자 행 수** | 20명까지만 최소 송금이 보장됨(TSK-01-03). 기본 이름이 있어 곧바로 정산 가능 | 기본 0~2명, 인원 입력 별도, 사용자가 안 건드린 기본값은 기록 생략 |
| 4 | 총액 자동 채움 = **당첨 가격 × 참가자 수**, 사용자가 고친 값은 덮어쓰지 않고(비우면 재개) `추천 금액 적용` 버튼으로만 덮어쓴다 | 의도치 않은 덮어쓰기 방지 | 항상 자동·자동 채움 없음 |
| 5 | 후보 **집합이 바뀌면** 이전 당첨·기록 버튼을 지운다(같으면 유지). 같은 당첨은 **한 번만** 기록 | "표시된 당첨 = 휠이 가리키는 칸" 불변식 유지, 이중 기록 방지 | 당첨을 유지하고 기록 허용 / 여러 번 기록 허용 |
| 6 | 최근 기록 **5건**, 인기 **TOP 3**, 감점 대상 **최근 3건** 메뉴. 기록 삭제/전체 지우기 UI 없음 | spec 에 없음. `clear()` 는 파괴적이라 제외 | 지우기 버튼(확인 대화상자) |
| 7 | 서버는 `127.0.0.1` 만 바인딩(LAN 공유 불가), `.html` 에 CSP 부여, **루트의 모든 `.html/.mjs/.css`(`tests/`·`docs/` 포함) 서빙** | 로컬 서버·방어 다층. `http://localhost:3030` 으로도 접속 확인(Edge·Node). 비밀이 아닌 소스 노출은 수용 | `HOST` 환경변수, 서빙 경로를 `/index.html` + `/src/**` 로 제한 |
| 8 | 규율의 playwright 대신 **CDP 직접 구동 스모크**(Edge 필요, npm test 밖) | CLAUDE.md 가 외부 패키지·package.json 수정 금지 | Chrome/Playwright 설치 허용 시 교체 |
| 9 | 회전 **4초·5바퀴** 고정, 종료 안전장치 `+300ms`, 축소 모션이면 즉시 | 휠 모듈 권장 곡선 사용 | 설정 가능 |
| 10 | 정산은 **`정산하기` 버튼**으로 계산(실시간 아님), 입력이 바뀌면 결과를 숨김 | 입력 중 오류 안내가 번쩍이지 않게 | 실시간 재계산 |
| 11 | 회전 중에도 더치페이 입력은 가능, 필터·기록은 잠금 | 휠과 무관 | 전체 잠금 |
| 12 | 상태 코드: 형식 불량 400, 점·`..`·`\`·`:`·이탈 403, 없음·허용 안 된 확장자·디렉터리 404 | 존재 은닉과 진단 균형 | 전부 404 |
| 13 | 좁은 화면 기준 **800px 이하 1단**, 입력은 `type="text"` + `inputmode`(`type="number"` 는 잘못된 값을 `''` 로 숨겨 빈칸과 구분 못 함) | 실측 가능한 규칙 | breakpoint 변경 |

## 탐색 메모

코드베이스 지식·함정(다음 Phase 가 다시 조사하지 않도록).

- **리포 상태**: `src/` 에 4모듈, `tests/` 에 5개 테스트 파일(baseline + WP-01 4개), `index.html`·`app.mjs`·`server.mjs` 없음. `package.json`: `"type": "module"`, `engines.node >= 22`, `start = node src/server.mjs`. `.gitattributes`: `.env` 는 토큰 파일로 표시, `.claude/skills/**` 만 `eol=lf`. 이 PC 는 `core.autocrlf=true` 라 체크아웃 파일이 CRLF 일 수 있다 — `\n` 을 가정하는 코드·정규식 금지(시험의 HTML 파싱은 `\r?\n`·줄 무관 정규식).
- **4모듈 연동 함정(인수 메모의 반영 위치)**: 빈 칸 `Number('')`=0(예산·인원 — I16·I24), `Number('0x10')`=16, 후보 `[]`/1개에서 `computeSpinResult` 가 RangeError(I18), `k/n` 대신 `(k+0.5)/n`(I17), 두 번째 스핀 누적식(I19), 휠 리셋 + 강제 리플로(I20), `settleTransfers` 는 합 ≠ 0 이면 RangeError → 결제자 라디오(I25), `recentIds`/`excludeIds` 는 **배열**(Set 이면 TypeError — `history.recentMenuIds()` 가 이미 배열), 이름 `trim`·중복 금지(모듈은 `trim` 기준으로 중복 판정), 빈 가중치는 `weight` 키 생략, 기록 `date` 는 생략 시 현재(앱은 `deps.now()` 를 명시), 감점이 작동하려면 `menuId === menu.id`, `DEFAULT_MENUS` 는 깊이 동결(복사 없이 읽기만), 라벨은 8코드포인트 초과 시 `…` 로 잘림(당첨 문구는 `winner.name` 으로 표시).
- **서버 실측(Node v24.19.0, Windows 11, 프로토타입)**: ① `fs.realpathSync`(JS)는 8.3 짧은 이름 `CLAUDE~1` 을 풀지 못하고 `fs.promises.realpath`·`realpathSync.native` 는 `.claude` 로 푼다 → 네이티브만 사용(I6). 이 리포 루트에 `CLAUDE~1`(= `.claude`)·`ENV~1`(= `.env`)·`GITIGN~1` 짧은 이름이 실제로 있다(`dir /x`). ② `stream.pipeline(stream, res)` 는 오류 시 `res` 도 파괴해 500 을 못 보낸다(클라이언트 `ECONNRESET`) → 수동 `pipe` + 오류 처리(I11). ③ `rel.startsWith('..')` 는 `..name` 폴더를 잘못 막는다 → 첫 조각 비교(I5). ④ `http.request` 는 `..`·`%2e%2e`·`%5c`·`\`·`%00` 를 그대로 보낸다(`fetch` 는 접는다). ⑤ 디렉터리 junction·파일 심링크 모두 이 PC 에서 권한 없이 생성됨(파일 심링크가 안 되는 환경은 그 항목만 건너뜀). ⑥ `/con.html`·`/nul.mjs`·`/aux.css` 는 404(장치 이름 안전). ⑦ 이 환경에서 `node:test` 는 자식에게 `NODE_TEST_CONTEXT=child-v8` 를 상속시킨다 → 스폰 시 삭제. ⑧ `localhost` 로 접속해도 127.0.0.1 전용 바인딩이 Edge·Node `fetch` 모두에서 동작.
- **브라우저 실측(Edge(설치 폴더에 158·159 두 버전, 어느 쪽이 떴는지는 기록하지 않음) headless=new, CDP, Node 내장 `WebSocket`)**: 기동 약 0.8초(`DevToolsActivePort` 파일로 포트 확보), `Target.createBrowserContext` 로 격리된 localStorage 와 새로고침 지속 확인, `Page.addScriptToEvaluateOnNewDocument` 로 `Math.random` 시드 고정, `Input.dispatchMouseEvent`·`Input.insertText`·`Input.dispatchKeyEvent` 동작, `Emulation.setEmulatedMedia` 로 `prefers-reduced-motion` 이 `matchMedia` 에 반영, `Emulation.setDeviceMetricsOverride` 로 390px 모바일 가로 스크롤 없음, `captureBeyondViewport` 전체 페이지 스크린샷, `Log.entryAdded` 가 404 리소스·`console.error` 를 모두 잡음. headless 에서도 `transitionend` 가 실제 4.0~4.1초 후 발화.
- **프로토타입에서 확인된 회전**: 실제 `roulette-wheel`·`menu-engine`·`history-store` 모듈로 만든 최소 페이지(포인터 형제 배치 + 누적 회전식)에서 3번 연속 스핀 모두 포인터 칸 `data-index` 의 메뉴 id 가 `#result` 와 일치(`MATCH` 3/3), 두 번째 스핀의 행렬이 같은 승자의 첫 스핀과 같은 각도. **함정**: 회전한 `#wheel-rotor` 의 `getBoundingClientRect()` 는 외접 상자라 포인터 좌표 계산에 쓰면 `elementsFromPoint` 가 칸을 못 찾는다 → 회전하지 않는 `#wheel-box` 기준.
- **CSP 확인**: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; …` 아래에서 위 최소 페이지(외부 모듈 스크립트, `<style>`, `style.transform` 대입, `innerHTML` 로 삽입한 SVG)가 콘솔 오류 0 으로 동작. 실제 앱의 모든 기능은 B 시나리오가 확인한다.
- **정산 실측**: 균등·가중·끝수·1명·총액 0 사례와 3000건 난수(1~20명, 결제자 한 명) 모두 `RangeError` 없이 Σshare === total, Σ송금 = Σ양수 balance(설계의 고정 사례 값은 U11). `{한식, 10000}` → 3개, `{분식, 6000}` → `tteokbokki` 1개, `{1000}` → 0개, 전체 16개. 감점 예(U7)는 `random 0.1` 에서 `bibimbap`(감점 있음) vs `kimchi-jjigae`(없음).
- **시험 관례**: `node:test`·`assert/strict`, 세미콜론 없음·작은따옴표·2칸·한국어 제목, 헬퍼는 파일 안에 복제(모듈 간 테스트 import 없음), 난수는 mulberry32 시드 고정. `npm test` 글롭은 `tests/*.test.mjs`. `.claude/skills/` 안의 스킬 테스트는 실행 대상이 아니다.
- **Build 순서 권장(TDD)**: ① 서버 순수 함수(S12~S16)와 시험 → 핸들러(S1~S11) → `startServer`/`main`(S17·S18·S19) ② `app.mjs` 순수 함수(U·F) ③ `index.html`(A1~A3) → `initApp`(D) ④ `browser-smoke.mjs` 작성·실행·스크린샷. 각 단계에서 시험을 먼저 쓰고 실패를 확인한 뒤 구현한다.

### 실행·확인하지 못한 것(Build·Verify 가 채울 것)

- **실제 앱·실제 서버 코드는 아직 없다.** 위 실측은 전부 스크래치 프로토타입(서버 핸들러, 최소 휠 페이지, CDP 하네스)에서 한 것이고, `app.mjs` 의 `initApp`·가짜 document·`index.html`·CSS 는 구현·실행하지 않았다. D 시험과 B 시나리오가 실제로 통과하는지, 위 대비값이 최종 CSS 에서 유지되는지는 Build·Verify 에서 확인해야 한다.
- 시험 코드 자체를 작성·실행하지 않았으므로 「불변 규칙」의 변이를 각 시험이 실제로 잡는지는 미검증이다(Build 가 변이 검증으로 확인).
- Chrome·Firefox·Safari·모바일 실기기는 보지 않았다(Edge headless 한 종류, 모바일은 에뮬레이션). `<select>` 네이티브 팝업·IME 입력(한글 조합 중 포커스)은 CDP 로 재현하지 않았다. 숨은 탭에서 `transitionend` 가 안 오는 경우는 타이머 안전장치를 가짜 타이머(D3)로만 확인한다.
- 클라이언트가 응답 도중 연결을 끊는 경우(스트림 `close` 정리)와 Windows 가 아닌 OS 에서의 junction·대소문자·8.3 동작은 실행하지 않았다.

## 게이트 보정 기록(오케스트레이터)

Design 게이트에서 본문에 바로 반영한 것. 공개 계약·알고리즘·기대값은 바뀌지 않았다.

1. 세 `<section>` 은 `aria-labelledby` 대신 `aria-label` 을 쓴다(제목 id 가 id 계약 A1 과 충돌).
2. I37 의 비교 기준을 `main` 에서 `origin/main` 으로 바꿨다(로컬 `main` 은 초기 커밋에 머물러 있다).
3. 가짜 document 는 HTML 의 정적 `hidden`·`disabled`·`value` 를 초기값으로 옮긴다.
4. 종료 신호에서 `closeAllConnections()` 를 함께 부른다.

## Build 에서 설계와 달라진 점

공개 계약(export 이름·시그니처·id·기대값)은 바뀌지 않았다. 아래는 구현·시험 중 실제 화면과 변이 검증에서 드러나 바꾼 것.

1. **포인터 위치**: 설계의 `.wheel-pointer { top: -6px }` 는 회전한 휠의 외접 상자가 돌리기 버튼을 덮어 실제 클릭을 가로채고(390px 에서 `scrollWidth` 422) 가로 스크롤을 만들었다. 가짜 DOM 시험은 이를 볼 수 없고 브라우저 스모크(B6·B5·B11-a)만 잡았다. `.wheel-box` 에 `padding-top: 8px; overflow: hidden; overflow: clip;` 을 주고 포인터를 `top: 2px`(상자 안)로 옮겼다. 포인터는 여전히 회전 요소의 형제다(I36). 회귀 방지로 스모크에 B3b(회전 뒤 돌리기 버튼 5개 지점 hit-test)와 B1b(포인터 끝 ↔ 원 12시 지점, 형제 관계)를 추가했다.
2. **문구**: 조사 어림 표기를 피하려고 기록 상태 문구를 `기록했습니다: <메뉴명>`, 포트 사용 중 오류를 `포트 N번은 이미 사용 중입니다 …` 로 썼다. 정산 표 머리글은 `결제액` 대신 `낸 돈`.
3. **참가자 행**: 결제자 라디오 옆에 「결제」 글자 칸을 두지 않았다(좁은 화면에서 행이 두 줄로 꺾이는 것을 피함). 라디오는 `label.bill-payer-label` 안에 혼자 있고 머리글 열 이름이 「결제자」다.
4. **스모크 순서·추가**: B6 을 B5(새로고침) 앞으로 옮겼다(회전 각도 누적을 새로고침 없이 보려고, B6 에서 두 번째 기록이 생겨 B5 가 기록 2건을 확인). B3b·B1b 추가, B9 스크린샷 전에 총액·이름을 고쳐 다시 정산해 오류 잔상이 없는 화면을 남김. B11-a 에 참가자 행 칸·패널 포함·이름 칸 폭 검사(`rowFit`) 추가(변이 I36-i 가 처음엔 살아남아 보강).
5. **시험 추가**: 설계 추정 58건 대신 `tests/app.test.mjs` 는 66건. 추가분은 S2b(HEAD 는 스트림 안 열기), S10c(응답 도중 끊김 시 스트림 정리), S18a(CLI 로 `/`·`/src/app.mjs` 제공), S19(실제 리포 루트에서 점 파일 403 — `.env` 는 상태 코드·길이만 확인), U16(상수), D4b, D8b, D8c, D12b 및 기존 시험의 보강(변이 검증에서 드러난 구멍).
6. **중복 가드**: `onRecord` 의 `state.spinning` 가드와 `syncControls` 의 `busy ||` (기록 버튼)는 `lastResult` 가 스핀 시작 때 비워지므로 동작상 중복이다(변이 I21-m·I23-d 가 살아남는 이유). 방어 목적으로 남겼다.
