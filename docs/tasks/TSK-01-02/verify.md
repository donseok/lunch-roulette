# TSK-01-02 검증 기록 (Phase 04 — Verify)

- 작업: `TSK-01-02` SVG 룰렛 휠 렌더링 및 각도·당첨 계산 · 브랜치 `agent/e4e397a5-roulette-wheel`
- 검증 대상: `src/roulette-wheel.mjs` (sha256 `25bab90ee04bdfb3cacc273b6e658879228eae5dabb0632b42344969be8e333c`), `tests/roulette-wheel.test.mjs` (Build 커밋 `e10480b`, 설계 `9fe72d5`)
- 기준: `design.md` 공개 계약·불변 규칙 R1~R31, `spec.md` 수용 기준 5개, `build.md` 의 주장(확인 대상으로만 사용)
- 환경: Windows 11, Git Bash, Node v24.19.0
- 결론: **PHASE_RESULT: ok.** 수용 기준 5개 모두 독립 확인으로 통과. `npm test` 116/116. 변이 171건 중 생존 7건은 동치 5건(판단 근거 있음)과 테스트 커버리지 구멍 2건이다. 커버리지 구멍은 수용 기준 위반이 아니므로 차단 사유가 아니다(발견 사항 참고).

---

## (a) `npm test` 수치와 기준선 차분

| 구분 | tests | pass | fail | skipped | todo |
|---|---|---|---|---|---|
| 기준선 (repo 내 다른 테스트 2개 파일) | 81 | 81 | 0 | 0 | 0 |
| Build 후 (`e10480b`) | 116 | 116 | 0 | 0 | 0 |
| Verify 최종 실행 | 116 | 116 | 0 | 0 | 0 |

- `npm test` 종료 코드 0. 최종 로그: `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\npm-test-final.txt`.
- 차분: 신규 실패 0, 총수 81 → 116 (기준선 이상, 감소 없음). 신규 테스트 35개 전부 통과(`tests/roulette-wheel.test.mjs` 단독 실행 tests 35 / pass 35 / fail 0).
- skip·todo·only: 테스트 파일에서 `.skip`·`.todo`·`.only`·`skip:`·`todo:`·`only:` 매치 0건. 실행 결과도 skipped 0, todo 0.
- 린트: 해당 없음. `package.json` scripts 는 `test`·`start` 뿐이고 린트 도구가 없다.

## (b) 수용 기준 5개 판정

테스트 이름이 아니라 공개 함수를 테스트와 별개인 스크립트(`accept.mjs`)에서 직접 호출해 확인했다.

| # | 수용 기준 | 판정 | 독립 확인 내용 |
|---|---|---|---|
| 1 | 2개 미만 입력 RangeError | **통과** | `[]`, `['a']`, `[{id,name}]` 에 대해 `buildWheelSlices` 와 `computeSpinResult` 모두 `instanceof RangeError`. 2개 입력은 정상 |
| 2 | 슬라이스 각도 합 360도 | **통과** | n = 2..200 전수(칸 20,099개). 합 오차 최대 0, `startAngle[0] === 0`, `endAngle[n-1] === 360`, 인접 칸 `startAngle[i] === endAngle[i-1]` 정확 일치 |
| 3 | 회전 최종각과 당첨 섹터 일치 | **통과** | n = 2..60 × 모든 칸 k × 난수 u 4종(`k/n`, `(k+0.5)/n`, `(k+1)/n − 1e-12`, `(k+0.25)/n`) × turns 6종(0, 1, 2, 5, 17, 1000) = **43,896회**. 각 회에 대해 `θ = (360 − totalDegrees mod 360) mod 360` 을 직접 계산해 θ 를 포함하는 칸(좌폐우개, 정확히 1개)의 index 가 `targetIndex` 와 같고, `winner === items[targetIndex]`, `|θ − 칸 중앙| < 1e-6`, `turns·360 < totalDegrees < (turns+1)·360` 확인 |
| 4 | SVG 문자열 및 특수문자 이스케이프 | **통과** | `<svg ` 시작·`</svg>` 끝, 라벨 `a&<>"'` 가 `a&amp;&lt;&gt;&quot;&#39;` 로 나옴, 본문에 맨 `&` 없음(엔티티 5종 외 `&` 0건), 텍스트 노드 3개 정확, 악성 color(`"/><script>…`)가 속성을 탈출하지 못함, 요소 종류 집합 `{svg, g, path, text}` |
| 5 | npm test 전체 통과 | **통과** | 종료 코드 0, 116/116 (a 참조) |

