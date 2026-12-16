# lunch-demo/TSK-02-01 점심 룰렛 & 더치페이 웹앱 통합 조립 및 로컬 서버
> stage: as · category: dev · domain: frontend · priority: high · model: -
> prd-ref: -
> entry-point: -
> depends: lunch-demo/TSK-01-01, lunch-demo/TSK-01-02, lunch-demo/TSK-01-03, lunch-demo/TSK-01-04

## 요구사항
- WP-01에서 구현된 4개 모듈(src/menu-engine.mjs, src/roulette-wheel.mjs, src/split-bill.mjs, src/history-store.mjs)을 그대로 import하여 브라우저에서 바로 실행 가능한 웹앱을 완성한다. 루트 index.html과 src/app.mjs에 깔끔한 라이트 톤 2단 UI(왼쪽: 카테고리·예산 필터, SVG 룰렛 회전 애니메이션 및 당첨 결과, 히스토리 기록 버튼 / 오른쪽: 인원·가중치·결제자 입력, 더치페이 결과 및 송금 안내 / 하단: 최근 기록과 인기 TOP 3)를 구현한다. 또한 Node 내장 http/fs 모듈만으로 루트 정적 파일(.html·.mjs·.css)을 서빙하는 src/server.mjs를 작성하고 테스트 가능하도록 createStaticHandler(rootDir)를 named export하며 직접 실행 시 PORT(기본 3030)로 기동한다. tests/app.test.mjs에 4개 모듈 연동 E2E 흐름(필터→추첨→기록→정산→송금)과 createStaticHandler의 HTTP 200/404 및 경로 이탈 차단 테스트를 작성한다. package.json과 WP-01의 4개 모듈 파일은 수정하지 않는다.

## 수용 기준
- [ ] 4개 모듈 연동 통합 테스트 통과
- [ ] node src/server.mjs 기동 후 index.html·src/*.mjs 정상 서빙
- [ ] 경로 이탈(../) 403·404 차단
- [ ] 브라우저에서 룰렛·정산·이력 전체 동작
- [ ] npm test 전체 통과
