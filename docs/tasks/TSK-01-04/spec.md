# lunch-demo/TSK-01-04 점심 히스토리 저장소 및 통계 집계 개발
> stage: as · category: dev · domain: backend · priority: high · model: -
> prd-ref: -
> entry-point: -
> depends: 

## 요구사항
- Node.js·브라우저 공용 ES module(외부 라이브러리 없음)인 src/history-store.mjs에 named export로 createHistoryStore(storage = null, storageKey = 'lunch-history-v1')를 구현한다. storage는 getItem/setItem 메서드를 가진 객체(예: localStorage)를 받으며 null이면 내부 메모리 저장소로 동작한다. 반환 객체는 addEntry({ menuId, menuName, category, totalAmount = 0, headcount = 1, date }), listEntries()(최신순 복사본), recentMenuIds(limit = 3)(중복 제거 최근 메뉴 ID 배열), topMenus(limit = 3)({ menuId, menuName, count }[] 횟수 내림차순), clear() 메서드를 제공한다. 저장소 JSON이 깨져 있어도 예외로 죽지 않고 빈 배열로 안전하게 복구한다. tests/history-store.test.mjs에 node:test와 node:assert/strict로 테스트를 작성한다. 이 두 파일과 docs/tasks/TSK-01-04 기록만 변경하고 package.json 및 다른 작업 파일은 건드리지 않는다.

## 수용 기준
- [ ] 메모리·모의 storage 양쪽 영속 동작
- [ ] 최신순 조회·중복 제거 recentMenuIds
- [ ] topMenus 횟수 정렬
- [ ] 깨진 JSON 안전 복구
- [ ] npm test 전체 통과
