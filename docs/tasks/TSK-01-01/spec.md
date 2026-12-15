# lunch-demo/TSK-01-01 메뉴 데이터 및 조건 필터·추첨 엔진 개발
> stage: as · category: dev · domain: backend · priority: high · model: -
> prd-ref: -
> entry-point: -
> depends: 

## 요구사항
- Node.js ES module(외부 라이브러리 없음)인 src/menu-engine.mjs에 named export로 DEFAULT_MENUS(16개 직장인 점심 메뉴 배열, 각 원소는 { id, name, category, price, tags } 형태이며 category는 한식·중식·일식·양식·분식 중 하나), filterMenus(menus, options), pickWeightedMenu(menus, options)를 구현한다. filterMenus는 options({ category, maxPrice, excludeIds })로 필터링한 새 배열을 반환하며 menus가 배열이 아니거나 maxPrice가 음수/비유한 숫자면 TypeError를 던진다. pickWeightedMenu는 빈 배열이면 null을 반환하고 options({ recentIds = [], random = Math.random })에서 recentIds에 포함된 메뉴는 가중치 0.25, 나머지는 1로 추첨해 선택된 메뉴 객체를 반환한다. tests/menu-engine.test.mjs에 node:test와 node:assert/strict로 테스트를 작성한다. 이 두 파일과 docs/tasks/TSK-01-01 기록만 변경하고 package.json 및 다른 작업 파일은 건드리지 않는다.

## 수용 기준
- [ ] DEFAULT_MENUS 16건 이상
- [ ] 카테고리·예산·제외 ID 필터 정확 동작
- [ ] recentIds 감점 가중치 추첨 검증
- [ ] 잘못된 입력 TypeError
- [ ] npm test 전체 통과
