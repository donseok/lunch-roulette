# TSK-02-01 Refactor 기록

Phase 05. 동작 변경 없이 중복만 줄였다. 변경은 `src/app.mjs`, `src/server.mjs` 두 파일뿐이고 `index.html` 은 바꾸지 않았다. 시험·스모크·WP-01 모듈·`package.json`·`.claude/` 도 건드리지 않았다.

## (a) 바꾼 것과 이유

`src/app.mjs` (841 → 846줄)
- `systemRandom`·`systemNow`·`systemTimers` 를 모듈 맨 위에 두었다. `createBrowserDeps` 와 `initApp` 의 기본값이 똑같은 람다 세 개를 각각 적고 있었다. 전역을 호출 시점에 조회하는 방식 그대로다.
- `makeHistoryItem(title, meta)` 추출. `renderHistory` 안의 `li` + 두 `span` 만들기 코드가 최근 기록과 TOP 3 에서 글자만 달리 되풀이되었다.
- `clearOutcome()` 추출. `resetWheel` 과 `onSpin` 이 같은 네 줄(`lastResult`·`recorded` 초기화, `dataset.menuId` 삭제, 기록 상태 문구 비움)을 따로 적고 있었다. `resetWheel` 에서는 `result.textContent = ''` 를 `clearOutcome()` 앞에 두어 DOM 조작 순서가 원본과 같게 했다.
- `makeParticipant(name)` 추출. 기본 4명을 만드는 곳과 `addParticipant` 가 id 발급을 각각 하고 있었다.
- 줄 수는 줄지 않고 5줄 늘었다(함수 머리글 비용). 목표가 줄 수가 아니라 되풀이 제거라 그대로 두었다.

`src/server.mjs` (237 → 235줄)
- `parsePort`: 형식 검사와 65535 초과 검사가 같은 문구의 `RangeError` 를 두 곳에서 만들던 것을 한 곳으로 합쳤다. 두 번째 문구는 `slice(0, 20)` 이 없었으나 그 경로의 값은 정규식으로 5자리 이하가 보장돼 출력이 같다(시험 값 `65536`·`99999`·`100000` 에서 확인).
- `replyServerError(res)` 추출. 스트림 오류 핸들러와 최종 `catch` 가 「헤더 전이면 500, 후면 `res.destroy()`」를 똑같이 적고 있었다.

## (b) 검토했지만 바꾸지 않은 것

- `initApp`(약 520줄) 분할: 상태·DOM 참조·함수 20여 개가 한 클로저를 공유한다. 나누려면 상태 객체와 의존을 명시적으로 넘기는 구조 변경이 되어 동작 동치를 눈으로 보장하기 어렵고, 시험이 `initApp` 단일 진입점을 기준으로 짜여 있다. 얻는 것에 비해 위험이 커서 두었다.
- `isAllowedFile` 과 `parseRequestPath` 의 점 조각 검사, `isPathInside` 두 번 호출 + 실경로 `isAllowedFile` 재검사: 방어 목적으로 겹쳐 둔 층이므로 중복으로 보지 않았다.
- `onRecord`·`syncControls` 의 회전 중 가드, `planSpin` 의 `내부 불일치` 점검, 타이머 안전장치, `overflow: hidden` + `clip`: 지시대로 유지.
- `autoFillTotal` 의 `invalidateBill()`, 긴 이름 줄바꿈 CSS: 게이트에서 고친 결함이라 유지.
- `createRow` 의 이름·가중치 입력 생성 코드: 비슷하지만 속성이 서로 달라(`maxlength`·`inputmode`) 헬퍼로 묶으면 인자만 늘어 더 읽기 어렵다.
- `index.html` CSS: 선택자 하나하나를 HTML 과 `app.mjs` 가 쓰는 클래스·id 와 대조했으나 쓰이지 않는 규칙이 없었다(`.sr-only`·`.sub-title`·`.btn-block`·`.gain`/`.loss` 도 모두 사용 중). 바꾸지 않았다.
- 주석: 낡거나 코드를 되풀이하는 것을 찾지 못했다. 대부분 「왜」를 적고 있다.

## (c) 확인 명령과 실제 수치

