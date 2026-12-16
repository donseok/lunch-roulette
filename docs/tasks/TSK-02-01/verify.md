# TSK-02-01 Verify 기록

Phase 04(Verify). 대상: 커밋 `54ba69d` (브랜치 `agent/c5494877-app-assembly`). 기준: `spec.md` 수용 기준 5개, `design.md` 「불변 규칙」 I1~I37, `build.md` 기록. 소스·시험·다른 문서·state.json 은 고치지 않았다.

## (a) 실행 환경과 시험 수치

- Node v24.19.0, Windows 11, Git Bash. 브라우저: `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` (CDP 스모크).
- `npm test` 3회(같은 명령, 작업 트리 그대로):

| 회차 | tests | pass | fail | cancelled | skipped | todo |
|---|---|---|---|---|---|---|
| 1 | 289 | 289 | 0 | 0 | 0 | 0 |
| 2 | 289 | 289 | 0 | 0 | 0 | 0 |
| 3 | 289 | 289 | 0 | 0 | 0 | 0 |

- `tests/*.test.mjs` 에 `skip`·`todo`·`only` 문자열 없음(grep 결과 빈 출력).
- `tests/app.test.mjs` 단독: `tests 69 / pass 69 / fail 0`.

## (b) 기준선 차분

- 착수 기준선 220 통과 · 실패 0 → 현재 289 통과 · 실패 0. 총수 감소 0, 신규 실패 0. 증가 69건(`tests/app.test.mjs` 69건 전부 신규). Build 기록(286 + 게이트 보강 3)과 일치.
- 게이트 조건(신규 실패 0 + 총수 미감소) 충족.

## (c) 수용 기준 판정 (직접 실행)

