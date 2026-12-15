# TSK-01-02 Build 기록 — SVG 룰렛 휠 렌더링 및 각도·당첨 계산

- 기준 문서: `docs/tasks/TSK-01-02/design.md` (이탈 없음 — design.md 는 수정하지 않았다)
- 만든 파일: `src/roulette-wheel.mjs`(구현, `import` 없음, named export 3개), `tests/roulette-wheel.test.mjs`(테스트 35개)
- 환경: Node v24.19.0, Windows. 변이 실험은 전부 리포 밖 복사본에서 돌렸다(작업트리 소스는 한 번도 변이하지 않았다).

## 1. 빨강 증거 (테스트 먼저)

| 단계 | 명령 | 결과 |
|---|---|---|
| (a) 구현 파일 없음 | `node --test tests/roulette-wheel.test.mjs` | exit 1, `ERR_MODULE_NOT_FOUND`(`src/roulette-wheel.mjs`), tests 1 / pass 0 / fail 1 (파일 단위 실패) |
| (b) 스텁(세 export 가 `throw new Error('not implemented')`) | 같은 명령 | exit 1, **tests 35 / pass 2 / fail 33** (최종 테스트 파일 기준; 초기 34개 시점에는 pass 1 / fail 33) |

스텁에서 통과한 테스트 두 개와 이유:

- **E1** (export 표면): 스텁도 이름 있는 export 가 정확히 셋이라 통과하는 것이 정상이다. 이 테스트는 R1b·R1c·R1d(export default·보조 함수·상수 export 추가)에서 빨강이 된다 — 변이 표 참고.
- **E3** (로드 부작용 없음, 아래 「추가한 것」): 스텁도 부작용이 없어 통과한다. 이 테스트는 구현이 아니라 "불변 규칙 R30" 의 부정 변이(R30c·R30d)에서만 의미가 있고, 거기서 빨강이 된다.

스텁이 던지는 `Error` 는 `TypeError`/`RangeError` 가 아니므로 오류 클래스 단언(`assert.throws(fn, RangeError)`)이 스텁으로 우연히 통과하는 일은 없었다(33개 전부 빨강). 아무것도 증명하지 못하는 테스트는 없었다.

(결과 파일: `…/scratchpad/tsk-01-02-build/red-a-final.txt`, `red-b-final.txt`, 초기 34개 시점 `red-b.txt`)

## 2. 구현 → 초록

- `node --test tests/roulette-wheel.test.mjs`: tests 35 / pass 35 / fail 0.
- `npm test` 전체: **tests 116 / pass 116 / fail 0** (기준선 81 + 신규 35, 기존 81개 그대로 통과).
- `grep -nE "^import|require\(" src/roulette-wheel.mjs` → 결과 없음. `document|window|console\.|process\.` 사용 없음. `package.json`·`.claude/`·`state.json`·`spec.md` 는 수정하지 않았다(`state.json` 의 변경은 Build 시작 전부터 있던 오케스트레이터 변경이다).

## 3. 변이 검증

방법: `scratchpad/tsk-01-02-build/` 의 하니스(`harness.mjs`, 변이 정의 `mutations.mjs`, 단일 실행기 `run-one.mjs`)가 원본 소스를 복사본(`work/`)에만 변이해 `node:test` `run()` 으로 테스트 파일 전체를 돌리고, 실패한 테스트 이름·오류 종류(`ERR_ASSERTION` 이면 단언 실패, 아니면 예외 클래스)를 `results.jsonl` 에 한 줄씩 남긴다.

