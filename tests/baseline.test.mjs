import { test } from 'node:test'
import assert from 'node:assert/strict'

// 기준선 — 실습 작업 착수 전에도 npm test 가 통과하는지 확인한다.
test('기준선: 1 + 1 은 2', () => {
  assert.equal(1 + 1, 2)
})
