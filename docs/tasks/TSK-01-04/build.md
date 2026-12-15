# TSK-01-04 Build 기록

산출물: `src/history-store.mjs`, `tests/history-store.test.mjs`. 구현은 design.md 와 이탈 없음(테스트 보정 3건은 design.md `## Build 추기`). 모든 수치는 실제로 실행해서 확인한 값이다(Node v24.19.0).

## (a) 빨강 확인

| 단계 | 상태 | 결과 |
|---|---|---|
| 1. 모듈 없음 | `src/history-store.mjs` 없음 | `ERR_MODULE_NOT_FOUND` — 테스트 파일 로드 실패(tests 1 / fail 1) |
| 2. 스텁 | `createHistoryStore` 가 빈 메서드 다섯 개를 반환 | tests 58 / pass 1 / fail 57 — 통과는 E1(export·메서드 이름 표면 검증이라 스텁에서도 참인 것이 정당)뿐 |

스텁 첫 실행(테스트 초안)에서는 E1 외에 B7 도 통과했다. B7 은 "읽기가 `setItem` 을 부르지 않는다" 를 검증하는데 아무것도 하지 않는 스텁은 당연히 안 부르므로 공허하게 통과한 것이었다. 세 읽기 메서드가 배열을 돌려주는지(`Array.isArray`) 단언을 추가해 스텁에서 빨강이 되도록 고쳤다(위 2단계 수치는 보정 후 값).

## (b) 변이 검증 표

방법: 완성된 구현을 저장소 밖 scratchpad 의 작업 복사본(`src`·`tests`·`package.json` 복사)에 한 번에 변이 하나씩 적용 → `node --check` 문법 확인 → `node --test tests/history-store.test.mjs` → 원복. **저장소 원본은 건드리지 않았다**(변이는 복사본에서만 실행, 끝난 뒤에도 `src/history-store.mjs` sha256 `fe4d7a47…d25f` 불변). 러너는 변이마다 (1) 찾는 문자열이 정확히 1회 나오는지, (2) 치환 결과가 원본과 다른지, (3) 문법 오류가 없는지, (4) 테스트 수가 58 로 로드됐는지(로드 실패 제외)를 확인하고, 그 조건을 통과한 뒤 fail > 0 이면 "빨강"으로 센다. 문법 오류·로드 실패·치환 실패는 0건이었다.

총 **199개** 변이(I1~I27·I29·I30 전 규칙, 규칙당 2~14개): **빨강 198 / 생존 1**(동치 1건, 아래 (c)).