- 변이마다 치환 대상 문자열이 원본에 **정확히 한 번** 나타나는지, 치환 결과가 원본과 **다른지** 를 검사한다(위반 시 "적용 실패"로 기록). 최종 실행에서 **적용 실패 0건**.
- 변이는 하나씩 따로 넣고 매번 원본으로 되돌렸다. 마지막에 복사본의 sha256 이 원본과 일치함을 확인했고, 작업트리의 `src/roulette-wheel.mjs` 는 변이 대상이 아니었다.
- **집계(`results.jsonl` 에서 센 값)**: 변이 **176건**(R1~R31 의 31개 규칙 전부, 규칙당 1~18건), 잡힘 **171건**, 생존 **5건**. 변이 코드가 깨져서(SyntaxError·ReferenceError·모듈 로드 실패) 난 빨강은 R1a(링크 실패, 의도된 것), R30b·R30e(`document`·`window` 사용 — design 이 ReferenceError 를 신호로 정한 변이) 뿐이고, 나머지 168건은 모두 단언 실패 또는 입력 변경·유효 입력 거부에서 오는 예외(TypeError/RangeError)다.
- 실패 종류 합계(실패한 테스트 항목 기준): 단언 실패 410, TypeError 58, RangeError 43, ReferenceError 23(R30b·R30e), 링크 실패 1(R1a).
- 예외로 잡힌 변이의 의미: R13a·R13d·R13e(입력 변경 변이)는 동결된 입력에서 `TypeError` 가 나서 잡혔다 — design 이 의도한 검출 방식이다. R2b·R2c·R14c·R17b·R18d 등의 `RangeError`/`TypeError` 는 변이가 유효 입력을 거부해서 난 것이다(오류 클래스가 본질이 아니라 "유효 입력이 깨졌다"는 신호).

### 생존 변이 5건과 처리

| ID | 규칙 | 변이 | 처리 |
|---|---|---|---|
| R6 | R6 | `Math.min(n-1, …)` 가드 제거 | **동치 변이**(`u < 1` 이면 `floor(u·n) ≤ n-1`). design 이 생존을 정상으로 규정. 생존 1건으로 보고 |
| R27m | R27 | `renderWheelSvg` 가 `label` 비문자열 검사를 건너뜀 | **오류 클래스 동치**. 검사를 빼도 뒤에서 `undefined.replace` 등이 `TypeError` 를 던져 호출자가 보는 결과(`TypeError`)가 같다. 명시 검사는 메시지에 어떤 slice 의 어떤 필드인지 담기 위한 것이고, design 은 메시지를 단언하지 않는다. 테스트로 덮지 못했다 |
| R27n | R27 | 같은 이유로 `color` 비문자열 검사 생략 | 위와 같음(`escapeXml(undefined)` 가 `TypeError`) |
| R27r | R27 | slice 원소(null·문자열·숫자·배열) 객체 검사 생략 | 위와 같음(`null[key]` 는 `TypeError`, 문자열·숫자·배열은 `startAngle` 이 숫자가 아니라 `TypeError`) |
| R30a | R30 | `import fs from 'node:fs'` 추가 | design 이 "import 유무는 테스트 대상이 아님 — Verify 가 grep" 으로 정한 항목. 런타임에서 관찰 불가. 현재 `grep -nE "^import\|require\(" src/roulette-wheel.mjs` 결과는 비어 있다 |

### 1차 실행에서 생존했다가 테스트를 보강해 덮은 것

| 변이 | 문제 | 보강 |
|---|---|---|
| R15g(배열 원소를 객체로 인정) | `['A', ['B']]` 는 `name` 이 없어 어차피 TypeError 라 구분이 안 됐다 | B4 에 `name` 속성을 가진 배열 원소(`Object.assign(['x'], {name:'Z'})`) 추가 |
| R25i(LF·CR 까지 제거) | V9 가 탭만 유지 확인 | V9 에 `'a\nb\rc'` 유지 단언 추가 |
| R29b(id 에 `Date.now`) | 같은 밀리초 안의 두 호출이 우연히 같아 생존(흔들리는 결과) | V11 에서 `Math.random`·`Date.now` 를 호출마다 값이 변하게 모킹하고 두 번 렌더한 문자열이 같음을 단언 |
| R30c·R30d(로드 시 `console.log`·전역 변경) | design 은 테스트 대상이 아니라 했으나 R30 의 일부이고 구조상 관찰 가능 | E3 추가(아래) |
| R25f·R25j(`\uFFFE`/`\uFFFF` 누락) | 하니스가 "적용 실패"로 보고 — 소스·테스트 파일에 `\uFFFE`/`\uFFFF` 가 이스케이프가 아니라 **원문 문자(비문자 코드포인트)** 로 저장돼 있었다 | 두 파일의 해당 문자를 `\uFFFE`/`\uFFFF` 이스케이프 텍스트로 교체(동작 동일, 가독성·이식성 개선). 이후 두 변이 모두 V9 가 잡음 |

