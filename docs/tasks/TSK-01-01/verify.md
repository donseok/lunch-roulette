# TSK-01-01 검증 기록 (Phase 04 — Verify)

- 작업: `TSK-01-01` 메뉴 데이터 및 조건 필터·추첨 엔진 · 브랜치 `agent/5ed21fda-menu-engine`
- 검증 대상: `src/menu-engine.mjs`, `tests/menu-engine.test.mjs` (커밋 `ad6d82f`, 설계 `2b7627e`)
- 기준: `design.md` 「수용 기준 매핑」·「불변 규칙」 R1~R27, `spec.md` 수용 기준 5개
- 결론: **수용 기준 5개 모두 통과, 살아남은 변이 0, 범위 위반 없음.** 문제 몇 건은 (f)에 기록.

---

## (a) `npm test` 수치와 기준선 차분

| 구분 | tests | pass | fail | skipped | todo |
|---|---|---|---|---|---|
| 기준선 (설계) | 1 | 1 | 0 | — | — |
| 검증 시작 시 실행 | 81 | 81 | 0 | 0 | 0 |
| 변이 검증 후 최종 실행 | 81 | 81 | 0 | 0 | 0 |

- 종료 코드 0. 게이트 판정: 신규 실패 0, 총수 1 → 81 (미감소) → **통과**.
- 최종 실행 로그: `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-01-verify\final-npm-test.txt`
- 린트: 해당 없음 (저장소에 린트 도구 없음, `package.json` scripts 는 `test`·`start` 뿐).

## (b) 수용 기준 5개별 판정

| # | 수용 기준 | 판정 | 근거 테스트 (실제 단언 확인) |
|---|---|---|---|
| 1 | DEFAULT_MENUS 16건 이상 | **통과** | D1 `length >= 16`. D2 가 키 집합·id 유일·price 양의 정수·tags 비어 있지 않은 문자열 배열을 확인. D3 분류 5종 모두 존재. D4 id·분류 순서 확정. D5 깊은 동결 |
| 2 | 카테고리·예산·제외 ID 필터 정확 동작 | **통과** | F3 정확 일치, F5 maxPrice 경계 포함(10000 의 b·c 포함, 7999 는 빈 배열), F6 maxPrice 0 은 빈 배열, F8·F9 excludeIds 제외(형 변환 없음), F10 AND 결합, F1·F2 새 배열·같은 참조·입력 순서, F11 실제 데이터 검증, P16 합성 |
| 3 | recentIds 감점 가중치 추첨 검증 | **통과** | P4 가 0.25 가중치 경계(0.125·0.25·0.375·0.5)를 정확히 단언, P5 가 800회 격자 추첨으로 A=B=C=D=100, E=400 정확 카운트(0.25:1), P6 부분 recent 비율 400:100:400, P7 전부 recent 시 균등과 시퀀스 동일, P8 감점 없는 입력 변형, P9·P10·P11 난수 계약 |
| 4 | 잘못된 입력 TypeError | **통과** | F13(menus 비배열), F14(maxPrice 음수·NaN·±Infinity·문자열 등, `err instanceof TypeError` 와 `err.name` 확인), F15(빈 배열이어도 검증 먼저), F16(options·excludeIds), P13(menus), P14(recentIds·random·options), P15(빈 배열이어도 검증 먼저). 모두 `assert.throws(..., TypeError)` |
| 5 | npm test 전체 통과 | **통과** | 종료 코드 0, 81/81 통과 (a 참조) |

테스트 이름이 아니라 단언 내용을 읽었다. 난수는 전부 주입 스텁 또는 `t.mock.method(Math, 'random')` 이며, 실제 난수에 기대는 단언은 없다.

## (c) 변이 검증 요약

- 방법: `design.md` 「불변 규칙」 R1~R27 의 변이를 `src/menu-engine.mjs` 에 한 번에 하나씩 넣고, **전체 스위트 `npm test`** 가 빨강인지 확인한 뒤 원본을 복원했다. 변이 생성 스크립트는 Build 담당자의 `mutate.mjs` 를 기반으로 하되, 명령을 `npm test` 로 바꾼 사본(`mutate-full.mjs`)을 쓰고 `node --check` 로 문법 오류를 따로 가렸다. 원본 백업은 `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-01-verify\menu-engine.orig.mjs`.
- 결과 파일: `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-01-verify\results.jsonl`

