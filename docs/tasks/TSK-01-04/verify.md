# TSK-01-04 검증 기록 (Phase 04 — Verify)

- 작업: `TSK-01-04` 점심 히스토리 저장소 및 통계 집계 · 브랜치 `agent/312ba2ee-history-store`
- 검증 대상: `src/history-store.mjs`, `tests/history-store.test.mjs` (구현 커밋 `18662a2`, 설계 `ded1dfb`·`053ee30`·`8cf6e32`)
- 기준: `design.md` 「수용 기준 매핑」·「불변 규칙」 I1~I30, `spec.md` 수용 기준 5개
- 결론: **수용 기준 5개 모두 통과, 범위 위반 없음, skip 없음.** 변이 223개 중 생존 10개는 동치 9개(Build 목록 1 + 신규 8)와 **테스트 구멍 1개**다(V2: `recentMenuIds` 중복 판정 키를 `menuName` 으로 바꾸면 살아남음). 이 구멍은 Verify 뒤에 테스트를 보강해 막았다((h)). (a)~(g) 는 보강 전 기록이다.
- 린트: 해당 없음. 저장소 루트에 eslint·prettier·biome 설정 파일이 없고 `package.json` scripts 는 `test`·`start` 뿐이다.
- 실행 환경: Node v24.19.0, Windows. 결과 로그와 임시 파일은 `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\063209620123\scratchpad\verify\` 에 있다.

---

## (a) `npm test` 수치와 기준선 차분

| 구분 | tests | pass | fail | skipped | todo | 종료 코드 |
|---|---|---|---|---|---|---|
| 기준선 (설계·Build) | 81 | 81 | 0 | — | — | 0 |
| Verify 시작 시 `npm test` | **139** | **139** | **0** | 0 | 0 | 0 |

- 로그: `scratchpad\verify\npm-test-1.txt`. 실행 파일 목록은 `tests/baseline.test.mjs`, `tests/history-store.test.mjs`, `tests/menu-engine.test.mjs` 세 개다(`package.json` 의 `node --test tests/*.test.mjs`).
- 차분: 81 → 139 (+58, `history-store` 테스트 58개). 총수 감소 없음, 신규 실패 0. **게이트 통과.**
- Build 의 `npm test` 수치(139/139/0)와 일치한다.

## (b) 수용 기준 5개별 판정

테스트 이름이 아니라 독립 스크립트(`scratchpad\verify\accept.mjs`)로 모듈을 직접 불러 실제 출력을 확인했다. 아래 값은 그 실행 결과다.

| # | 수용 기준 | 판정 | 근거 (독립 스크립트 실제 출력) |
|---|---|---|---|
| 1 | 메모리·모의 storage 양쪽 영속 동작 | **통과** | 메모리 모드: 1건 추가 후 `listEntries().length` = 1, 별도 `createHistoryStore()` 인스턴스는 0건(인스턴스 간 격리). 모의 storage(getItem·setItem 만 보유): 기본 키 `lunch-history-v1` 아래 JSON 배열 문자열 저장 확인. 같은 storage 를 보는 두 번째 인스턴스가 `["x"]` 를 보고, 첫 인스턴스의 쓰기 뒤에는 `["y","x"]` 를 본다(매 호출 재읽기). 다른 키(`other`)는 기본 키에서 보이지 않음(`[]`). `clear()` 전 기본 키 값은 항목 1건의 JSON 문자열, `clear()` 후 값은 `"[]"`이고 `listEntries()` 는 0건이다(별도 확인 실행). 같은 storage 의 다른 키 항목 1건 유지, `clear()` 뒤 `addEntry` 정상 동작(`["q"]`). |
| 2 | 최신순 조회·중복 제거 `recentMenuIds` | **통과** | `listEntries` 가 date 내림차순: 입력 순서 old·mid·new·backfill(날짜 12-07) → `["new","backfill","mid","old"]`(뒤늦게 넣은 과거 날짜가 제자리). 같은 시각 두 건은 나중에 추가된 것이 앞 `["t2","t1"]`. `recentMenuIds()` 를 a,b,a,c,b,d 순서로 기록한 뒤 호출 → `["d","b","c"]`(기본 3, 서로 다른 ID 3개), `(10)` → `["d","b","c","a"]`, `(0)` → `[]`, 빈 저장소 → `[]`. 중복 제거는 가장 최근 등장 위치 기준(p,q,p → `["p","q"]`). |
| 3 | `topMenus` 횟수 정렬 | **통과** | b,a,a,c,c,c,b,d 기록 → `[{c,3},{b,2},{a,2},...]` 내림차순, `topMenus(1)` → c 한 건. 동점(m1 과 m2 각 1건)은 가장 최근 기록 쪽이 앞 `[m2, m1]`. 항목 키는 정확히 `menuId`·`menuName`·`count`. headcount·totalAmount 가 집계에 들어가지 않음(9·99999 를 넣어도 count 는 1 씩). |
| 4 | 깨진 JSON 안전 복구 | **통과** | 저장값 `not json{`·`{}`·`null`·`"x"`·`5`·빈 문자열 각각에서 `listEntries`·`recentMenuIds`·`topMenus` 가 던지지 않고 모두 `[]`. 혼합 배열 `[1,"x",null,{menuId:""},정상1건,{menuId:"g2"}]` → 정상 1건(`good`)만 남고 불량 항목은 개별 제거. `getItem` 이 `undefined` 반환 → 전부 `[]`. `getItem` 이 던짐 → 읽기 계열 전부 `[]`(던지지 않음). 깨진 값 위에서 읽기 3종을 호출해도 `setItem` 호출 0회(읽기는 쓰지 않음). 깨진 `garbage` 위에서 `addEntry` 하면 저장값이 정상 배열 1건(`["fresh"]`)으로 덮인다. |
| 5 | `npm test` 전체 통과 | **통과** | (a) 참조. 139/139, fail 0, 종료 코드 0. |

참고: 수용 기준 2 의 중복 제거는 실제 ID 기준으로 정확하다. 다만 "같은 `menuId`·다른 `menuName`" 에 대한 `recentMenuIds` 단언이 없다는 점은 (c)·(f)의 V2 로 드러났다. 판정은 통과로 두되 구멍을 명시한다.

## (c) 변이 검증 요약

### 방법
- Build 의 러너(`scratchpad\build\run.mjs`)를 `scratchpad\verify\run.mjs` 로 복사한 뒤 다음을 바꿨다. (1) 저장소 `src/`·`tests/` 전체와 `package.json` 을 작업 복사본(`verify\work\`)에 복사. (2) 실행 명령을 `node --test tests/baseline.test.mjs tests/history-store.test.mjs tests/menu-engine.test.mjs`(전체 스위트)로 변경. (3) 로드 판정 기준을 58 이 아니라 **139** 로 변경. 기준선이 139/fail 0 이 아니면 중단하도록 했다.
- 변이 치환·문법 검사(`node --check`)·로드(139) 세 조건을 통과한 변이만 "빨강"·"생존" 으로 셌다. 나머지는 SETUP-ERROR·SYNTAX-ERROR·LOAD-FAIL 로 따로 셌다.
- 저장소 원본(`src/history-store.mjs`)과 Build 폴더 파일은 바꾸지 않았다. 변이는 `verify\work\` 에서만 적용했고 매 변이 뒤 원본을 복원했다. 실행 뒤 `src/history-store.mjs` sha256 은 시작 값과 같다(섹션 (e)).
- 실행 로그: `scratchpad\verify\mutation-run.log`, 결과: `scratchpad\verify\results.json`.

### 총괄

| 항목 | 수 |
|---|---|
| 돌린 변이 총수 | **223** (Build 199 + Verify 신규 24) |
| 적용됨 (치환 성공·문법 통과·139 로드) | **223** |
| 무효 (SETUP-ERROR / SYNTAX-ERROR / LOAD-FAIL) | **0** |
| 빨강 (KILLED) | **213** (Build 198 + 신규 15) |
| 생존 (SURVIVED) | **10** (Build 1 + 신규 9) |

### (c-1) Build 목록 199개 재실행 (전체 스위트 기준)
- 결과: 빨강 198 / 생존 1. 생존 1건은 I23 "읽기에서 배열 항목을 객체로 취급" (Build 와 같은 결과). 판정은 (c-3).

### (c-2) Verify 신규 변이 24개

Build 목록에 없는 자리(비교 연산자 경계, 정렬 비교식, `break`/`continue`, 기본값, null/undefined 처리, try/catch 범위)를 골랐다.

| ID | 자리 | 변이 | 결과 | 실패 수 |
|---|---|---|---|---|
| V1 | recentMenuIds | 한도 비교 `>=` → `>` | 빨강 | 5 |
| V1 | recentMenuIds | 한도 비교 `>=` → `===` | **생존 (동치)** | 0 |
| V1 | recentMenuIds | 한도 검사를 항목 추가 뒤로 이동 | 빨강 | 1 |
| V2 | recentMenuIds | 중복 발견 `continue` → `break` | 빨강 | 1 |
| V2 | recentMenuIds | 중복 판정 키를 `menuName` 으로 | **생존 (테스트 구멍)** | 0 |
| V3 | normalizeLimit | 음수 검사 `< 0` → `< 1` (0 거부) | 빨강 | 2 |
| V3 | normalizeLimit | `null` 을 기본값으로 보지 않음 | 빨강 | 4 |
| V4 | newestFirst | 동시각 타이브레이커 방향 반전 | 빨강 | 2 |
| V4 | newestFirst | 시각 파싱을 `new Date(x).getTime()` 으로 | **생존 (동치)** | 0 |
| V5 | readAll | 불량 항목 `continue` → `break` | 빨강 | 2 |
| V5 | readAll | `buildEntry` 를 try 밖으로 | 빨강 | 3 |
| V5 | readAll | 비문자열 검사를 `undefined` 만 보도록 축소 | 빨강 | 1 |
| V5 | readAll | getItem 예외 복구값을 `null` 로 | 빨강 | 1 |
| V6 | buildEntry | headcount 하한 `< 1` → `< 2` | 빨강 | 5 |
| V6 | buildEntry | headcount 에 `?? 1` (검증 뒤라 동치 후보) | **생존 (동치)** | 0 |
| V7 | createHistoryStore | storageKey 기본값 제거 | 빨강 | 23 |
| V7 | createHistoryStore | `storage !== undefined` 검사 제거 | **생존 (동치)** | 0 |
| V8 | addEntry | `totalAmount` null 을 기본값으로 보지 않음 | 빨강 | 1 |
| V8 | addEntry | 반환을 `{...entry}` 대신 `entry` | **생존 (동치)** | 0 |
| V9 | topMenus | 집계 증분 `+= 1` → `+= 2` | 빨강 | 4 |
| V9 | topMenus | 기본 인자 `DEFAULT_LIMIT` → 리터럴 `3` | **생존 (동치)** | 0 |
| V9 | topMenus | `slice(0, max)` → `slice(0, Math.max(max, 0))` | **생존 (동치)** | 0 |
| V10 | clear | 빈 배열 대신 `undefined` 저장 | 빨강 | 1 |
| V10 | isRecord | `null` 검사 제거 | **생존 (동치, 아래 판정)** | 0 |

### (c-3) 살아남은 변이 전체 목록과 판정

| 출처 | 규칙 | 변이 | 판정 | 근거 |
|---|---|---|---|---|
| Build | I23 | 읽기에서 배열 항목을 `typeof === 'object'` 로 취급 | **동치** | JSON 으로는 속성이 있는 배열을 표현할 수 없다. 빈·값 배열은 `buildEntry` 의 `menuId` 결손 TypeError 로 버려진다. Build 판정과 같다. |
| Verify V1 | I16 | `ids.length >= max` → `=== max` | **동치** | `ids` 는 0 에서 시작해 한 번에 1씩만 늘고, `max` 는 `normalizeLimit` 을 거친 0 이상의 정수다. 등호를 반드시 거쳐 같은 순간에 멈춘다. |
| Verify V2 | I16 | 중복 판정 키를 `menuName` 으로(`seen.has`·`seen.add` 둘 다) | **테스트 구멍 (실재하는 동작 차이)** | 독립 확인: 같은 `menuId` `a` 를 이름 `A1`·`A2` 로 기록하면 원본은 `recentMenuIds(3)` = `["b","a"]`, 변이는 `["b","a","a"]`. 같은 ID 에 다른 이름을 넣는 `recentMenuIds` 단언이 없다. `topMenus` 의 "개명" 테스트(이름이 최신 기록을 따름)는 집계만 본다. **고치지 않고 보고한다** (f-1). |
| Verify V4 | I14 | 시각 파싱 `Date.parse(x)` → `new Date(x).getTime()` | **동치** | 저장 날짜는 모두 `toISOString()` 으로 정규화된 ISO 문자열이다(I11). 두 파싱 경로가 같은 값을 준다. |
| Verify V6 | I9·I10 | `headcount: raw.headcount` → `raw.headcount ?? 1` | **동치** | 검증 뒤의 값은 `null`·`undefined` 가 될 수 없다(정수 `>= 1` 통과). |
| Verify V7 | I7 | `storage !== null && storage !== undefined` → `storage !== null` | **동치** | 시그니처 기본값 `storage = null` 이 `undefined` 를 `null` 로 바꾼다. |
| Verify V8 | I13 | `return { ...entry }` → `return entry` | **동치** | `entry` 는 `write()` 에서 JSON 으로 직렬화된 뒤 반환되며, 반환 뒤 어디에도 참조가 남지 않는다. 호출자가 고쳐도 저장소에 영향이 없다. |
| Verify V9 | I17·I21 | `topMenus(limit = DEFAULT_LIMIT)` → `limit = 3` | **동치** | `DEFAULT_LIMIT` 이 3 이다. |
| Verify V9 | I17 | `slice(0, max)` → `slice(0, Math.max(max, 0))` | **동치** | `max` 는 `normalizeLimit` 이 0 이상으로 보장한다. |
| Verify V10 | I8·I13 | `isRecord` 에서 `value !== null` 제거 | **동치 (계약 기준)** | `addEntry(null)` 은 원본 `TypeError`(직접 던짐), 변이는 `input.menuId` 읽기에서 네이티브 `TypeError` 를 낸다. 클래스가 같고 저장소는 건드리지 않는다. 읽기 경로는 `buildEntry(null)` 이 `TypeError` 를 던져 기존처럼 버려진다. 메시지만 다르고 설계 계약(클래스만 단언, A10)은 같다. |

**테스트 구멍으로 판정된 변이는 V2 한 건이다.** 나머지 9건은 동치다.

## (d) I28·변경 범위·skip 확인

- **I28 (import 없음)**: `grep -nE "^import|require\(" src/history-store.mjs` → 출력 없음, exit 1. **통과.** 로드 시 부작용은 정적 확인만 했다(변이 대상 아님, 설계 기준).
- **변경 범위**: `git diff --name-only origin/main...HEAD` →
  - `docs/tasks/TSK-01-04/build.md`
  - `docs/tasks/TSK-01-04/design.md`
  - `docs/tasks/TSK-01-04/spec.md`
  - `docs/tasks/TSK-01-04/state.json`
  - `src/history-store.mjs`
  - `tests/history-store.test.mjs`

  허용 범위(`src/history-store.mjs`, `tests/history-store.test.mjs`, `docs/tasks/TSK-01-04/`) 안이다. `package.json` 은 변경 없음(`git diff -- package.json` 출력 0줄). **통과.**
- **작업 트리**: 검증 시작 시 `git status --short` 는 `M docs/tasks/TSK-01-04/state.json` 하나였다(오케스트레이터 소유의 미커밋 변경, 검증 전부터 있었음). 검증 중 저장소에 만든 파일은 이 `verify.md` 뿐이다.
- **skip·todo·only**: `grep -nE "\.(skip|todo|only)\b|skip:|todo:|only:" tests/history-store.test.mjs` → 출력 없음. 실행 결과도 `skipped 0`, `todo 0`. **통과.**

## (e) 해시 확인

| 파일 | 기대값 | 시작 | 끝 (변이 실행·문서 작성 뒤) | 판정 |
|---|---|---|---|---|
| `src/history-store.mjs` | `fe4d7a47dfef7d8095cb7d2e1c7d29f42554593272d5944843e7e8e27d46d25f` | 동일 | 동일 | **일치** |
| `tests/history-store.test.mjs` | `b670043a25522a728f70b36ce57335b1a9d70cacaaa5d9e242cc483a5e76a9dc` | 동일 | 동일 | **일치** |

변이는 `verify\work\` 에서만 적용했으므로 저장소 원본은 바뀌지 않았다. 원본 `src/`·`tests/` 는 Verify 세션에서 쓰기 작업을 하지 않았다.

## (f) 발견한 문제

1. **테스트 구멍 (V2, 고치지 않음)**: `recentMenuIds` 의 중복 판정이 `menuName` 기준으로 바뀌어도 어떤 테스트도 실패하지 않는다. 독립 확인으로 실제 동작 차이를 재현했다(`["b","a"]` → `["b","a","a"]`). 같은 `menuId` 에 다른 `menuName` 을 넣고 `recentMenuIds` 가 ID 기준 중복 제거를 하는지 확인하는 단언을 `tests/history-store.test.mjs` 에 추가하면 막힌다. 수정은 Build 규율로 회귀해야 하며 Verify 는 고치지 않는다. 이 구멍은 수용 기준 2(중복 제거)의 정확성 우려이나, 현재 기대 동작 대비 실패로 번지지는 않는다.
2. **Build 러너의 범위 한정 (기록만)**: `scratchpad\build\run.mjs` 는 `tests/history-store.test.mjs` 만 돌리고 기준을 58 로 잡았다(`src/menu-engine.mjs` 만 복사). 전체 스위트 기준 변이 검증이라는 요구(E2E 규율)에 맞지 않아 Verify 에서 러너를 고쳐 다시 돌렸다. Build 원본 파일은 바꾸지 않았다.
3. **Build 의 동치 생존 1건 (I23)** 은 Verify 에서도 동치로 판정했다. 변경 없음.

문제 1 이 "수정 필요"인지는 오케스트레이터가 판단한다. 이 Verify 의 수용 기준 판정에는 영향을 주지 않는다(수용 기준 2 는 실제 ID 기준 중복 제거를 확인했다).

## (g) 실행하지 않은 것

- **린트**: 저장소에 린트 설정·스크립트가 없어 실행하지 않았다.
- **다른 Node 버전**: Node v24.19.0 에서만 실행했다(Node 22 는 확인하지 않음).
- **테스트 파일 자체의 변이**: 테스트 파일을 변이하는 메타 검증은 하지 않았다(테스트 단언 품질은 결과와 독립 스크립트로 간접 확인).
- **R27 류 부작용 변이**: 설계상 변이 대상이 아니므로 돌리지 않았다. I28 은 grep 과 `package.json` 불변으로만 확인했다.
- **E2E·브라우저 실행**: 해당 없음(모듈 단위 작업, UI 없음).
- **Build 러너 파일**: `scratchpad\build\` 의 `run.mjs`·`mutations.mjs`·`results.json` 은 바꾸지 않았다. 수정본은 `scratchpad\verify\` 에만 있다.

## (h) 구멍 V2 보강 (Verify 뒤, 오케스트레이터)

- **보강**: 기존 테스트 R2 에 단언 2개를 더했다. 같은 `menuId` 를 다른 이름으로 기록하면 ID 하나로 합치고(`["b","a"]`), 이름만 같고 `menuId` 가 다르면 따로 센다(`["b","a"]`). 구현(`src/history-store.mjs`)은 바꾸지 않았다(sha256 이 (e) 와 같다).
- **빨강 확인**: 저장소 복사본에 V2 변이(`seen.has`·`seen.add` 를 `menuName` 으로)를 넣고 전체 스위트를 돌리니 tests 139 / pass 138 / fail 1 이고, 실패한 것은 R2 다. 보강 전에는 fail 0 이었다.
- **초록 확인**: 원본에서 `npm test` 는 tests 139 / pass 139 / fail 0 / skipped 0 이다. 테스트 이름과 개수는 그대로다.
- **변이 집계(보강 뒤)**: V2 가 빨강이 되어 223개 중 빨강 214 / 생존 9 이고, 생존 9개는 모두 동치다. 다시 돌린 변이는 V2 하나다. 단언을 더하기만 했으므로 나머지 222개의 결과는 (c) 를 그대로 쓴다.
- 보강 뒤 `tests/history-store.test.mjs` sha256: `9e9356eeeec43905618c0a61cf449e639f5bd900c287dbec863e44b1ae75c205`