### 변이 표 (176건 전부)

| ID | 규칙 | 변이 | 잡은 테스트 | 실패 종류 |
|---|---|---|---|---|
| R1a | R1 | computeSpinResult 이름 변경(export 이름 불일치) | (파일 로드) | 링크 실패(SyntaxError: export 이름 없음) |
| R1b | R1 | export default 추가 | E1,E3 | 단언 실패 |
| R1c | R1 | escapeXml 을 export | E1,E3 | 단언 실패 |
| R1d | R1 | 상수 PALETTE 를 export | E1,E3 | 단언 실패 |
| R2a | R2 | 칸 순서 역순 | B1,B5,B6,C2,C4,C5,C6,C7,…(11개) | 단언 실패 |
| R2b | R2 | 시작을 3시로 옮겨 +90 | E2,B1,B5,B6,C2,C3,C4,C5,…(21개) | 예외 RangeError + 단언 실패 |
| R2c | R2 | 각도를 시계 반대로(360 - …) | E2,B1,B5,B6,C2,C3,C4,C5,…(21개) | 예외 RangeError + 단언 실패 |
| R3a | R3 | turns*360 + center (total % 360 해석) | C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R3b | R3 | turns*360 - center (반시계) | C2,C3,C4,C5,C7 | 단언 실패 |
| R3c | R3 | 360 - center 를 180 - center 로 | C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R3d | R3 | center 대신 startAngle | C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R3e | R3 | 360 - center 를 -center 로(음의 보정) | C2,C3,C4,C5,C7 | 단언 실패 |
| R4a | R4 | 정지각을 칸 시작(경계)에 | C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R4b | R4 | 칸 안 임의 지점(startAngle + frac*폭) | C7 | 단언 실패 |
| R4c | R4 | 두 번째 random() 호출 | C6,C8 | 단언 실패 |
| R4d | R4 | 정지각을 칸 끝 직전(경계 쪽)에 | C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R5a | R5 | Math.round | C2,C3,C4,C5,C7,C10,V6 | 단언 실패 |
| R5b | R5 | Math.ceil | C2,C3,C4,C5,C7,C10,V6 | 단언 실패 |
| R5c | R5 | floor(u*(n-1)) | C2,C3,C4,C5,C7,C10,V6 | 단언 실패 |
| R5d | R5 | off-by-one: (floor+1) % n | C2,C3,C4,C5,C7,C10,V6 | 단언 실패 |
| R5e | R5 | u*360 후 각도로 환산하며 칸 폭을 내림 정수화(off-by-one) | C3,C7 | 단언 실패 |
| R6 | R6 | Math.min(n-1, …) 가드 제거(동치 변이 — 생존이 정상) | - | 생존 |
| R7a | R7 | u < 1 을 u <= 1 로 | C7 | 단언 실패 |
| R7b | R7 | NaN 검사 제거((u<0\|\|u>=1) 형태) | C7 | 단언 실패 |
| R7c | R7 | typeof 검사 제거 | C7 | 단언 실패 |
| R7d | R7 | 범위 밖 값을 조용히 마지막 칸으로 클램프 | C7 | 단언 실패 |
| R7e | R7 | RangeError 를 TypeError 로 | C7 | 단언 실패 |
| R8a | R8 | 검증 전에 random 을 먼저 한 번 호출 | C6,C8 | 단언 실패 |
| R8b | R8 | random(items) 인자 전달 | C8 | 단언 실패 |
| R8c | R8 | 모듈 로드 시 Math.random 캡처 | C5 | 단언 실패 |
| R8d | R8 | 기본 random 을 고정 상수 0.5 로 | C5 | 단언 실패 |
| R8e | R8 | random 을 두 번 호출(결과는 두 번째) | C6,C8 | 단언 실패 |
| R9a | R9 | turns \|\| 5 (0 이 5 로) | C4,C5,C6 | 단언 실패 |
| R9b | R9 | 소수 turns 허용 | C6 | 단언 실패 |
| R9c | R9 | 음수 turns 허용 | C6,C9 | 단언 실패 |
| R9d | R9 | 상한 제거 | C6 | 단언 실패 |
| R9e | R9 | NaN 통과 | C6 | 단언 실패 |
| R9f | R9 | 기본값 4 | C5,C7 | 단언 실패 |
| R9g | R9 | 타입 오류를 RangeError 로 | C6,C9 | 단언 실패 |
| R9h | R9 | 값 오류를 TypeError 로 | C6,C9 | 단언 실패 |
| R9i | R9 | typeof 검사 제거(문자열 "5" 통과) | C6,C9 | 단언 실패 |
| R10a | R10 | 반환에 pointerAngle 키 추가 | C1 | 단언 실패 |
| R10b | R10 | slices 누락 | E2,C1,C2,C3,C10,C11,V6 | 예외 TypeError + 단언 실패 |
| R10c | R10 | slices 가공(색 덮어씀) | C1 | 단언 실패 |
| R10d | R10 | totalDegrees 키 이름 변경 | C1,C2,C3,C4,C5,C7,V6 | 단언 실패 |
| R11a | R11 | winner 를 얕은 복제 | C10 | 단언 실패 |
| R11b | R11 | winner 를 slice.label | C10 | 단언 실패 |
| R11c | R11 | winner 를 String(item) | C10 | 단언 실패 |
| R11d | R11 | winner 를 인덱스로 | C2,C3,C10 | 단언 실패 |
| R12a | R12 | turns 검증을 random() 호출 뒤로 이동 | C6,C9 | 단언 실패 |
| R12b | R12 | random 함수 검사를 turns 검증보다 앞으로 | C9 | 단언 실패 |
| R12c | R12 | options 형태 검사를 items 검증보다 앞으로 | C9 | 단언 실패 |
| R13a | R13 | buildWheelSlices 가 입력 배열을 변경(push) | E2,B1,B2,B4,B5,B6,B7,B8,…(28개) | 예외 TypeError + 단언 실패 |
| R13b | R13 | buildWheelSlices 결과를 모듈 상태로 캐시·공유 | B8,B9,C11,V7,V9,V10 | 단언 실패 |
| R13c | R13 | renderWheelSvg 가 입력 slices 를 변경(reverse) | V1,V2,V3,V4,V5,V6,V7,V8,…(12개) | 단언 실패 + 예외 TypeError |
| R13d | R13 | computeSpinResult 가 options 를 변경 | C11 | 예외 TypeError |
| R13e | R13 | buildWheelSlices 가 원소 객체에 label 을 기록 | B5,B8,C10,C11 | 예외 TypeError |
| R14a | R14 | Array.isArray 를 length 검사로(유사배열·문자열 허용) | B3,C9 | 단언 실패 |
| R14b | R14 | < 2 를 < 1 | B2,C9 | 단언 실패 |
| R14c | R14 | < 2 를 <= 2 | B1,B2,B4,B6,B7,B9,C3,C4,…(16개) | 예외 RangeError + 단언 실패 |
| R14d | R14 | RangeError 를 TypeError 로 | B2,C9 | 단언 실패 |
| R14e | R14 | 길이 검사를 배열 검사 앞으로 | B3 | 단언 실패 |
| R14f | R14 | 배열 아님을 RangeError 로 | B3,C9 | 단언 실패 |
| R15a | R15 | 인덱스 루프를 Object.keys 순회로(구멍 건너뜀) | B4 | 단언 실패 |
| R15b | R15 | 잘못된 원소를 String(item) 으로 변환 | B4,C9 | 단언 실패 |
| R15c | R15 | 빈·공백 라벨 허용 | B4 | 단언 실패 |
| R15d | R15 | name 대신 id 사용 | B4,B5,C10 | 단언 실패 + 예외 TypeError |
| R15e | R15 | id 를 필수로 | B5 | 예외 TypeError |
| R15f | R15 | name 비문자열을 String() 으로 변환 | B4 | 단언 실패 |
| R15g | R15 | 배열 원소를 객체로 허용 | B4 | 단언 실패 |
| R16a | R16 | label.trim() | B9 | 단언 실패 |
| R16b | R16 | build 에서 8자 절단 | B9,V10 | 단언 실패 |
| R16c | R16 | build 에서 이스케이프 | B9,V7,V10 | 단언 실패 |
| R16d | R16 | index 를 1 기반으로 | B1,B5,C2,C3,C6 | 단언 실패 |
| R17a | R17 | i * (360 / n) | B6 | 단언 실패 |
| R17b | R17 | start + 360/n 누적 | B6,V4,V6,V7,V11,V12 | 단언 실패 + 예외 RangeError |
| R17c | R17 | Math.round 로 각도 반올림 | B6,C3 | 단언 실패 |
| R17d | R17 | 마지막 칸 endAngle = 359 | B1,B5,B6,C2,C3,C4,V5,V12 | 단언 실패 |
| R17e | R17 | toFixed(2) 로 각도 반올림 | B6,C3 | 단언 실패 |
| R17f | R17 | 마지막 startAngle 을 이전 endAngle 과 어긋나게(+1e-9) | B1,B5,B6,C2,C4,C5,C7 | 단언 실패 |
| R18a | R18 | 마지막 칸 보정 제거 | B7 | 단언 실패 |
| R18b | R18 | 보정 값을 7 로 | B7 | 단언 실패 |
| R18c | R18 | 색을 Math.random 으로 | B7,B8,C1,C11 | 단언 실패 |
| R18d | R18 | 팔레트를 1색으로 | E2,B1,B7,V1,V2,V4,V5,V6,…(14개) | 예외 TypeError + 단언 실패 |
| R18e | R18 | hex 를 소문자로 | B1,B7 | 단언 실패 |
| R18f | R18 | 팔레트를 2색으로 | B7 | 단언 실패 |
| R18g | R18 | 색을 라벨 길이에 의존 | B7 | 단언 실패 |
| R19a | R19 | slice 에 키 추가 | B1,B5 | 단언 실패 |
| R19b | R19 | slice 의 index 키 누락 | B1,B5,C2,C3,C6 | 단언 실패 |
| R19c | R19 | startAngle 키 이름 변경 | E2,B1,B5,B6,C1,C2,C3,C4,…(22개) | 예외 TypeError + 단언 실패 |
| R20a | R20 | sin/cos 뒤바꿈(3시 기준) | V4,V5,V6,V12 | 단언 실패 |
| R20b | R20 | y = c + r·cos θ(상하 반전) | V4,V5,V6,V12 | 단언 실패 |
| R20c | R20 | sweep = 0 | V4,V5,V12 | 단언 실패 |
| R20d | R20 | large 반전 | V4,V5,V12 | 단언 실패 |
| R20e | R20 | rx ≠ ry | V4 | 단언 실패 |
| R20f | R20 | M 점이 중심이 아님 | V2,V4,V6,V12 | 단언 실패 |
| R20g | R20 | 라디안 변환 누락 | V4,V5,V6,V12 | 단언 실패 |
| R20h | R20 | 끝점이 중심에서 rx 와 다른 거리(반지름 0.9 배) | V4,V5 | 단언 실패 |
| R20i | R20 | x 부호 반전(좌우 반전) | V4,V6,V12 | 단언 실패 |
| R21a | R21 | large 를 >= 180 에서 1 | V5 | 단언 실패 |
| R21b | R21 | large 를 > 179 에서 1 | V5 | 단언 실패 |
| R21c | R21 | large 항상 0 | V5 | 단언 실패 |
| R22a | R22 | rotate(mid) — 90 누락 | V4,V11 | 단언 실패 |
| R22b | R22 | startAngle 기준 회전 | V4 | 단언 실패 |
| R22c | R22 | 회전 중심을 0 0 으로 | V4 | 단언 실패 |
| R22d | R22 | 라벨 앵커를 중심 왼쪽(c - 0.92R)에 | V4 | 단언 실패 |
| R22e | R22 | 라벨 앵커를 반지름 밖(1.2R)에 | V4 | 단언 실패 |
| R23a | R23 | polygon 포인터 추가 | V1 | 단언 실패 |
| R23b | R23 | <script> 삽입 | V1,V7,V8 | 단언 실패 |
| R23c | R23 | onclick 속성 | V1,V4,V5,V6,V7,V8,V9,V10,…(10개) | 단언 실패 + 예외 TypeError |
| R23d | R23 | <title> 요소 추가 | V1 | 단언 실패 |
| R23e | R23 | data-index 를 1 기반으로 | V1,V6 | 단언 실패 |
| R23f | R23 | circle 추가 | V1 | 단언 실패 |
| R24a | R24 | & 치환 누락 | V7,V8,V10 | 단언 실패 |
| R24b | R24 | ' 치환 누락 | V7 | 단언 실패 |
| R24c | R24 | " 치환 누락 | V7,V8 | 단언 실패 |
| R24d | R24 | & 를 마지막에 치환(이중 이스케이프) | V7,V8,V10 | 단언 실패 |
| R24e | R24 | &#39; 를 &apos; 로 | V7,V8 | 단언 실패 |
| R24f | R24 | color 속성 미이스케이프 | V8 | 단언 실패 |
| R24g | R24 | 라벨 텍스트 미이스케이프 | V7,V10 | 단언 실패 |
| R24h | R24 | < 치환 누락 | V7,V8,V10 | 단언 실패 |
| R24i | R24 | > 치환 누락 | V7,V8 | 단언 실패 |
| R25a | R25 | 제거 로직 삭제 | V9 | 단언 실패 |
| R25b | R25 | \u000B 누락 | V9 | 단언 실패 |
| R25c | R25 | 서로게이트 쌍까지 제거(u 플래그 없이 \ud800-\udfff) | V9,V10 | 단언 실패 |
| R25d | R25 | 탭 제거(\u0009 포함) | V9 | 단언 실패 |
| R25e | R25 | 짝 없는 서로게이트 미제거 | V9 | 단언 실패 |
| R25f | R25 | \uFFFE 누락 | V9 | 단언 실패 |
| R25g | R25 | \u001F 누락(001E 까지만) | V9 | 단언 실패 |
| R25h | R25 | \u0000 누락(0001 부터) | V9 | 단언 실패 |
| R25i | R25 | LF·CR 까지 제거(\u000A-\u000D 포함) | V9 | 단언 실패 |
| R25j | R25 | \uFFFF 누락 | V9 | 단언 실패 |
| R25k | R25 | \u000C 누락 | V9 | 단언 실패 |
| R25l | R25 | \u0008 누락(0007 까지만) | V9 | 단언 실패 |
| R26a | R26 | 이스케이프 후 절단 | V7,V10 | 단언 실패 |
| R26b | R26 | UTF-16 단위 절단(split("")) | V10 | 단언 실패 |
| R26c | R26 | >= 8 에서 절단(정확히 8자도 자름) | V7,V10 | 단언 실패 |
| R26d | R26 | 앞 8자 + … | V7,V10 | 단언 실패 |
| R26e | R26 | > 9 에서 절단 | V10 | 단언 실패 |
| R26f | R26 | 앞 6자 + … | V7,V10 | 단언 실패 |
| R26g | R26 | … 대신 ... | V7,V10 | 단언 실패 |
| R26h | R26 | 절단 시 제어문자 제거를 건너뜀(strip 이후가 아닌 원문 길이 기준) | V9 | 단언 실패 |
| R27a | R27 | slices 검증 제거 | V3 | 단언 실패 |
| R27b | R27 | 폭 360 허용 | V3 | 단언 실패 |
| R27c | R27 | size 0 허용(최소 0) | V2 | 단언 실패 |
| R27d | R27 | size null 을 기본값으로 | V2 | 단언 실패 |
| R27e | R27 | slices 길이 < 1 로 완화 | V3 | 단언 실패 |
| R27f | R27 | slices 배열 아님을 RangeError 로 | V3 | 단언 실패 |
| R27g | R27 | size 타입 오류를 RangeError 로 | V2 | 단언 실패 |
| R27h | R27 | size 상한 제거 | V2 | 단언 실패 |
| R27i | R27 | size 하한 9 로 완화 | V2 | 단언 실패 |
| R27j | R27 | startAngle < 0 허용 | V3 | 단언 실패 |
| R27k | R27 | endAngle > 360 허용 | V3 | 단언 실패 |
| R27l | R27 | endAngle <= startAngle 허용(< 로 완화) | V3 | 단언 실패 |
| R27m | R27 | label 비문자열 허용 | - | 생존 |
| R27n | R27 | color 비문자열 허용 | - | 생존 |
| R27o | R27 | 각도 NaN 허용(유한성 검사 제거) | V3 | 단언 실패 |
| R27p | R27 | 각도 범위 오류를 TypeError 로 | V3 | 단언 실패 |
| R27q | R27 | size NaN 허용(유한성 검사 제거) | V2 | 단언 실패 |
| R27r | R27 | 원소 객체 검사 제거(null 허용) | - | 생존 |
| R28a | R28 | fmt 를 String(value) 로(반올림 제거) | V11 | 단언 실패 |
| R28b | R28 | -0 보정 제거 | V11 | 단언 실패 |
| R28c | R28 | toFixed(0) | V1,V2,V4,V5,V6,V7,V9,V10,…(10개) | 단언 실패 |
| R28d | R28 | toFixed(4) (소수 4자리) | V11 | 단언 실패 |
| R28e | R28 | 후행 0 미제거(고정 3자리) | V1,V2,V11 | 단언 실패 |
| R29a | R29 | svg id 에 Math.random 사용 | V2,V11 | 단언 실패 |
| R29b | R29 | svg id 에 Date.now 사용 | V11 | 단언 실패 |
| R30a | R30 | import fs from 'node:fs' 추가(테스트 대상 아님 — grep 으로 확인) | - | 생존 |
| R30b | R30 | renderWheelSvg 에서 document.createElementNS 사용 | E2,V1,V2,V3,V4,V5,V6,V7,…(13개) | 예외 ReferenceError + 단언 실패 |
| R30c | R30 | 로드 시 console.log(테스트 대상 아님) | E3 | 단언 실패 |
| R30d | R30 | 로드 시 전역 변경(globalThis.__wheel) | E3 | 단언 실패 |
| R30e | R30 | computeSpinResult 에서 window 접근 | E2,C1,C2,C3,C4,C5,C6,C7,…(12개) | 예외 ReferenceError + 단언 실패 |
| R31a | R31 | totalDegrees 를 Math.round | C3,V6 | 단언 실패 |
| R31b | R31 | totalDegrees 를 toFixed(0) | C3,V6 | 단언 실패 |
| R31c | R31 | totalDegrees 를 toFixed(2) | C3 | 단언 실패 |
| R31d | R31 | 정지각을 칸 폭의 1/4 지점에 | C2,C3,C4,C5,C7,V6 | 단언 실패 |