| 항목 | 수 |
|---|---|
| 돌린 변이 | **103** (Build 목록 102 + 유효 변형 1 추가) |
| 적용됨 | 103 (미적용 0) |
| 빨강 — 행위·단언 실패 | **101** |
| 빨강 — 로드(링크) 문법 오류 | **1** (R1 함수 이름 변경) |
| 빨강 — 깨진 변이 (ReferenceError) | 1 (Build 의 R16 TDZ 변이 — 아래 (f) 참고, 유효 변형으로 대체해 재검증) |
| 살아남음 | **0** |

참고: "행위 빨강" 101 건 중 일부는 `assert` 실패가 아니라 **함수 안에서 나온 TypeError** 로 빨갛다. 예를 들어 R7·R24 의 `sort`·`push` 변이는 동결된 입력을 변경하려다 TypeError 가 나는데, 이는 설계가 의도한 보호(동결 입력)다. 테스트가 잡은 것은 맞지만 "단언이 직접 잡았다" 와는 구분한다.

### 변이별 결과 (요약)

| 규칙 | 변이 수 | 전부 빨강 | 잡은 테스트 (실측, 설계 목록과 교차 확인) |
|---|---|---|---|
| R1 | 3 | 3 | 함수 이름 변경 → **로드 SyntaxError** (E1 도달 전 파일 로드 실패). `export default`·상수 export → E1 |
| R2~R5 | 17 | 17 | D1·D2·D3·D4 |
| R6 | 3 | 3 | D5 |
| R7~R8 | 7 | 7 | F1·F2·F11 (동결 입력의 sort·push 는 TypeError) |
| R9 | 8 | 8 | F3·F4 (`null` 분류 변이는 F1 이 잡음, 아래 (f)) |
| R10~R11 | 5 | 5 | F5·F6·F7 |
| R12~R14 | 11 | 11 | F8·F9·F10·F11·F12 |
| R15 | 4 | 4 | F13 |
| R16 | 7 + 유효 변형 1 | 8 | F14·F15·F6. 유효 변형은 F15 |
| R17 | 5 | 5 | F16·P14·F1·P8 |
| R18 | 3 | 3 | P1·P16 |
| R19~R20 | 10 | 10 | P3·P4·P5·P6·P7 |
| R21~R23 | 8 | 8 | P9·P10·P11 |
| R24~R26 | 11 | 11 | P2·P12·P13·P14·P15·P16·P4·P8 |

설계의 「잡아야 할 테스트」 열과 실측 실패 테스트 ID 를 교차 비교했다. 설계가 적은 ID 중 하나 이상이 실제로 빨강이 된 규칙은 R1 (E1 은 로드 실패로 실행되지 않음) 과 R9 의 null 변이 (F3·F4 가 아니라 F1 이 잡음) 두 건뿐이며 둘 다 (f)에 기록했다.

### 살아남은 변이 · 미적용 변이 · 문법 오류 변이 목록

- **살아남은 변이: 없음.**
- **미적용 변이: 없음.**
- **문법·로드 오류로 빨강인 변이: R1 "함수 이름을 filterMenu 로"** (`SyntaxError`, 파일 로드 단계 실패). 이 빨강은 "틀린 구현을 잡았다" 가 아니라 "import 가 깨졌다" 의 증거다. 다른 R1 변이(`export default` 추가, `RECENT_WEIGHT` export 추가)는 E1 단언으로 잡혔다.
- **깨진 변이**: Build 의 R16 "category 가 알 수 없는 값이면 maxPrice 검증 생략" 변이는 `hasCategory` 를 선언 전에 참조해 `ReferenceError`(TDZ)가 났다. 그래서 의도한 가드를 검증하지 못한다. 같은 의도의 유효 변형(`category` 가 목록 밖이면 검증 생략)을 넣었더니 F15 단언이 잡았다.

## (d) R27 과 변경 범위, skip 확인

