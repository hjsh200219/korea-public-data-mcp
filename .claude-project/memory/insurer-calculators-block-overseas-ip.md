---
name: insurer-calculators-block-overseas-ip
description: 연금계산기(pension_calculator) — iM라이프는 해외 IP 차단이라 Railway(europe-west4)에서 fetch failed, IBK 도 운영만 실패
type: project
created: 2026-12-02
---

iM라이프 공개 계산기(www.imlifeins.co.kr)는 해외 IP 를 막는다 — 2026-12-02 check-host 해외 6노드 모두 연결 timeout, 국내(로컬)는 200. Railway 는 한국 리전이 없어 운영에서 iM 은 `fetch failed`. IBK(www.ibki.co.kr)는 GET 은 해외 200 인데 운영 계산은 「상품 정보 없음」(원인 미확정). KDB 는 네트워크 없는 클라이언트 측 계산이라 운영에서도 정상.

**Why:** 사용자가 운영 국내 출구(Azure Korea Central 중계)를 보류하고 「지금 상태 유지」로 결정했다.

**How to apply:** 운영에서 iM·IBK 실패를 코드 버그로 보고 고치기 전에 출구 IP 문제부터 의심한다. 수리 검증은 로컬 `RUN_LIVE_TESTS=1 npx vitest run src/pension/*.contract.test.ts`.