## 4. 규칙 R1~R31 ↔ 잡은 테스트 요약

R1: E1(R1b·c·d; R1a 는 링크 실패라 E1 증거 아님) · R2: B1·B5·B6·C2~C7·V4·V6 · R3: C2·C3·C4·C5·C7·V6 · R4: C2·C3·C7·C8 · R5: C2·C3·C7·C10·V6 · R6: 생존(동치) · R7: C7 · R8: C5·C6·C8 · R9: C4~C7·C9 · R10: C1~C3·C10·C11 · R11: C2·C3·C10 · R12: C6·C9 · R13: B8·C11·V1~V12 · R14: B2·B3·C9 · R15: B4·B5·C9·C10 · R16: B1·B5·B9·V7·V10 · R17: B6(·B1·C3) · R18: B7(·B1) · R19: B1·B5 · R20: V4·V5·V6·V12 · R21: V5 · R22: V4·V11 · R23: V1(·V6·V7·V8) · R24: V7·V8·V10 · R25: V9(·V10) · R26: V7·V10 · R27: V2·V3 · R28: V11(·V1~V10) · R29: V2·V11 · R30: E2·E3(+ import 는 grep) · R31: C3·V6.

## 5. design 에서 이탈한 점

**계약·계산식·검증 순서·불변 규칙에 이탈 없음** → `design.md` 는 수정하지 않았다. design 이 정하지 않은 구현 세부(스펙 밖 결정이 아니라 형태 선택)는 다음과 같다.