보조 확인(오류 클래스·경계, `accept.mjs` 의 `extra error classes`): random 이 1·NaN·문자열이면 RangeError, turns 1.5 는 RangeError, turns `'5'` 는 TypeError, −1 과 1001 은 RangeError, turns 0 은 유효(`totalDegrees` 270), size 9 는 RangeError, size `'320'` 은 TypeError, 공백 라벨은 TypeError, 숫자 라벨은 TypeError, 구멍(hole) 원소는 TypeError. 전부 통과.

## (c) 변이 검증

### 방법

- 변이는 **복사본**에서만 돌렸다: `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-02-verify\` (package.json, src/, tests/ 사본). 매 변이마다 사본의 `src/roulette-wheel.mjs` 만 바꾸고 `node --test --test-reporter=tap tests/*.test.mjs`(전체 스위트, 테스트 파일 3개: repo 의 `tests/` 전부)를 돌린 뒤 원본 텍스트로 되돌렸다. 마지막에 사본 sha256 이 원본과 같음을 확인했다.
- 변이 정의는 Build 목록을 쓰지 않고 **Verify 가 규칙마다 새로 작성**했다(`mutants.mjs`). 규칙 R1~R31 전부에 최소 1개, 대표 변이를 여러 개 넣었다. 변이 치환 대상 문자열은 원본에 **정확히 1번** 나와야 하고 결과가 원본과 달라야 한다는 검사를 통과한 것만 실행했다(적용 실패 0건).
- 하니스 내부 수정 1건: 변이 정의에 U+FFFE·U+FFFF 원문 문자가 들어가 치환 대상이 안 맞던 것을 실행기에서 `\uFFFE`·`\uFFFF` 이스케이프 텍스트로 정규화했다(R25a·R25f·R25j 가 이 때문에 처음에 적용 실패). 소스·테스트 파일 자체에는 원문 U+FFFE/U+FFFF 가 없다(`grep -P` 0건 확인).
- 깨진 변이 구분: 변이 코드 자체가 SyntaxError·로드 실패로 깨진 것은 0건이다. ReferenceError 2건(R30b `document`, R30e `window`)은 design 이 신호로 정한 의도된 것이라 예외로 표시했다. R1a(함수 이름 변경)는 계약 위반 자체가 로드 실패로 드러나는 예외로 표시했다.
- 결과 파일(규칙·변이당 한 줄): `C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-02-verify\results.jsonl` (필드 `id, rule, desc, applied, exit, fail, failing, kind, killed`, 추가로 `kind_of_mutant`).

### 집계 (results.jsonl 에서 셈)

| 항목 | 수 |
|---|---|
| 변이 총수 | **171** |
| 적용됨 | 171 (적용 실패 0) |
| 잡힘 (`npm test` 종료 코드 1) | **164** |
| 살아남음 | **7** (R6, R12b, R27a, R27m, R27n, R27r, R30a) |
| 잡힌 방식: 단언 실패가 포함된 변이 | 160 |
| 잡힌 방식: 단언 없이 예외만 (R1a 로드 실패, R13d·R13e·R15e 동결 입력 TypeError) | 4 |
| 의도된 ReferenceError 신호 (R30b, R30e) | 2 (단언 실패도 함께 발생) |

### 규칙별 표

| 규칙 | 변이 | 잡힘 | 생존 | 생존 ID | 잡은 방식(대표) |
|---|---|---|---|---|---|
| R1 export 표면 | 4 | 4 | 0 | - | 로드 실패(R1a, 이름 변경 예외), E1/E3 단언 |
| R2 좌표계 | 3 | 3 | 0 | - | B1·B5·B6 단언, 일부 RangeError |
| R3 정지각 식 | 5 | 5 | 0 | - | C2·C3 단언 |
| R4 칸 중앙 정지 | 4 | 4 | 0 | - | C2·C3·C7, C8(호출 횟수) |
| R5 floor(u·n) | 5 | 5 | 0 | - | C2·C3·C7 |
| R6 Math.min 가드 | 1 | 0 | 1 | R6 | 동치 (아래 판단) |
| R7 random 반환 검사 | 5 | 5 | 0 | - | C7, RangeError |
| R8 random 호출 규칙 | 5 | 5 | 0 | - | C5·C6·C8 |
| R9 turns | 9 | 9 | 0 | - | C4·C5·C6·C9 |
| R10 반환 키 | 4 | 4 | 0 | - | C1, E2/C1 |
| R11 winner 원본 | 4 | 4 | 0 | - | C10, C2·C3 |
| R12 검증 순서 | 3 | 2 | 1 | R12b | C6·C9 (R12b 는 아래 판단) |
| R13 입력 불변 | 5 | 5 | 0 | - | 동결 입력 TypeError, B1·B2, V1·V2 |
| R14 items 검사 | 4 | 4 | 0 | - | B2·B3·C9 |
| R15 원소 검사 | 7 | 7 | 0 | - | B4·B5·C10 |
| R16 라벨 원문·인덱스 | 3 | 3 | 0 | - | B1·B5·B9·V7 |
| R17 각도식 | 6 | 6 | 0 | - | B6(n 전수, `===`), C3, V4 |
| R18 색 | 7 | 7 | 0 | - | B7 (인접 색 비교) |
| R19 slice 키 | 3 | 3 | 0 | - | B1·B5 |
| R20 렌더 기하 | 9 | 9 | 0 | - | V4·V5·V6·V12 |
| R21 large 경계 | 3 | 3 | 0 | - | V5 |
| R22 라벨 위치 | 5 | 5 | 0 | - | V4 |
| R23 금지 요소 | 6 | 6 | 0 | - | V1 (요소 집합·속성) |
| R24 이스케이프 | 9 | 9 | 0 | - | V7·V8 |
| R25 XML 비허용 문자 | 10 | 10 | 0 | - | V9·V10 |
| R26 라벨 표시 | 8 | 8 | 0 | - | V7·V10 |
| R27 renderWheelSvg 검증 | 18 | 14 | 4 | R27a, R27m, R27n, R27r | V2·V3 (생존 4건은 아래 판단) |
| R28 수치 포맷 | 5 | 5 | 0 | - | V1·V2·V11 |
| R29 결정성 | 2 | 2 | 0 | - | V2·V11 |
| R30 모듈 성질 | 5 | 4 | 1 | R30a | E2·E3 (R30a 는 정적 규칙, 아래 판단) |
| R31 정지각 경계 여유 | 4 | 4 | 0 | - | C3·V6 |
| **합계** | **171** | **164** | **7** | | |

## (d) 생존 변이와 판단

| ID | 변이 | 판단 | 근거 (직접 실행) |
|---|---|---|---|
| R6 | `Math.min(n−1, …)` 제거 | **동치 변이 (생존 정상)** | `u < 1` 이면 `floor(u·n) ≤ n−1`. 곱셈 단조성으로 최댓값 `u = 1 − 2⁻⁵³` 만 보면 충분하고, n = 2..100000 전수에서 위반 0건. design 의 규정과 일치 |
| R27m | `label` 비문자열 검사 제거 | **오류 클래스 동치 (메시지만 다름), 판단: 수용** | 라벨 `7` 입력에서 원본과 변이 모두 TypeError. 원본은 명시 메시지, 변이는 `stripInvalid` 내부 TypeError. design 은 메시지를 단언하지 않음 |
| R27n | `color` 비문자열 검사 제거 | **오류 클래스 동치, 수용** | color `7` 에서 양쪽 모두 TypeError (메시지만 차이) |
| R27r | slice 원소 객체 검사 제거 | **오류 클래스 동치, 수용** | 원소 `null`·문자열에서 양쪽 모두 TypeError |
| R30a | `import fs from 'node:fs'` 추가 | **정적 규칙, 수용** | 런타임에서 관찰 불가. 정적 확인 결과 `src/roulette-wheel.mjs` 에 import·require 없음(아래 (e)). design 이 grep 확인으로 정한 항목 |
| R12b | options 형태 검사 전에 turns 를 읽음 | **커버리지 구멍 (실제 차이 있음)** | 함수 객체 `options` 에 `turns: 1.5` 를 달면 원본은 TypeError(options 형태), 변이는 RangeError(turns 값). 두 함수 모두 같은 클래스가 아닌 입력이 있는데 C9 가 이를 잡지 못함. 수용 기준 위반 아님 |
| R27a | `renderWheelSvg` 의 slices 배열 검사 제거 | **커버리지 구멍 (일부 입력에서 클래스 차이)** | `{length: 0}` 입력은 원본 TypeError, 변이 RangeError. 숫자·문자열·null 등 다른 비배열은 양쪽 모두 TypeError(이후 `.map` 에서 던짐). 생존은 테스트 어디도 `{length: 0}` 같은 array-like 입력의 오류 클래스를 단언하지 않았다는 뜻. 수용 기준 위반 아님 |

생존 5건(R6, R27m, R27n, R27r, R30a)은 Build 의 판단과 일치한다. 생존 2건(R12b, R27a)은 Build 가 보고하지 않은 것이고, Verify 가 새로 찾았다.

## (e) 정적 확인

- `src/roulette-wheel.mjs` 에 `^\s*import`, `require(`, `document`, `window`, `console`, `process` 매치 0건.
- `git diff --name-only origin/main` 결과: `docs/tasks/TSK-01-02/{build.md, design.md, spec.md, state.json}`, `src/roulette-wheel.mjs`, `tests/roulette-wheel.test.mjs`. 허용 범위 밖 파일 없음.
- `package.json`: `git diff --quiet origin/main -- package.json` 통과(변경 없음).
- 작업트리 상태: `M docs/tasks/TSK-01-02/state.json` 한 건. 이는 Build 시작 전부터 있던 오케스트레이터의 변경이며 Verify 는 건드리지 않았다. 이 파일은 `verify.md` 생성 외에는 변경하지 않았다.
- 소스 해시: 작업트리 = HEAD(`e10480b`) = `25bab90e…e333c`.

## (f) 발견 사항

1. **(사소, 설계 미정 영역) 제어문자만으로 된 라벨 허용.** `buildWheelSlices(['\u0001', 'b'])` 는 통과하고, `renderWheelSvg` 는 그 칸의 `<text>` 를 빈 문자열로 그린다. 공백 라벨 검사는 `trim()` 기준이라 U+0001 은 걸리지 않는다. spec·design 에 규정이 없어 차단 사유는 아니다. 필요하면 TSK-02 이전에 정의를 정하면 된다.
2. **(사소, 테스트 커버리지) R12b 와 R27a 의 구멍.** 위 (d) 참고. 두 입력을 C9·V3 에 추가하면 잡힌다. 수정은 하지 않았다(Verify 경계).
3. **(확인) Build 의 "생존 5건" 주장은 맞다.** 다만 Build 의 변이 176건 목록은 재실행하지 않았다. Verify 는 자체 171건을 썼다(규칙 중복 포함).
4. **(확인) 라벨 렌더 방향.** `text-anchor="end"` 와 `rotate(mid−90)` 조합에서 칸 라벨은 중심에서 림 쪽으로 읽힌다(Build 「확인하지 못한 것」과 같은 지적). 이는 시각 문제이며 게이트가 아니다.
5. **(확인) 기준선 대비.** 기존 81개 테스트는 그대로 통과했고 테스트 파일이나 소스를 완화한 흔적은 없다(`git diff` 에서 기존 파일 수정 없음, 신규 파일 두 개만).

## (g) 확인하지 못한 것

- 브라우저 실렌더링(라벨 가독성, 실제 CSS 회전 방향과 화면 포인터의 일치). 이 단계에서는 SVG 문자열과 수학적 좌표만 확인했다. 통합 단계(TSK-02-01)에서 `transform: rotate(totalDegrees deg)` 가 시계방향인지 화면으로 봐야 한다.
- Node 22 동작. 이 PC 에는 Node 24.19.0 만 있어서 `engines.node >= 22` 의 하한은 확인하지 못했다.
- Build 의 176건 변이 목록을 그대로 재실행하지 않았다.
- 다른 모듈(`menu-engine`, `history-store`, `split-bill`)의 변이 검증은 범위 밖이다.
- 변이 검증은 설계 규칙 기반 샘플이다. 변이 점수가 100%라는 주장이 아니다.

## (h) 오케스트레이터 추기 — 게이트 판정과 후속 조치

- **게이트 직접 실행**: `npm test` 116/116, 종료 코드 0, skip·todo 0. 소스 해시는 Build 커밋과 같다(`25bab90e…e333c`). `results.jsonl` 을 다시 집계해 171건 적용 / 164건 잡힘 / 생존 7건을 확인했다.
- **생존 R12b·R27a 는 테스트를 보강해 덮었다**(소스 변경 없음, Build 와 분리된 `test(TSK-01-02)` 커밋). C9 에 `turns` 속성을 가진 함수·배열 `options` → `TypeError`, V3 에 `{ length: 0 }` → `TypeError` 단언을 추가했다. 전체 스위트를 복사본에서 돌려 R12b 는 C9, R27a 는 V3 가 잡는 것을 확인했다. 테스트 총수는 그대로 116 이다(기존 테스트에 단언 추가). 따라서 남은 생존은 동치·정적 규칙 5건(R6, R27m, R27n, R27r, R30a)이다.
- **브라우저 확인**(게이트 아님): Edge headless 로 SVG 를 CSS `rotate(totalDegrees deg)` 로 돌리고 12시에 고정 포인터를 얹어 렌더했다. `screens/wheel-4.png` 는 4칸에서 당첨 칸 0~3 전부, `screens/wheel-sizes.png` 는 2·7·16칸과 특수문자·긴 이름이다. 회전시킨 경우 모두 당첨 칸이 포인터 아래 중앙에 왔다. 위 (g) 의 첫 항목은 Edge 정지 화면에 한해 이것으로 확인됐고, 회전 애니메이션과 다른 브라우저는 확인하지 않았다.
- 발견 사항 1(제어문자만으로 된 라벨이 빈 칸으로 그려짐)은 spec·design 이 정하지 않은 영역이라 그대로 두었다.