- 시작 전 `npm test`: tests 289 / pass 289 / fail 0.
- 변경 단위마다 `npm test`: 289 / 289 / 0.
- 끝난 뒤 `npm test` 3회: 매번 tests 289 / pass 289 / fail 0.
- `node docs/tasks/TSK-02-01/browser-smoke.mjs`: PASS 24 / FAIL 0 / 전체 24(27.9초). 스모크가 다시 쓴 PNG 6장 중 4장은 HEAD 와 바이트 단위로 같았다. `desktop-3-settled.png`·`mobile-2-settled.png` 는 바이트가 달랐고, 두 그림을 HEAD 의 것과 나란히 열어 보니 최근 기록 줄의 시각(`12:12` → `12:47`, 실행한 때의 시계)만 달랐다. 그 뒤 `git checkout -- docs/tasks/TSK-02-01/screens` 로 되돌렸다.
- 동치 확인(스크래치 `tsk-02-01-refactor/`, 리포 밖):
  - `diff-app.mjs`: `git show HEAD:src/app.mjs` 와 새 `app.mjs` 에 같은 시나리오를 시드 8개(1~8)로 돌려 모든 가짜 요소의 속성 쓰기·메서드 호출·타이머 호출·난수 호출·`getState()` 스냅샷 로그를 비교. 시나리오는 스핀(이벤트·타이머·모션 줄이기 종료), 기록·재기록·저장 실패 후 재시도, 총액 자동 채움·추천 금액 적용, 참가자 추가(20명까지)·삭제·결제자 변경, 정산·입력 오류, 필터 변경(분류·예산·0개·1개·오류), 회전 중 입력 잠금, `createBrowserDeps` 두 경로. 시드당 로그 1,813~1,828줄, **8/8 시드에서 불일치 0**. 처음에 `resetWheel` 의 쓰기 순서가 바뀌어 28건 불일치가 나왔고(원본과 같은 순서로 고친 뒤 0), 이로써 하네스가 차이를 실제로 잡는다는 것도 확인했다.
  - `diff-server.mjs`: 같은 픽스처(점 파일·`.git`·`.claude`·루트 밖 junction 2개·형제 폴더 포함)에 원본·새 핸들러로 같은 요청 113건(경로 목록 × GET/HEAD, 메서드 7종)을 보내 상태·헤더(Date 제외)·본문을 비교, 스트림 즉시 오류·응답 도중 오류·`createReadStream` 동기 예외 주입, `parsePort` 24개 입력(오류 종류·문구 포함), `isAllowedFile` 11건, `parseRequestPath` 요청 목록 + 비문자열, `createStaticHandler` TypeError 3건 비교. 8개 묶음 **불일치 0**. 하네스 검증용으로 스크래치에서 새 파일에 일부러 변이(500 → 404, `> 65535` → `> 65536`)를 넣어 각각 불일치로 잡힘을 확인했다.
  - 두 모듈의 export 이름 목록·`ELEMENT_IDS` 가 원본과 같음.
- 변경 후 줄 수: `src/app.mjs` 846, `src/server.mjs` 235, `index.html` 310.

## (d) 확인하지 못한 것

- 동치 확인은 위 시나리오와 요청 목록의 범위에서만 한 것이다. 가짜 요소(Proxy)는 레이아웃을 갖지 않아 리플로·실제 CSS 는 스모크 24건과 그림 비교로만 확인했다.
- 이번 변경이 시험 변이 검출력(Verify 의 141건)에 영향을 주는지는 변이를 다시 돌리지 않아 확인하지 않았다. 변경 부위(`clearOutcome` 등)는 기존 시험이 모두 통과하지만 변이 검출까지 같다고는 말할 수 없다.
- Edge 외 브라우저·실기기는 보지 않았다(이전 Phase 와 같은 한계).

## 게이트 확인(오케스트레이터)

- `npm test` 3회 289/289, 스모크 24/24, 독립 브라우저 검사 전부 통과(내부 경로 30개 차단, 포인터 칸 = 당첨 60/60, 새로고침 유지, 20명 정산).
- (d) 에서 남긴 「변경 부위의 변이 검출력」: 합쳐진 코드에 변이 20건을 넣었다. 처음에는 16건 검출·4건 생존이었고, 넷 다 리팩터 이전부터 있던 시험 약점이었다. 시험만 보강했다(별도 커밋, 리팩터 전 소스에서도 70/70 통과).
  - 실제 난수·시각·타이머가 상수로 굳어도 통과하던 것 → U14b 추가.
  - 응답 도중 오류에서 연결을 끊지 않아도 시험의 5초 상한에 걸려 「거부됨」 으로 통과하던 것 → S10 이 시간 초과를 통과로 보지 않게 했다. 이 구멍은 Verify 게이트에서 상한을 넣으며 생긴 것이다.
- 보강 뒤 20/20 검출. 최종 `npm test` 290 통과 · 실패 0(기준선 220 + 70).