- 라벨 `<text>` 속성: `x = c + 0.92R`, `y = c`, `text-anchor="end"`, `dominant-baseline="central"`, `font-size = 0.045·size`(320 에서 14.4), `fill="#333333"`. 칸 `<path>`: `stroke="#ffffff"`, `stroke-width = size/160`(320 에서 2).
- 루트 `<svg>` 속성은 `xmlns`·`viewBox`·`width`·`height` 넷. 요소 사이에 공백·개행을 넣지 않는다.
- `renderWheelSvg` 검증 순서는 slices(배열 → 길이 → 각 원소) → size. design 이 순서를 정하지 않았다.
- `escapeXml` 이 XML 비허용 문자 제거까지 맡는다(design 「XML 이스케이프」 절의 서술 그대로). 라벨은 제거 → 절단 → 이스케이프, `color` 는 제거 → 이스케이프.
- 수치 포맷 `fmt` 는 `toFixed(3)` 후 후행 0 제거, `"-0"` 은 `"0"`.

### 추가한 것 (design 테스트 목록 34개 외)

- **E3**: 깨끗한 자식 프로세스에서 모듈을 처음 로드해 전역 프로퍼티 추가·`console` 호출이 없고 export 가 셋뿐임을 확인(R30 의 로드 부작용). 총 35개.
- B4 에 배열 원소 사례, V9 에 LF·CR 유지, V11 에 시각·난수 모킹 단언 — 위 보강 표 참고. 기존 단언은 하나도 완화·삭제하지 않았다.

## 6. 확인하지 못한 것·알아 둘 것

- 브라우저 실렌더는 이 Phase 에서 하지 않았다(Design 이 오케스트레이터 몫으로 정함). 테스트는 SVG 문자열을 정규식으로 파싱해 기하(시작·끝 각도, 호 플래그, 중심, 라벨 회전)만 확인한다.
- 방사형 라벨은 `text-anchor="end"` 로 림 쪽에서 중심 방향이 아니라 **중심에서 림 방향으로 읽히게** 놓인다(회전 후 화면 왼쪽 반원의 글자는 뒤집혀 보인다). design 이 정한 모양이며 시각 문제라 게이트가 아니다. 브라우저 스크린샷에서 모양을 확인할 때 참고.
- R8c(모듈 로드 시 `Math.random` 캡처)는 모킹이 무시돼 실제 난수가 쓰이므로 C5 의 여러 단언(0.375 → 칸 1, 0.999999 → 칸 3 등)이 우연히 모두 맞을 확률이 사실상 0이다. 3회 반복 실행에서 모두 잡혔다.
- 이 PC 의 Node 는 v24.19.0 한 종류만 확인했다(`engines.node >= 22`; Node 22 는 확인하지 않음).
