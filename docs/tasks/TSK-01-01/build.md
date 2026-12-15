# TSK-01-01 Build 기록

산출물: `src/menu-engine.mjs`, `tests/menu-engine.test.mjs`. design.md 이탈 없음(`## 이탈 기록` 추기 없음).
모든 수치는 실제로 실행해서 확인한 값이다.

## (a) 빨강 확인

| 단계 | 상태 | 결과 |
|---|---|---|
| 1. 모듈 없음 | `src/menu-engine.mjs` 없음 | `ERR_MODULE_NOT_FOUND` — 테스트 파일 로드 실패(tests 1 / fail 1) |
| 2. 스텁 | 세 export 가 `throw new Error('not implemented')`(`DEFAULT_MENUS` 는 빈 동결 배열) | tests 78 / pass 3 / fail 75 |
| 2'. 스텁 보강 후 | D2·D5 에 `DEFAULT_MENUS.length > 0` 가드 추가 | tests 78 / pass 1 / fail 77 — 통과는 E1(export 표면 검증이라 스텁에서도 참인 것이 정당)뿐 |

스텁에서 초록이던 D2·D5 는 빈 배열 순회가 공허하게 통과한 것이었다(D5 는 `DEFAULT_MENUS[0].price = 1` 이 `undefined` 에 대한 TypeError 로 우연히 통과). 길이 가드를 넣어 고쳤다.

## (b) 변이 검증 표

방법: 완성된 구현을 저장소 밖 scratchpad 에 백업 → 변이를 한 번에 하나씩 `src/menu-engine.mjs` 에 적용 → `node --test tests/menu-engine.test.mjs` → 백업으로 복원(스크립트 `mutate.mjs` 가 자동 수행). 총 **102개** 변이를 돌렸고 102개 모두 빨강(최종 테스트 80개 기준으로 전체 재실행한 결과).

| 규칙 | 넣은 변이 | 빨강 | 잡은 테스트 |
|---|---|---|---|
| R1 | `filterMenus` → `filterMenu` 이름 변경 | O | 파일 로드 실패(named import 링크 오류, E1 이전 단계) |
| R1 | `export default {}` 추가 | O | E1 |
| R1 | `RECENT_WEIGHT` export 추가 | O | E1 |
| R2 | 메뉴 1건 삭제(15건) | O | D1, D4 |
| R3 | id 중복 / id 빈 문자열 | O / O | D2, D4 |
| R3 | name 빈 문자열 | O | D2 |
| R3 | price 0 / -1 / `'9000'` / 9000.5 | O ×4 | D2 (+P16 또는 F11 가 일부 동반) |
| R3 | tags 키 삭제 / tags 빈 배열 / tags 에 빈 문자열 / 불필요 키 `rating` | O ×4 | D2 |
| R4 | 분류 `'퓨전'` / 분식 2건을 한식으로 | O / O | D3, D4 (+P16) |
| R5 | id `udon`→`u-don` / 두 메뉴 순서 교환 / 우동 분류 교체 | O ×3 | D4 |
| R6 | freeze 제거 / 바깥 배열만 freeze / tags 만 미동결 | O ×3 | D5 |
| R7 | 옵션 없을 때 `return menus` | O | F1, F11 |
| R7 | 입력 제자리 `sort` / 입력에 `push` | O / O | F1~F11, F16, P16 등 다수(동결 입력이 throw) |
| R8 | 원소 복제 | O | F2, F11, P16 |
| R8 | 가격순 정렬 / id순 정렬 / reverse | O ×3 | F2 (+F1, P16 등) |
| R9 | `===` 뒤집기 | O | F2, F3, F4, F10, F11, P16 |
| R9 | `includes` / `startsWith` 부분 일치 / `trim` / `toLowerCase` 정규화 / `''` 를 전체로 / 알 수 없는 분류 throw | O ×6 | F4 |
| R9 | `category: null` 을 필터값으로 취급 | O | F1 |
| R10 | `<` / `>=` / `price - 1 <=` | O ×3 | F5, F10 (`>=` 는 다수) |
| R11 | truthy 검사(0 무시) | O | F6, F14, F15, P16 |
| R11 | `maxPrice: null` 을 TypeError 로 | O | F1, F7 |
| R12 | 포함 의미 반전 | O | F1~F12, F16, P16 |
| R12 | `String()` 변환 / 소문자화(set 측) / 소문자화(menu 측) | O ×3 | F9 |
| R12 | 첫 id 만 제외 | O | F8, P16 |
| R13 | OR 결합 / category 무시 / maxPrice 무시 / excludeIds 무시 / category 있으면 나머지 건너뜀 | O ×5 | F10, F11, P16 (+각 단독 조건 테스트) |
| R14 | `typeof price === 'number'` 제거 | O | F12 |
| R15 | `Array.isArray` → `typeof menus.filter` 덕 타이핑 | O | F13 |
| R15 | menus 검증 제거 / `RangeError` / `Error` | O ×3 | F13 |
| R16 | `< 0` → `<= 0` | O | F6, P16 |
| R16 | 음수 검사 제거 / `isNaN` 만 / `Number()` 변환 / `RangeError` | O ×4 | F14 (+F15) |
| R16 | menus 가 비면 검증 생략 / category 가 알 수 없는 값이면 검증 생략 | O / O | F15 / F5·F6·F10~F12·F14·F15·P16 |
| R17 | 비객체 options 무시 / 배열 options 허용 / options null 을 TypeError | O ×3 | F16, P14, P15 / F16, P14 / F1 |
| R17 | id 목록 비배열 허용 / id 목록 null 을 TypeError | O / O | F16, P14, P15 / F1, F16, P8 |
| R18 | 빈 배열에 `undefined` / throw / 빈 배열에서 random 호출 | O ×3 | P1 (+P16) |
| R19 | RECENT_WEIGHT 0.5 / 0.1 / 0 | O ×3 | P4, P5, P6, P12 (0 은 P7 도) |
| R19 | 감점 없음 / 가중치 뒤바꿈 | O / O | P4, P5, P6, P12 (+P8) |
| R20 | `<` → `<=` | O | P3, P4, P5 |
| R20 | 균등(`floor`) / 총가중치에서 감점 누락 / 역순 누적 / 누적에 이전 가중치 누락 | O ×4 | P3~P8, P10~P12 등 |
| R21 | random 두 번 호출 / random 에 인자 전달 / 주입 random 무시 | O ×3 | P9, P10 / P9 / P3~P9, P11, P12 |
| R22 | 기본값을 고정 함수 / 로드 시 `Math.random` 캡처 | O / O | P10 |
| R23 | 꼬리 폴백 `undefined` / `null` / throw | O ×3 | P11 |
| R24 | 복제 반환 / id 반환 / 인덱스 반환 | O ×3 | P2~P8, P10~P12, P16 |
| R24 | 입력 `menus.sort` / `recentIds.push` | O / O | P4, P5, P7~P12 / P12 |
| R25 | recent 메뉴를 후보에서 제거 | O | P2, P4~P7, P11, P12 |
| R26 | pick 의 menus 비배열에 `null` / menus 검증 제거 / `RangeError` | O ×3 | P13 |
| R26 | random 비함수 무시 / 빈 배열 early-return 을 검증 앞에 | O / O | P14, P15 / P15 |
| R27 | (변이 대상 아님) `grep -nE "^\s*import \|require\(" src/menu-engine.mjs` | — | 출력 없음(rc=1) — import·require 없음 확인 |