| 규칙 | 넣은 변이 | 결과 | 잡은 테스트 |
|---|---|---|---|
| I1 | 함수 이름 변경(createStore) | 빨강 | E1, E2, E3, M1, M2, M3 외 52개 |
| I1 | export default 추가 | 빨강 | E1 |
| I1 | 상수 DEFAULT_LIMIT export 추가 | 빨강 | E1 |
| I1 | 헬퍼 toIsoDate export 추가 | 빨강 | E1 |
| I1 | 반환 객체에 removeEntry 추가 | 빨강 | E1 |
| I1 | 반환 객체에서 clear 제거 | 빨강 | E1, M7, M8, K1, C1, C2 외 1개 |
| I2 | clear 를 removeItem 으로 구현 | 빨강 | M7, M8, K1, C1, C2, S2 |
| I2 | 생성 시 removeItem 존재 요구 | 빨강 | E2, E3, M3, M4, M5, M6 외 37개 |
| I2 | clear 를 storage.clear() 로 구현 | 빨강 | M7, M8, K1, C1, C2, S2 |
| I2 | 읽기에서 backend.key(0) 호출 | 빨강 | M1, M2, M3, M4, M5, M6 외 49개 |
| I2 | addEntry 에서 backend.removeItem 호출 후 쓰기 | 빨강 | M1, M2, M3, M4, M5, M7 외 39개 |
| I3 | 모듈 전역 Map 을 모든 인스턴스가 공유 | 빨강 | M1, M2, A5, A6, A7, A8 외 8개 |
| I3 | 메모리 모드는 JSON 미경유로 객체 배열을 그대로 보관 | 빨강 | L5 |
| I4 | 생성 후 첫 읽기를 클로저에 캐시(읽기 전체) | 빨강 | M5, M6, B8, S3 |
| I4 | addEntry 만 첫 읽기 배열을 계속 재사용 | 빨강 | M5, C2, S1, S3 |
| I4 | 생성 시점에 한 번만 읽고 이후 읽기는 그 스냅샷 | 빨강 | M1, M2, M4, M5, M6, M8 외 33개 |
| I5 | 기본 키 철자 변경(v2) | 빨강 | M7 |
| I5 | unshift 로 최신 우선 저장 | 빨강 | M3, L3, L4 |
| I5 | 정렬해서 저장 | 빨강 | M3, L3, L4 |
| I5 | 저장 항목에 id 필드 추가 | 빨강 | M3, A1, L6, B4, B6 |
| I5 | headcount 키 누락(저장·반환에서 제외) | 빨강 | M1, M2, M3, M4, M5, M8 외 35개 |
| I5 | date 를 입력 원문 그대로 저장(검증은 유지) | 빨강 | A3 |
| I5 | 저장 값을 JSON 이 아닌 형태(join)로 | 빨강 | M1, M2, M3, M4, M5, M7 외 35개 |
| I6 | 키 하드코딩(getItem·setItem 모두 기본 키) | 빨강 | M3, M5, M6, M7, K1, C1 외 5개 |
| I6 | 키 접두어 부착(getItem·setItem 모두) | 빨강 | M3, M5, M6, M7, C1, A3 외 4개 |
| I6 | setItem 만 기본 키 | 빨강 | M3, M4, M5, M7, M8, K1 외 26개 |
| I6 | getItem 만 기본 키 | 빨강 | M3, M4, M5, M6, M7, M8 외 27개 |
| I6 | 키를 지정해도 기본 키로 덮어씀 | 빨강 | M3, M5, M6, M7, K1, C1 외 5개 |
| I7 | storage 검증 제거 | 빨강 | E2 |
| I7 | setItem 만 검사 | 빨강 | E2 |
| I7 | getItem 만 검사 | 빨강 | E2 |
| I7 | storage 검증 오류를 RangeError 로 | 빨강 | E2 |
| I7 | storageKey 검증 오류를 Error 로 | 빨강 | E3 |
| I7 | storageKey 검증 제거 | 빨강 | E3 |
| I7 | null storageKey 를 기본 키로 흡수 | 빨강 | E3 |
| I7 | 빈 문자열 storageKey 허용 | 빨강 | E3 |
| I7 | storage 가 null 일 때 검증 생략이 아니라 객체 아님 허용(원시값 통과) | 빨강 | E2 |
| I8 | menuName 검증 생략 | 빨강 | A6, B4, B6 |
| I8 | menuId 검증 생략 | 빨강 | A6, A11, B4, B6 |
| I8 | category 검증 생략 | 빨강 | A6, B4, B6 |
| I8 | menuId 빈 문자열 허용 | 빨강 | A6, A11, B4, B6 |
| I8 | menuName 빈 문자열 허용 | 빨강 | A6 |
| I8 | category 빈 문자열 허용 | 빨강 | A6, B4, B6 |
| I8 | menuId truthy 검사(5 통과) | 빨강 | A6 |
| I8 | menuName truthy 검사(5 통과) | 빨강 | A6, B4, B6 |
| I8 | category truthy 검사(5 통과) | 빨강 | A6 |
| I8 | 입력 문자열 trim 정리 | 빨강 | A6 |
| I8 | menuName 대소문자 변환 | 빨강 | A6, L5, T1 |
| I8 | category 를 5분류로 제한 | 빨강 | A6 |
| I9 | totalAmount 기본값 0 → 1 | 빨강 | A2 |
| I9 | totalAmount < 0 → <= 0 (0 거부) | 빨강 | A2, A5, L4 |
| I9 | totalAmount 음수 허용 | 빨강 | A7, A11, B4, B6 |
| I9 | totalAmount NaN·Infinity 허용 | 빨강 | A7 |
| I9 | totalAmount Infinity 만 허용 | 빨강 | A7 |
| I9 | totalAmount 숫자 문자열을 Number() 변환 | 빨강 | A7 |
| I9 | totalAmount null 을 TypeError 로(기본값 처리 제거) | 빨강 | A2 |
| I9 | totalAmount 정수 제한 | 빨강 | A2 |
| I10 | headcount 기본값 1 → 0 | 빨강 | A2, A5, L4 |
| I10 | headcount 기본값 1 → 2 | 빨강 | A2 |
| I10 | headcount 0 허용 | 빨강 | A8, A11, B4, B6 |
| I10 | headcount 소수 허용 | 빨강 | A8, B4, B6 |
| I10 | headcount null 을 기본값으로 안 봄 | 빨강 | A2 |
| I10 | headcount 문자열 Number() 변환 | 빨강 | A8 |
| I10 | headcount 상한(<= 5) | 빨강 | A8, T6 |
| I11 | date 숫자 epoch 허용 | 빨강 | A9, B4, B6 |
| I11 | Invalid Date 를 현재 시각으로 대체 | 빨강 | A9, A11, B4, B6 |
| I11 | toString() 로 저장 | 빨강 | M3, A1, A3, A4, A5, L2 외 1개 |
| I11 | 날짜 부분만 저장(slice 10) | 빨강 | M3, A1, A3, A4, A5, L2 외 1개 |
| I11 | 불리언·기타 타입을 new Date 로 변환 | 빨강 | A9, B4, B6 |
| I11 | Invalid Date 검증 제거 | 빨강 | A9, A11 |
| I11 | Date 인스턴스 거부(문자열만) | 빨강 | A3, A4, A5, L4 |
| I11 | 지역 시간대 문자열 저장(ISO 아님 → toLocaleString) | 빨강 | M3, A1, A3, A4, A5, L2 외 1개 |
| I12 | date 생략 시 new Date() 사용(모킹 우회) | 빨강 | A4, L4 |
| I12 | date 생략 시 epoch 0 고정 | 빨강 | A4, L4 |
| I12 | 모듈 로드 시점 시각 캡처 | 빨강 | A4, L4 |
| I12 | date 생략은 허용하되 null 은 TypeError | 빨강 | A4 |
| I12 | date 생략 시 TypeError(필수화) | 빨강 | A4, A5, L4 |
| I13 | addEntry 반환 undefined | 빨강 | A1, A2, A3, A4, A6, L5 |
| I13 | addEntry 가 인자 객체를 그대로 반환 | 빨강 | A2, A3, A4 |
| I13 | addEntry 가 인자 객체에 정규화 date 써넣음 | 빨강 | A5 |
| I13 | addEntry 가 인자 Date 객체를 변경 | 빨강 | A5 |
| I13 | 검증 전에 getItem 호출 | 빨강 | A11 |
| I13 | 검증 후 쓰기 전에 검증 실패한 경우에도 setItem(빈 배열) 호출 | 빨강 | A11 |
| I13 | 입력 객체 검증 제거 | 빨강 | A10 |
| I13 | 배열 인자 허용(isRecord 가 배열 통과) | 빨강 | A10 |
| I13 | addEntry 반환에 추가 키(id) | 빨강 | A1 |
| I14 | 추가 순서의 역순만 사용(date 무시) | 빨강 | L2, L3, R5, T3, T4, T5 |
| I14 | date 오름차순 | 빨강 | M5, K1, A4, L2, L3, L5 외 12개 |
| I14 | 동률에서 먼저 추가된 것이 앞 | 빨강 | L3, L4 |
| I14 | 정렬하지 않고 저장 순서 반환 | 빨강 | M5, K1, A4, L2, L3, L4 외 11개 |
| I14 | 시각 대신 문자열 비교(Date.parse 대신 원문) | 빨강 | L2, L3, R5, T3, T4, T5 |
| I14 | 동률 처리 없음(안정 정렬 의존, 앞이 먼저) | 빨강 | L3, L4 |
| I14 | 시각을 초 단위로 절삭 | 빨강 | L2 |
| I15 | listEntries 가 같은 배열을 메모이즈해 반환 | 빨강 | M2, M5, M6, M8, K1, C2 외 6개 |
| I15 | listEntries 가 항목을 공유(얕은 복사) | 빨강 | M2, M5, M6, M8, K1, C2 외 5개 |
| I15 | listEntries 가 항목 객체만 재사용(배열은 새로) | 빨강 | L5 |
| I16 | slice 후 dedupe(limit 이 항목 수) | 빨강 | R2 |
| I16 | dedupe 안 함 | 빨강 | R2, R3 |
| I16 | 오래된 등장 기준 dedupe(뒤에서부터) | 빨강 | R2, R3 |
| I16 | 기본값 3 → 5 | 빨강 | R1, R2 |
| I16 | 오래된 순 반환 | 빨강 | R1, R2, R3, R4, R5, R7 외 1개 |
| I16 | limit 이 항목이 아니라 ID 수보다 하나 모자람(<= 아닌 > 오프바이원) | 빨강 | R1, R2, R3, R4, R5 |
| I16 | null 일 때 기본값 3 대신 전부 | 빨강 | R1, T2 |
| I17 | limit || 3 (0 이 3 으로) | 빨강 | R4, R6, T7 |
| I17 | 음수 허용(slice 로 흘림) | 빨강 | R6, T7 |
| I17 | 비정수·Infinity 허용 | 빨강 | R6, T7 |
| I17 | 숫자 문자열 '2' 허용 | 빨강 | R6, T7 |
| I17 | recentMenuIds: 빈 저장소일 때 검증 생략 | 빨강 | R6 |
| I17 | topMenus: 빈 저장소일 때 검증 생략 | 빨강 | T7 |
| I17 | recentMenuIds: 검증을 storage 읽기 뒤로 | 빨강 | R6 |
| I17 | topMenus: 검증을 storage 읽기 뒤로 | 빨강 | T7 |
| I17 | topMenus: 음수 limit 을 slice(0, -n) 로 흘림(recent 는 유지) | 빨강 | T7 |
| I17 | topMenus 기본값 3 → 5 | 빨강 | T2, T3 |
| I17 | topMenus limit 무시(전부 반환) | 빨강 | T2, T3, T7 |
| I17 | topMenus limit 오프바이원 | 빨강 | T2, T3, T7 |
| I17 | limit 0 에서 TypeError(0 거부) | 빨강 | R4, T7 |
| I18 | topMenus 오름차순 | 빨강 | T1, T2, T6 |
| I18 | count 에 headcount 합산 | 빨강 | T1, T4, T5, T6 |
| I18 | count 에 totalAmount 가중 | 빨강 | T1, T4, T5, T6 |
| I18 | menuName 으로 묶기 | 빨강 | T5 |
| I18 | topMenus 항목에 total 키 추가 | 빨강 | T1, T5 |
| I18 | topMenus 항목에서 menuName 누락 | 빨강 | T1, T5 |
| I18 | topMenus 항목의 count 를 문자열로 | 빨강 | T1, T4, T5, T6 |
| I19 | 동점을 menuId 오름차순 | 빨강 | T3, B4 |
| I19 | 동점을 menuId 내림차순 | 빨강 | T3, T4 |
| I19 | 첫 등장(가장 오래된 기록) 기준(순회 역순) | 빨강 | T3, T4, T5, B4 |
| I19 | 저장 배열 순서 기준(정렬 없이 저장 순) | 빨강 | T3, T5, B4 |
| I19 | 최근 순서를 date 가 아닌 추가 순서로(역저장순) | 빨강 | T3, T4, T5 |
| I19 | 동점을 가장 오래된 기록이 더 최신인 쪽 먼저(비교 함수 명시) | 빨강 | T3, T4 |
| I19 | 동점 시 마지막에 등장한 쪽이 앞(안정성 반대) | 빨강 | T3, T4, B4 |
| I20 | 가장 오래된 기록의 이름 | 빨강 | T5 |
| I20 | 추가 순서상 마지막 이름 | 빨강 | T5 |
| I20 | 추가 순서상 처음 이름 | 빨강 | T5 |
| I20 | 같은 menuId 를 이름별로 분리 집계 | 빨강 | T5 |
| I21 | topMenus 결과를 메모이즈해 같은 객체 재사용 | 빨강 | T8 |
| I21 | topMenus 가 집계 객체를 공유(항목만 캐시, 배열은 새로) | 빨강 | T8 |
| I21 | recentMenuIds 가 같은 배열 메모이즈 | 빨강 | M6, R2, R3, R4, R5, R7 외 1개 |
| I22 | JSON.parse try/catch 제거 | 빨강 | B1, B5, B7 |
| I22 | Array.isArray 검증 제거 | 빨강 | B2, B5, B7 |
| I22 | typeof raw === 'string' 검증 제거 | 빨강 | B3 |
| I22 | 읽기 계열의 getItem 예외 전파 | 빨강 | B8 |
| I22 | getItem try/catch 제거(예외 전파) | 빨강 | B8 |
| I22 | 파싱 실패 시 null 반환(빈 배열 아님) | 빨강 | B1, B5, B7 |
| I22 | 비배열 시 원본 객체 반환 | 빨강 | B2, B5, B7 |
| I22 | null/빈 문자열만 복구(그 밖의 깨진 JSON 은 전파) | 빨강 | B1, B5, B7 |
| I22 | 비문자열 getItem 값을 문자열로 변환해 파싱 | 빨강 | B3 |
| I23 | 불량 항목이 하나라도 있으면 전체 빈 배열(검증 실패) | 빨강 | B4, B6 |
| I23 | 비객체 항목이 있으면 전체 빈 배열 | 빨강 | B4, B6 |
| I23 | 항목 검증 없음 | 빨강 | B4, B6 |
| I23 | 알 수 없는 키 보존 | 빨강 | B4, B6 |
| I23 | 읽기에서 headcount 0 을 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 headcount 소수를 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 음수 totalAmount 를 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 잘못된 date 를 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 빈 menuId 를 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 비문자열 menuName 을 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 빈 category 를 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 필드 결손(menuId 없음)을 통과 | 빨강 | B4, B6 |
| I23 | 읽기에서 배열 항목을 객체로 취급 | **생존** | - |
| I23 | 읽기에서 date 숫자를 통과 | 빨강 | B4, B6 |
| I24 | 파싱 실패 복구 시 setItem(key, []) | 빨강 | B7 |
| I24 | 비배열 복구 시 setItem | 빨강 | B7 |
| I24 | 비문자열 복구 시 setItem | 빨강 | B7, B8 |
| I24 | 불량 항목 정리를 읽기에서 되쓰기 | 빨강 | B7 |
| I24 | listEntries 가 정렬 결과를 되쓰기 | 빨강 | B7, B8, S1 |
| I24 | recentMenuIds 가 읽은 뒤 되쓰기 | 빨강 | B7, B8 |
| I24 | topMenus 가 읽은 뒤 되쓰기 | 빨강 | B7, B8 |
| I24 | getItem 예외 복구 시 setItem | 빨강 | B8 |
| I25 | 깨진 값 위 addEntry 가 throw(파싱 실패) | 빨강 | B5 |
| I25 | 깨진 값 위 addEntry 가 throw(비배열) | 빨강 | B5 |
| I25 | 깨진 값 위 addEntry 가 throw(비문자열) | 빨강 | M1, M2, M3, M4, M5, M7 외 38개 |
| I25 | 원문 배열에 이어붙이기(불량 항목 보존) | 빨강 | B6 |
| I25 | 복구 후 addEntry 가 새 항목을 안 쓰고 복구 배열만 되씀 | 빨강 | M1, M2, M3, M4, M5, M7 외 34개 |
| I25 | 불량 항목이 있으면 addEntry 가 거부 | 빨강 | B6 |
| I26 | addEntry 가 setItem 예외를 삼킴 | 빨강 | S1 |
| I26 | addEntry 가 setItem 예외를 다른 오류로 감쌈 | 빨강 | S1 |
| I26 | clear 가 setItem 예외를 삼킴 | 빨강 | S2 |
| I26 | clear 가 setItem 예외를 감쌈 | 빨강 | S2 |
| I26 | 실패 전에 캐시에 먼저 반영(캐시 도입) | 빨강 | M5, M6, B8, S1, S2, S3 |
| I26 | addEntry 가 setItem 예외를 TypeError 로 바꿔 던짐 | 빨강 | S1 |
| I26 | addEntry 가 setItem 실패 시 undefined 반환 | 빨강 | S1 |
| I26 | setItem 실패 시 재시도(두 번 호출) | 빨강 | S1, S2 |
| I27 | clear 가 다른 키(k2)까지 비움 | 빨강 | M7, K1 |
| I27 | clear 가 빈 문자열 저장 | 빨강 | C1 |
| I27 | clear 가 'null' 저장 | 빨강 | C1 |
| I27 | clear 후 addEntry 불가 | 빨강 | C2 |
| I27 | clear 가 아무것도 안 함 | 빨강 | M8, K1, C1, C2, S2 |
| I27 | clear 가 undefined 가 아닌 값 반환 | 빨강 | C1 |
| I27 | clear 가 키를 지정하지 않은 다른 이름으로 쓰기(키+접미) | 빨강 | M7, M8, K1, C1, C2 |
| I27 | clear 가 기존 항목 일부만 삭제(마지막 항목 남김) | 빨강 | M8, K1, C1, C2 |
| I29 | addEntry 가 getItem 예외를 복구([])하고 진행 | 빨강 | S3 |
| I29 | addEntry 가 getItem 예외를 다른 오류로 감쌈 | 빨강 | S3 |
| I29 | addEntry 가 getItem 예외 후에도 setItem 시도(빈 배열 위) | 빨강 | S3 |
| I29 | addEntry 의 getItem 예외를 삼키고 아무것도 안 함(반환 undefined) | 빨강 | S3 |
| I30 | getItem·setItem 을 구조분해로 떼어 부름 | 빨강 | M8 |
| I30 | getItem 만 변수에 담아 부름 | 빨강 | M8 |
| I30 | setItem 만 변수에 담아 부름 | 빨강 | M8 |
| I30 | getItem 을 call(undefined) 로 호출 | 빨강 | M8 |
| I30 | setItem 을 call(undefined) 로 호출 | 빨강 | M8 |

