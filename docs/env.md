# Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `LAW_API_OC` | No | law.go.kr API 인증코드. 법제처 도구 및 REST API 사용 시 필요 |
| `DART_API_KEY` | No | DART 전자공시 API key |
| `DATA20_SERVICE_KEY` | No | 공공데이터포털 service key |
| `UNIPASS_KEY_API*` | No | 관세청 UNI-PASS API 인증키 (API번호별 개별 키) |
| `MAFRA_API_KEY` | No | 농림축산식품부 API key |
| `EXCHANGE_RATE_API_KEY` | No | 수출입은행 환율 API key |
| `FINLIFE_API_KEY` | No | 금융감독원 금융상품 비교공시 API key |
| `YOUTUBE_API_KEY` | No | YouTube Data API v3 key (없으면 자막만 사용 가능) |
| `YOUTUBE_COOKIES_FROM_BROWSER` | No | 자막 봇 차단 우회 — 로컬 브라우저 (`chrome`/`firefox`/`safari`/`brave`/`edge`/`chromium`). 로컬 stdio용 |
| `YOUTUBE_COOKIES` | No | 자막 봇 차단 우회 — Netscape cookies.txt 텍스트. Railway 서버 배포용. `YOUTUBE_COOKIES_FROM_BROWSER` 설정 시 무시 |
| `YTDLP_ATTEMPT_TIMEOUT_MS` | No | yt-dlp 시도당 타임아웃 (기본 8000). 데이터센터 IP 봇 차단 시 시도가 매달리지 않도록 짧게 |
| `YOUTUBE_TOTAL_BUDGET_MS` | No | `get_transcript`/`summarize` 전역 예산 (기본 25000). 게이트웨이 한도 밑에서 항상 반환해 502 대신 깔끔한 에러 |
| `YOUTUBE_PROBE_ENABLED` | No | `false` 설정 시 자막 헬스 프로브 정지. 끄면 `/health/youtube` 의 `status` 가 `healthy` 가 아니라 `unknown` 이 된다(검사 안 함 ≠ 정상) |
| `YOUTUBE_PROBE_INTERVAL_MS` | No | 프로브 주기 (기본 300000 = 5분). 출구 IP 차단으로 상시 실패하는 동안 주기를 늘려 실패 요청 누적을 줄인다 |
| `COURTLISTENER_API_TOKEN` | No | CourtListener API 토큰 (미국 판례, 시간당 5,000건) |
| `OPENLEGALDATA_API_TOKEN` | No | OpenLegalData 토큰 (독일 판례, 익명 접근 가능) |
| `FOREIGN_CASE_ENABLED` | No | `true` 설정 시 토큰 없이도 독일 판례 활성화 |
| `COUPANG_ACCESS_KEY` | No | 쿠팡 파트너스 Access Key |
| `COUPANG_SECRET_KEY` | No | 쿠팡 파트너스 Secret Key |
| `ASSEMBLY_API_KEY` | No | 국회 Open API key (open.assembly.go.kr) — 의안/법률안/표결/국회의원 조회 |
| `GOV24_AI_ENABLED` | No | `true` 설정 시 정부24 plus AI 검색(beta) 도구 활성화. 비공식 reverse-engineered 엔드포인트 — 기본 비활성 |
| `PORT` | No | HTTP server port (default: 3000) |
