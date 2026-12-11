# lunch-roulette — 작업 규칙

D-Flow **팀 점심 룰렛 & 더치페이 웹앱** WBS 기반 AI 에이전트 4인 병렬 개발 실습 저장소입니다.
모든 작업은 D-Flow 의 WBS 주문으로 받습니다(`/dflow-dev`, `/dflow-poll`, `/dflow-team`).

## 검증

- 기본 검증 명령은 `npm test` 입니다(`node --test tests/*.test.mjs`).
- 외부 npm 패키지를 추가하지 않습니다. Node.js 22/24 내장 모듈과 순수 ES module 만 사용합니다.
- `.claude/skills/` 안의 스킬 자체 테스트는 실행 대상이 아니므로 테스트 글롭을 넓히지 않습니다.

## 변경 범위

- **WP-01 (병렬 4모듈)**: 각 작업은 자기 모듈 파일(`src/<이름>.mjs`)·자기 테스트 파일(`tests/<이름>.test.mjs`)·`docs/tasks/<작업ID>/` 기록만 바꿉니다.
  - `TSK-01-01`: `src/menu-engine.mjs`, `tests/menu-engine.test.mjs`
  - `TSK-01-02`: `src/roulette-wheel.mjs`, `tests/roulette-wheel.test.mjs`
  - `TSK-01-03`: `src/split-bill.mjs`, `tests/split-bill.test.mjs`
  - `TSK-01-04`: `src/history-store.mjs`, `tests/history-store.test.mjs`
- **WP-02 (통합 조립)**: `TSK-02-01` 은 WP-01 의 4개 모듈을 수정하지 않고 그대로 import 하여 `index.html`, `src/app.mjs`, `src/server.mjs`, `tests/app.test.mjs`, `docs/tasks/TSK-02-01/` 만 작성합니다.
- `package.json`, 다른 작업의 파일, `.claude/` 는 수정하지 않습니다.
- 모든 모듈 함수는 ES module 의 named export 로 작성합니다.

## 비밀값

- `.env` 와 토큰이 담긴 파일은 절대 커밋하지 않습니다.
- `.env` 내용을 출력(`cat`, `echo`, `env`)하지 않습니다.