I28(import 없음·부작용 없음)은 변이 대상이 아니다: `grep -nE "^import|require\(" src/history-store.mjs` 출력 없음, `git diff --stat -- package.json` 비어 있음.

## (c) 살아남은 변이와 처리

최종 실행 기준 생존은 1건이다.

| 규칙 | 변이 | 판정 |
|---|---|---|
| I23 | 읽기 복구에서 배열 항목을 "객체"로 취급(`isRecord` 대신 `typeof item === 'object'`) | **동치 변이.** JSON 으로는 속성을 가진 배열을 표현할 수 없고, 빈 배열·값 배열은 어차피 `buildEntry` 가 `menuId` 결손으로 TypeError → 버려진다. 관찰 가능한 동작이 같아 테스트로 덮을 수 없다. |

첫 전체 실행(보정 전)에서는 **9건이 생존**했고, 아래처럼 처리해 재실행으로 8건을 잡았다(나머지 1건이 위 동치).

| 규칙 | 생존했던 변이 | 처리 |
|---|---|---|
| I3 | 메모리 모드가 JSON 을 거치지 않고 객체 배열 보관 | L5 에 메모리 모드 사본 검증 추가. 처음 보강은 스냅샷이 같은 참조라 **여전히 생존** → 스냅샷을 JSON 복제로 바꿔 잡음 |
| I8 | 입력 문자열 `trim` / `category` 를 5분류로 제한 | A6 에 공백·대소문자 보존, 분류 외 값(`퓨전` 등) 허용 단언 추가 |
| I13 | 인자 `Date` 인스턴스를 변경 | A5 에 인자 `Date` 불변 단언 추가 |
| I13 | 인자 객체 검증 제거 / 배열을 객체로 허용 | A10 에 유효 필드를 속성으로 가진 배열·함수 거부 단언 추가. 단, **`null`·`undefined`·원시값 인자**에 대해 검증을 제거한 변이는 `input.menuId` 읽기에서 네이티브 TypeError 가 나 클래스가 같아 구분 불가(동치 — 설계도 "클래스만 단언"이라 명시) |
| I14 | 시각을 일 단위로 절삭해 비교 | L2 에 같은 날 다른 시각·1ms 차이 추가 |
| I26 | `setItem` 실패 시 한 번 더 재시도 | S1·S2 에 `setItem` 호출 횟수가 정확히 +1 임을 단언 |

## (d) 최종 `npm test`

```
ℹ tests 139
ℹ pass 139
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

기준선(tests 81 / fail 0) 대비 신규 실패 0, 총수 81 → 139(+58, history-store 테스트 58개).