## (c) 살아남은 변이와 처리

첫 전체 변이 실행(테스트 78개 기준)에서 **생존 변이는 1건**(R26)이었고 테스트를 보강한 뒤 전체를 다시 돌려 0건이 됐다. 아래 R9·R12 두 줄은 변이를 돌리기 전에 변이 목록을 검토하다 "한글·소문자 id 픽스처로는 관찰 불가한 동치 변이가 된다"고 판단해 **선제 보강**한 것이다(보강 후 첫 실행부터 빨강).

| 대상 | 문제 | 처리 |
|---|---|---|
| R26 `pickWeightedMenu` 의 menus 검증 제거 | **생존.** 비배열 입력이 전부 네이티브 `.map`/`.length` 오류(우연히 TypeError)로 던져져 구별 불가 | P13 케이스에 `''` 와 `{ length: 0 }` 추가(검증이 없으면 `length === 0` 으로 `null` 이 새어 나옴). 재실행 시 P13 이 잡음 |
| R9 `toLowerCase` 정규화 | 한글에는 대소문자가 없어 변이가 관찰 불가(동치 변이가 될 뻔함) | F4 에 라틴 분류(`Lunch` vs `lunch`/`LUNCH`) 케이스 추가 |
| R12 `String()` 변환·소문자화 | FIX 의 id 가 전부 소문자 문자열이라 관찰 불가 | F9 에 숫자 id `1` 과 문자열 id `'1'` 혼합 케이스 추가(`['1']` 은 문자열 쪽만, `[1]` 은 숫자 쪽만 제외) |
| D2·D5(스텁 단계) | 빈 `DEFAULT_MENUS` 에서 순회가 공허하게 통과 | 길이 > 0 가드 추가 |

최종 재실행 기준 **미해결 생존 변이는 없다.** 한 가지 한계: R1 의 "함수 이름 변경" 변이는 E1 이 아니라 ES module 링크 오류(파일 전체 로드 실패)로 빨강이 된다. 의도한 보호(이름 있는 export 고정)는 되지만 E1 이 개별로 잡은 것은 아니다.

## (d) 최종 `npm test`

```
ℹ tests 81
ℹ pass 81
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

기준선(tests 1 / fail 0) 대비 신규 실패 0, 총수 1 → 81(+80, menu-engine 테스트 80개). 변이 후 원복 확인: `src/menu-engine.mjs` 가 scratchpad 백업과 sha256·`cmp` 모두 동일(`51db4855…26e4`).