- **R27 (import 없음)**: `grep -nE "^\s*import |require\(" src/menu-engine.mjs` → 결과 없음. **통과.** (R27 은 설계상 변이 대상이 아니며, 로드 시 부작용 없음은 정적 확인만 했다.)
- **변경 범위**: `git diff --stat origin/main...HEAD` 가 바꾼 파일은 `src/menu-engine.mjs`, `tests/menu-engine.test.mjs`, `docs/tasks/TSK-01-01/`(build.md, design.md, spec.md, state.json) 뿐이다. `package.json`, `.claude/`, `tests/baseline.test.mjs` 는 포함되지 않았다. **통과.**
- **작업 트리 상태**: `git status --short` 는 `docs/tasks/TSK-01-01/state.json` 의 수정(오케스트레이터 소유, 검증 시작 전부터 있던 변경)만 보였다. 검증 중 만든 파일은 이 `verify.md` 와 저장소 밖 작업 폴더뿐이다.
- **skip·todo·only**: `grep` 으로 `tests/menu-engine.test.mjs` 에서 `.skip`, `.todo`, `.only`, `skip:`, `todo:` 를 찾았으나 없었다. 실행 결과도 skipped 0, todo 0. **통과.**

## (e) 원복 확인

- 변이 실행이 끝난 뒤 `cmp src/menu-engine.mjs` 로 백업(`menu-engine.orig.mjs`)과 바이트 단위 동일함을 확인했다.
- `git diff --exit-code -- src tests` → **exit 0** (변경 없음).
- 원복 후 `npm test` → tests 81 / pass 81 / fail 0, 1번 수치와 동일.
- 주의: git 출력에 `LF will be replaced by CRLF the next time Git touches it` 경고가 있었다. 줄 끝 설정 경고이며 내용 변경은 없다(`git diff` 는 0).

## (f) 발견한 문제

1. **R1 변이 (함수 이름 변경) 는 E1 이 아니라 로드 실패로 잡힌다.** `tests/menu-engine.test.mjs` 가 `filterMenus` 를 named import 하므로 파일 자체가 로드되지 않고 E1 까지 도달하지 않는다. 빨강은 맞지만 설계가 적은 E1 은 실행되지 않는다. 수정 필요 없음으로 본다(결과는 올바르게 빨강).
2. **R9 "category null 을 필터값으로 취급" 변이의 잡는 테스트가 설계 목록과 다르다.** 설계는 F3·F4 를 적었으나 실제로는 F1 (옵션 `{category: null}` 변형) 만 잡는다. F3·F4 는 `null` 을 쓰지 않는다. 커버리지는 있으나 설계 목록이 불완전하다. 필요하면 설계 문서의 R9 행을 정정한다.
3. **Build 의 `mutate.mjs` 에 깨진 변이가 있다** (R16 "category 가 알 수 없는 값이면 생략" — TDZ ReferenceError). 이 변이는 검증 결과로 채택하지 않고 유효 변형으로 대체했다. 원본 스크립트 자체는 수정하지 않았다.
4. **동결 입력에 기대는 보호**: R7·R8·R24 의 `sort`·`push` 변이는 테스트 단언이 아니라 동결에 의한 TypeError 로 빨갛다. 잡히는 것은 맞으나, 동결이 사라지면(예: 픽스처 동결 제거) 이 변이들이 단언으로만 잡혀야 한다. 현재 F1·F2·F11·P12 가 단언으로도 불변을 확인하므로 즉시 문제는 아니다.
5. **R27 은 테스트로 강제되지 않는다.** 로드 시 부작용(예: `console.log`)을 추가하는 변이는 테스트가 잡지 않는다. 설계가 이를 "정적 확인 대상" 으로 명시했고, 정적 확인(import 없음)은 통과했다.

## 실행하지 않은 것 (정직한 범위)

- 린트: 저장소에 린트 도구가 없어 실행하지 않았다.
- 변이 목록은 설계의 R1~R27 과 Build 스크립트의 변이를 다룬다. R27 의 부작용 변이는 설계상 대상이 아니므로 돌리지 않았다.
- 테스트 파일의 단언 품질은 읽기로 확인했고, 테스트 파일 자체를 변이하는 메타 검증은 하지 않았다.
