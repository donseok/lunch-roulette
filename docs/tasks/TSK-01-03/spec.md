# lunch-demo/TSK-01-03 더치페이 N빵 및 최소 송금 정산 계산기 개발
> stage: as · category: dev · domain: backend · priority: high · model: -
> prd-ref: -
> entry-point: -
> depends: 

## 요구사항
- Node.js·브라우저 공용 ES module(외부 라이브러리 없음)인 src/split-bill.mjs에 named export로 splitBill(participants, totalAmount, options)와 settleTransfers(shares)를 구현한다. participants는 1명 이상의 { name, weight = 1, paid = 0 } 배열, totalAmount는 0 이상 유한 숫자, options.unit 기본값은 100이다(잘못된 배열·음수 금액·0 이하 가중치·0 이하 unit은 TypeError 또는 RangeError). splitBill은 가중치 비율로 unit 단위 반올림 부담액(share)을 계산하되 전체 share 합계가 totalAmount와 정확히 일치하도록 끝수 차액을 보정하고 각 원소 { name, share, paid, balance }를 반환한다(balance = paid - share). settleTransfers는 shares 배열을 받아 채권자·채무자를 그리디 매칭해 최소 횟수의 { from, to, amount }[] 송금 목록을 반환하며 송금 합계는 총 채무액과 일치해야 한다. tests/split-bill.test.mjs에 node:test와 node:assert/strict로 테스트를 작성한다. 이 두 파일과 docs/tasks/TSK-01-03 기록만 변경하고 package.json 및 다른 작업 파일은 건드리지 않는다.

## 수용 기준
- [ ] 균등·차등 가중치 정산 합계 오차 0원
- [ ] 잔액 보정 검증
- [ ] 다자 결제 최소 송금 목록 정확 계산
- [ ] 잘못된 입력 예외 검증
- [ ] npm test 전체 통과
