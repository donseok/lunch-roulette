# lunch-demo/TSK-01-02 SVG 룰렛 휠 렌더링 및 각도·당첨 계산 개발
> stage: as · category: dev · domain: frontend · priority: high · model: -
> prd-ref: -
> entry-point: -
> depends: 

## 요구사항
- Node.js·브라우저 공용 ES module(DOM API 미사용, 외부 라이브러리 없음)인 src/roulette-wheel.mjs에 named export로 buildWheelSlices(items), computeSpinResult(items, options), renderWheelSvg(slices, size = 320)를 구현한다. buildWheelSlices는 2개 이상의 문자열 또는 { id, name } 객체 배열을 받아 각 칸의 { index, label, startAngle, endAngle, color } 배열을 반환한다(2개 미만이면 RangeError). computeSpinResult는 options({ turns = 5, random = Math.random })로 12시 포인터 기준 최종 회전각(totalDegrees), targetIndex, winner, slices를 반환하며 최종 각도를 360으로 나눈 포인터 위치가 targetIndex 구간과 정확히 일치해야 한다. renderWheelSvg는 순수 SVG 문자열을 반환하며 라벨의 XML 특수문자(& < > " ')를 이스케이프한다. tests/roulette-wheel.test.mjs에 node:test와 node:assert/strict로 테스트를 작성한다. 이 두 파일과 docs/tasks/TSK-01-02 기록만 변경하고 package.json 및 다른 작업 파일은 건드리지 않는다.

## 수용 기준
- [ ] 2개 미만 입력 RangeError
- [ ] 슬라이스 각도 합 360도
- [ ] 회전 최종각과 당첨 섹터 일치
- [ ] SVG 문자열 및 특수문자 이스케이프 검증
- [ ] npm test 전체 통과
