# 팀 점심 룰렛 & 더치페이 웹앱 (`lunch-roulette`)

D-Flow 프로젝트 **팀 점심 룰렛 & 더치페이 웹앱** (`861c553d-84bb-4b60-85e7-cb7a15864d56`)의 WBS 기반 AI 에이전트 4인 병렬 개발 실습 저장소입니다.

## WBS 구성 (4 병렬 + 1 통합)

| 작업 ID | 작업명 | 담당 계정 | 산출 파일 |
|---|---|---|---|
| `TSK-01-01` | 메뉴 데이터 및 조건 필터·추첨 엔진 개발 | `점심개발-PC1` | `src/menu-engine.mjs`, `tests/menu-engine.test.mjs` |
| `TSK-01-02` | SVG 룰렛 휠 렌더링 및 각도·당첨 계산 개발 | `점심개발-PC2` | `src/roulette-wheel.mjs`, `tests/roulette-wheel.test.mjs` |
| `TSK-01-03` | 더치페이 N빵 및 최소 송금 정산 계산기 개발 | `점심개발-PC3` | `src/split-bill.mjs`, `tests/split-bill.test.mjs` |
| `TSK-01-04` | 점심 히스토리 저장소 및 통계 집계 개발 | `점심개발-PC4` | `src/history-store.mjs`, `tests/history-store.test.mjs` |
| `TSK-02-01` | 점심 룰렛 & 더치페이 웹앱 통합 조립 및 로컬 서버 (`depends: TSK-01-01~04`) | `점심개발-PC1` | `index.html`, `src/app.mjs`, `src/server.mjs`, `tests/app.test.mjs` |

## 실행 & 검증

```bash
npm test          # node --test tests/*.test.mjs (외부 라이브러리 없음)
npm start         # TSK-02-01 완료 후 http://localhost:3030 실행
```

## 각 PC 연결 방법

1. 저장소 복제:
   ```bash
   git clone https://github.com/donseok/lunch-roulette.git ~/work/lunch-roulette
   cd ~/work/lunch-roulette && npm test
   ```
2. 저장소 루트에 `.env` 작성 (커밋 금지):
   ```dotenv
   DFLOW_API_BASE=https://d-flow-eight.vercel.app
   DFLOW_PROJECT_ID=861c553d-84bb-4b60-85e7-cb7a15864d56
   DFLOW_PATS=여기에_해당_PC_개발계정_PAT
   DFLOW_AS=
   DFLOW_AUTOMERGE=0
   ```
3. 연결 확인:
   ```bash
   sh .claude/skills/dflow-work/scripts/dflow.sh doctor
   sh .claude/skills/dflow-work/scripts/dflow.sh me
   sh .claude/skills/dflow-work/scripts/dflow.sh list --scope assigned
   ```
4. Claude Code 실행 후 `/dflow-work` → `/dflow-dev <주문ID 앞 8자리>` 로 개발 시작!