| # | 수용 기준 | 실행 명령 | 실제 출력(발췌) | 판정 |
|---|---|---|---|---|
| 1 | 4개 모듈 연동 통합 테스트 통과 | `node --test --test-reporter=spec tests/app.test.mjs` | `✔ F1 필터 → 추첨 → 기록 → 정산 → 송금`, `✔ F2 기록이 다음 추첨을 바꾼다`, `✔ F3 새로고침 유지와 저장 실패`, `ℹ tests 69 / pass 69 / fail 0` | 통과 |
| 2 | `node src/server.mjs` 기동 후 index.html·src/*.mjs 서빙 | `PORT=0 node src/server.mjs` 기동 후 raw 요청 | 기동 출력 `점심 룰렛 서버: http://127.0.0.1:59284/`. `/` → 200, 11483B, `text/html; charset=utf-8`. `/src/app.mjs` → 200, `text/javascript; charset=utf-8`. `/src/server.mjs`, `/src/menu-engine.mjs`, `/src/roulette-wheel.mjs`, `/src/split-bill.mjs`, `/src/history-store.mjs`, `/tests/app.test.mjs` 모두 200. 종료 후 `server stopped`, stderr 빈 출력 | 통과 |
| 3 | 경로 이탈(../) 403·404 차단 | `node raw-get.mjs <port> <rawPath>` (node:http 로 경로 원문 전송), 목록 `paths-traversal.txt` 53건 | `/../package.json` → 403, `/../lunch-roulette/package.json` → 403, `/..%2fpackage.json` → 403, `/%2e%2e/package.json` → 403, `/src/../../package.json` → 403, `/..\package.json` → 403, `/%252e%252e/package.json` → 404, `/../../../etc/passwd` → 403, `/%zz` → 400, `/%00` → 400, `/index.html%00.css` → 400, `/C:/Windows/win.ini` → 403, `/src/app.mjs::$DATA` → 403, `/.env` → 403(본문 미출력), `/.git/config` → 403, `/.claude/settings.json` → 403, `/package.json` → 404, `/CLAUDE.md` → 404, `/src/a.mjs%20` → 404, `/nul.mjs` → 404 | 통과 |
| 4 | 브라우저에서 룰렛·정산·이력 전체 동작 | `node docs/tasks/TSK-02-01/browser-smoke.mjs` | 요약 `PASS 24 / FAIL 0 / 전체 24`, 종료 코드 0 (전문은 (d)) | 통과 |
| 5 | `npm test` 전체 통과 | `npm test` 3회 | 289 / 289 / 0 실패 (표 (a)) | 통과 |

수용 기준 **5/5 통과**.

보충 확인
- 비GET: `POST /` → 405 `allow: GET, HEAD`, `PUT /` → 405, `HEAD /` → 200 본문 0바이트.
- `/?a=1`, `/index.html#x` → 200(쿼리·해시 제거 확인).
- 이탈 요청 후 `GET /` → 200(서버 생존).
- `.env` 는 상태 코드·길이만 확인했고 내용은 읽거나 출력하지 않았다(raw-get 도구가 `.env` 본문을 출력하지 않게 되어 있음).
- `docs/tasks/TSK-02-01/screens/*.png` 는 스모크 실행 뒤 `git checkout -- docs/tasks/TSK-02-01/screens` 로 원복했다.

## (d) 스모크 전체 출력

`node docs/tasks/TSK-02-01/browser-smoke.mjs`(작업 트리, 종료 코드 0). 출력 원문:

```
브라우저: C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
서버: http://127.0.0.1:55850
PASS B0 오류 수집기가 console.error 와 404 리소스를 잡는다
PASS B1 / 가 열리고 앱이 부팅한다(제목·h1·세 패널·후보 16개·lang=ko)
PASS B1b 포인터는 회전 요소의 형제이고 끝이 원의 12시 지점(±4px)에 가운데 정렬로 닿는다
PASS B2 분류 목록·휠 16칸이 데이터로 채워지고 새 프로필은 빈 기록 문구가 보인다
PASS B3 룰렛 한 번: 회전 중 잠금·누적 각도≥1800·4초 전이·완료 후 재활성·포인터 칸 = 결과 = 문구의 메뉴
PASS B3b 회전한 뒤에도 돌리기 버튼이 회전 요소에 가려지지 않는다(버튼 안 5개 지점에서 클릭 대상 확인)
PASS B4 기록: 버튼 비활성·기록 완료, 최근 기록·TOP 1건, 강제로 다시 눌러도 저장은 1건
PASS B6 두 번째 스핀: 각도가 시계방향으로 ≥1800 더 누적되고 포인터 칸 = 결과, 기록 버튼 재활성
PASS B5 새로고침 후 기록 2건이 최근 기록·TOP 에 그대로 남고 후보 16개로 다시 부팅한다
PASS B7-a 당첨 직후 총액 칸이 가격 × 4 로 자동 채워진다
PASS B7-b 이름 입력 중 행이 다시 그려지지 않는다(같은 요소·포커스·expando 유지)
PASS B7-c 정산: 4행 표, 부담액 합 = 총액, 송금 항목마다 → 와 원, 송금 합 = 결제자가 받을 돈
PASS B7b 참가자 추가(5행·새 이름칸 포커스)·삭제(4행)·결제자 행 삭제 후 라디오 정확히 1개
PASS B8 정산 입력 오류: 이름 비움·중복·가중치 0·총액 비움을 각각 안내하고 aria-invalid, 룰렛은 계속 활성
PASS B9 필터: 예산 1000 → 빈 상태 안내·칸 0·버튼 비활성, abc → 예산 오류, 비우면 16칸 복구와 각도 0
PASS B10 후보 1개: 휠 없이 안내, 스핀하면 0.5초 안에 떡볶이 세트가 정해지고 기록 가능
PASS B11-a 390px: 가로 스크롤 없음·1단 쌓임·주요 버튼 높이 ≥ 40, 정산 결과도 넘치지 않는다
PASS B11-c 390px: 띄어쓰기 없는 20자 이름도 정산 결과·오류 문구가 화면을 넘치지 않는다
PASS B11-b 1280px 로 돌아오면 2단(더치페이가 오른쪽)
PASS B12 모션 줄이기: 1초 안에 완료되고 포인터 칸 = 결과
PASS B13 키보드: Tab 순서 분류 → 예산 → 돌리기, 포커스 링 ≥ 2px, Enter 로 스핀
PASS B14 컨텍스트 A 전체에서 콘솔 오류·경고·예외 0건
SIZE desktop-2-spun.png 117038B · desktop-3-settled.png 141172B · desktop-4-empty.png 52146B · mobile-1-initial.png 58269B · mobile-2-settled.png 128094B
PASS B-저장실패 저장 실패: 화면에 안내하고 기록 버튼은 활성 유지, 최근 기록은 비어 있으며 콘솔 오류 0
PASS B-폴백 저장소 접근 예외: 안내가 보이고 메모리로 기록 1건, 새로고침하면 비며 콘솔 오류 0
소요 26.6초
요약: PASS 24 / FAIL 0 / 전체 24
```

## (e) 변이 검증

### 방법
- 작업본: `scratchpad\tsk-02-01-verify\work\` 에 `index.html`·`package.json`·`src`·`tests`·`docs/tasks/TSK-02-01` 만 복사. `.env`·`.git`·`.claude` 는 복사하지 않았다. 원본 리포는 건드리지 않았다.
- 하네스 `run-mutants.mjs`: 변이 적용(치환 문자열 출현이 정확히 1회인지 확인) → `.mjs` 는 `node --check` → `node --test --test-reporter=tap tests/*.test.mjs`(npm test 와 같은 글롭, 리포터만 TAP) → 생존한 변이만 `browser-smoke.mjs` 실행 → 원복 후 원본과 바이트 비교. 원복 실패 0건.
- 기록: `scratchpad\tsk-02-01-verify\results.jsonl` (변이당 한 줄 `{rule,id,desc,applied,killed,failedTests}`, 스모크 실패는 `failedTests` 에 `smoke:` 접두).
- 변이 총 141건, 설계 표의 예시 전부 포함(I1~I36 각 규칙), 규칙마다 Verify 가 새로 만든 변이 1개 이상 포함. 적용 실패(앵커 0회·2회 이상, 구문 오류) 0건.

### 규칙별 집계 (results.jsonl 에서 집계)

| 규칙 | 변이 | 적용 | 검출 | 생존 |
|---|---|---|---|---|
| I1 | 3 | 3 | 3 | - |
| I2 | 3 | 3 | 3 | - |
| I3 | 5 | 5 | 5 | - |
| I4 | 2 | 2 | 2 | - |
| I5 | 3 | 3 | 3 | - |
| I6 | 4 | 4 | 4 | - |
| I7 | 3 | 3 | 3 | - |
| I8 | 3 | 3 | 3 | - |
| I9 | 6 | 6 | 6 | - |
| I10 | 2 | 2 | 2 | - |
| I11 | 4 | 4 | 3 | I11-b |
| I12 | 2 | 2 | 2 | - |
| I13 | 4 | 4 | 3 | I13-c |
| I14 | 6 | 6 | 6 | - |
| I15 | 2 | 2 | 2 | - |
| I16 | 4 | 4 | 4 | - |
| I17 | 3 | 3 | 3 | - |
| I18 | 3 | 3 | 2 | I18-c |
| I19 | 4 | 4 | 4 | - |
| I20 | 4 | 4 | 4 | - |
| I21 | 8 | 8 | 8 | - |
| I22 | 3 | 3 | 3 | - |
| I23 | 5 | 5 | 5 | - |
| I24 | 5 | 5 | 5 | - |
| I25 | 4 | 4 | 4 | - |
| I26 | 3 | 3 | 3 | - |
| I27 | 4 | 4 | 4 | - |
| I28 | 4 | 4 | 4 | - |
| I29 | 3 | 3 | 3 | - |
| I30 | 2 | 2 | 2 | - |
| I31 | 4 | 4 | 4 | - |
| I32 | 4 | 4 | 4 | - |
| I33 | 5 | 5 | 5 | - |
| I34 | 4 | 4 | 4 | - |
| I35 | 5 | 5 | 5 | - |
| I36 | 8 | 8 | 7 | I36-d |
| 합계 | 141 | 141 | 137 | 4 |

검출 137 / 적용 141, 생존 4. 검출 경로: 단위 시험 실패 129건 중 harness 타임아웃 2건(I11-a, I14-c)과 스모크 경로 6건(I15-a, I36-c, I36-e, I36-f, I36-g, I36-h)을 제외한 나머지가 단위 시험 실패.

### 생존 변이 판정

| 변이 | 내용 | 판정 | 근거 |
|---|---|---|---|
| I11-b | `stream.pipe(res)` 를 `pipeline` 으로 교체 | 동치(조건부) | 스트림 오류 핸들러(`once('error')`)가 pipeline 보다 먼저 등록되어, 헤더 전 오류면 500 을 먼저 보낸다. pipeline 의 res 파괴는 응답 종료 뒤에 일어나 S10 의 500 단언에 영향이 없다. res 종료 때 스트림 정리(I11-d)는 별도로 검출된다. 남는 불확실성: 헤더가 이미 나간 뒤의 오류 경로 차이는 시험하지 않았다. |
| I13-c | win32 대소문자 무시 비교 제거 | 동치 | 양쪽 모두 `fs.realpathSync.native` 결과다. 네이티브 realpath 는 디스크의 실제 대소문자로 돌려주므로 argv 대소문자만 다른 경우도 이미 같다. Build 의 판정과 같다. |
| I18-c | 버튼 핸들러의 빈 후보 가드 삭제 | 구멍(경미) | UI 경로에서는 후보 0개면 `spin-btn` 이 disabled 라 도달하지 않는다. 그러나 시험 가짜 DOM 은 disabled 를 무시하고 click 을 보낼 수 있는데, 0개 상태에서 spin click 을 보내는 시험이 없다. 방어 코드의 시험 공백이다. |
| I36-d | 회전 박스 `overflow: clip` 삭제 | 동치 | `overflow: hidden` 이 그대로 있어 박스 밖은 여전히 잘린다. clip 과 hidden 의 차이는 프로그램 스크롤 가능 여부뿐이고 이 화면에서는 관측되지 않는다(스모크 B11 의 scrollWidth 도 동일). |

### 시험 구멍·약점 (고치지 않고 보고)

1. **A4 가 부수효과 import 를 놓친다(구멍, 중요도 중).** `tests/app.test.mjs` 1152행 `importLines` 정규식은 `from '...'` 형태만 잡는다. `import 'util'` 같은 줄은 A4 를 통과한다. I15-a 변이(`src/app.mjs` 에 `import 'util'` 한 줄 추가)는 단위 시험 전부를 통과했고, 브라우저에서만 bare 지정자 해석 실패로 검출됐다(스모크 시간 초과). 설계의 "A4 가 잡는다"는 주장은 틀렸다. 수정 방향: 정규식에 `import\s+'…'` 형태를 추가(본 작업에서는 수정하지 않았다).
2. **스핀 핸들러의 빈 후보 가드 시험 공백(경미, I18-c).** 위 표 참조.
3. **타임아웃으로만 검출된 변이 2건(약점).** I11-a(스트림 오류 핸들러 삭제)와 I14-c(listen 오류 reject 해제)는 시험 프로세스가 240초 타임아웃에 걸려서야 실패했다. 기능상 구멍은 아니지만 실패가 깔끔한 단언 실패가 아니므로, CI 에서는 긴 지연으로 보일 수 있다. 개별 시험에 짧은 타임아웃이나 오류 이벤트 단언을 두는 것이 낫다.
4. Build 기록의 생존 변이 중 I6-b 는 이번 검증에서 S8b 가 검출(이미 Build 게이트에서 보강됨). I21-m·I23-d 는 이번 목록에 없다(Build 가 동치로 판정).

## (f) 변경 범위 확인

- `git diff --stat origin/main...HEAD`: `docs/tasks/TSK-02-01/`(browser-smoke.mjs, build.md, design.md, spec.md, state.json, screens 6장), `index.html`, `src/app.mjs`, `src/server.mjs`, `tests/app.test.mjs` — 15 files, +4859. 허용 범위 밖 파일 없음.
- `git status --short`: ` M docs/tasks/TSK-02-01/state.json` 한 줄(착수 전부터 있던 미커밋 변경, 허용 경로). 이 Verify 로 생긴 변경은 없다(스모크 그림은 원복).
- I37 명령(`git diff --stat origin/main...HEAD -- src/menu-engine.mjs src/roulette-wheel.mjs src/split-bill.mjs src/history-store.mjs tests/menu-engine.test.mjs tests/roulette-wheel.test.mjs tests/split-bill.test.mjs tests/history-store.test.mjs package.json .claude`) 출력 빈 줄. `git status --short -- <같은 목록>` 빈 출력. WP-01 4모듈·그 시험·`package.json`·`.claude` 변경 없음.
- `docs/tasks/TSK-02-01/verify.md` 만 이 Verify 에서 새로 작성했다.

## (g) 확인하지 못한 것

- Chrome·Firefox·Safari·실제 모바일 기기: Edge headless 한 종류, 모바일은 에뮬레이션(390px)만.
- `<select>` 네이티브 팝업, 한글 IME 조합 입력: CDP 로 재현하지 않았다.
- 스모크는 한 번만 실행(기준 실행). 반복 안정성은 변이 실행 중 여러 번 돌았으나 그 결과를 집계하지 않았다.
- 다른 드라이브로의 경로 이탈(실제 두 번째 드라이브 없음), junction·심링크 동작의 다른 OS 결과.
- 작업본(copy)에는 `.env`·`.git` 이 없어 S19 의 `.env` 부분은 작업본에서는 실질 검사가 없다. 실제 리포에서는 raw 요청으로 `/.env` 가 403 임을 확인했다(본문 미확인).
- `node src/server.mjs` 를 PORT 를 주지 않고(기본 3030) 기동한 것은 확인하지 않았다(PORT=0 으로만 기동).
- 게이트 기준으로 본 것은 위 항목들이며, 나머지 구멍 가능성은 이 표에 없다.

PHASE_RESULT: ok

## 게이트 보정(오케스트레이터)

위 (a)~(g) 는 커밋 `54ba69d` 기준의 Verify 결과다. 게이트에서 `npm test` 를 직접 돌려 289/289 를, `results.jsonl` 을 다시 집계해 141건 중 137건 검출·생존 4건을 확인했고, 보고된 시험 약점은 아래처럼 고쳤다(`tests/app.test.mjs` 만 변경, 시험 수 289 그대로, 소스 변경 없음).

1. **A4 import 검사**: 부수효과 import 외에 여러 줄 import, 큰따옴표, `import('패키지')` 도 놓치고 있었다. 추출식을 다시 쓰고 추출식 자체의 표 단언을 넣었다. `src` 의 동적 import 는 모두 금지한다(현재 사용처 없음).
2. **D6 빈 후보 클릭(I18-c)**: 후보 0개에서 클릭이 들어와도 난수를 쓰지 않고 상태가 그대로인지 단언한다.
3. **시간 초과로만 드러나던 실패(I11-a·I14-c)**: 시험의 요청·`startServer` 대기에 5초 상한을 두었다. 이제 S10·S17 의 실패로 약 5초 만에 드러난다(종전 240초).

보강 뒤 독립 변이 9건: 8건 검출(A4 네 종류, D6, S10 두 종류, S17), 1건 생존. 생존은 I11-b(오류 핸들러를 남긴 `pipeline` 교체)를 정적 import 로 다시 만든 것으로, S10 이 보는 500 응답 전체와 본문 도중 끊김이 모두 같아 동등으로 확정한다. (e) 의 「남는 불확실성: 헤더가 이미 나간 뒤」 는 S10 의 `midway` 단계가 이미 다루는 경우다. 오류 핸들러까지 없앤 교체는 S10 이 잡는다.

따라서 Verify 변이의 남은 생존은 3건(I11-b·I13-c·I36-d)이며 모두 동등이다. (g) 의 「기본 3030 기동 미확인」 은 게이트에서 확인했다: `npm start` 로 3030 에 떠서 `/`·`/src/app.mjs` 200, `/.env` 403.
