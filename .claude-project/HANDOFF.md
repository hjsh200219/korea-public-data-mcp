---
created: 2026-12-02T16:45:00+09:00
project: k-public-data-mcp
summary: 연금계산기(insurance-mcp) 이식 — pension_calculator 스킬·/api/pension REST 운영 배포(4f0d0ac) · 운영은 KDB 만 동작(iM 해외 IP 차단·IBK 원인 미확정), 사용자 결정 「지금 상태 유지」 · 이전 인계 유지
---

## Session Digest

2026-12-02: 11-12 에 내린 insurance-mcp(보험사 연금계산기)를 K-Data 로 합쳤다. `src/pension/`(iM라이프·KDB·IBK 어댑터·비교) + `pension-api.ts` facade + 20번째 스킬 `pension_calculator`(products·calculate·compare, 키 불필요) + REST `/api/pension/products|calculate|compare`. 어댑터 3개가 모두 깨져 있었다 — KDB·IBK·iM 공통 원인은 대문자 성별(M) 미정규화, IBK 는 변액 상품 개정(790721DJ2→790921DJ2·790821DJ2)·보증 999, iM 은 역방향 성별 코드·2000년대생 가상 등록번호 3·4. iM 수리와 비교표 성별 표기 수정은 사용자 지시로 Codex(inter349) 가 구현.

이전 세션(11-27): YouTube 자막 복구(028ac1e) — yt-dlp 2026.11.23.

## Progress

- [x] `4f0d0ac` master push → CI run 46833147040 success(quality-gate) → Railway 재기동 07:31:22Z → 운영 `/api/pension/products` 200, KDB 계산 월 399,587원(로컬과 동일)
- [x] 로컬 CI 동일 검사 통과(typecheck·lint·verify-docs·dead-code·verify-harness-meta·test:coverage 1294·build), 라이브 계약 테스트(RUN_LIVE_TESTS=1, iM 14·IBK 4) 통과
- [ ] 운영(Railway europe-west4)에서 iM라이프 `fetch failed`, IBK 「연금개시나이 N세에 해당하는 상품 정보를 찾을 수 없습니다」 — 사용자 결정 「지금 상태 유지」(국내 출구 중계·KDB 만 노출 안은 보류)
- [ ] (이전) CI nightly-canary 가 러너에 yt-dlp 를 안 깔아 매일 `spawn yt-dlp ENOENT`

## Next Steps

- 운영에서 iM·IBK 가 필요해지면: 국내 출구(Azure Korea Central 중계 등) 결정부터. 로컬 stdio(kpd) 경로는 3사 모두 동작
- IBK 운영 실패 원인 미확정 — 계산 페이지 GET 은 해외 노드 200, TZ=UTC·Node 22 로컬 재현 안 됨. POST 체인 단계별 응답을 운영에서 찍어 봐야 가려짐(`railway ssh` 는 SSH 키 미등록)
- 10-20 전후 런북 A1b 판정 — 09-27 이후 `get_transcript` 81건(ok 32·fail 49)으로 이미 기준(≥20) 초과. 사용자 결정 필요
- 다시 429 가 나면 Railway 로그 `yt-dlp 시도 실패` 원문으로 쿠키 클라이언트도 429 인지 확인

## Watch Out

- 자치법규 조문번호는 XML 파서가 앞 0을 지우므로 `padStart(6)` 뒤에 나눈다. 운영 표본 자치법규 30건(가지조문 160·장 제목 98·이상값 0)과 공정위 상세 4건(`[object Object]` 없음)으로 확인했다
- OpenLegalData 검색 결과엔 사건번호·ECLI 가 없다 — 상세(`get_de_case_detail`)에서만 나온다
- OpenLegalData 는 모르는 파라미터를 조용히 무시한다(`date_after` 등) — 바꿀 땐 count 변화를 라이브로 잴 것(memory `openlegaldata-search-endpoint`)
- REST `/api/openlegaldata/search` 의 외부 파라미터 이름 `date_after`/`date_before` 는 호환상 유지, 내부에서 `start_date`/`end_date` 로 보낸다
- 운영 Railway 는 YouTube 키가 있어 4d478c2 로 동작이 바뀌지 않는다 — 로컬 stdio(kpd) 경로 전용 수정
- kpd.py 는 git 밖(`~/.agents/skills/k-public-data/scripts/`) — 수정 이력은 이 인계서에만 있다
- `SYNC_SKIP_REDEPLOY=1` 이라 쿠키 env 는 매일 갱신돼도 컨테이너는 배포 때까지 옛 상태
- 연금계산기 운영 한계: iM라이프는 해외 IP 를 막는다(2026-12-02 check-host 해외 6노드 모두 timeout). Railway 엔 한국 리전이 없다
- 연금계산기 성별은 어댑터마다 정규화한다(KDB `normalizeGender` 를 compare 표기에도 재사용) — 사이트별 코드가 달라(m/w·1/2·주민번호 성별자리) 한 함수로 합치지 않았다
- REST e2e(supertest) 가 부하 중 간헐 실패(master 에서도 6회 중 1회, 단독 재현 0) — 원인 미확정

## Files Touched

- src/pension/*(신규) · src/pension-api.ts · src/pension-types.ts · src/tools/skills/pension-calculator.ts · src/routes/pension-routes.ts · src/openapi/pension-paths.ts · src/tools/skills/index.ts · src/api-routes.ts · src/openapi.ts · 테스트(pension-api·pension-calculator·pension-routes e2e·openapi·mcp-server e2e)
- scripts/verify-docs.ts · AGENTS.md · ARCHITECTURE.md · README.md · docs/source-map.md · docs/design-docs/layer-rules.md · skills/korea-public-data/SKILL.md · commands/k-finance.md · package.json(iconv-lite)
