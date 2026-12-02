/**
 * K Public Data MCP 서버 - Remote HTTP 진입점
 * Claude 모바일/웹 앱에서 Remote MCP 커넥터로 연결
 */

import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";
import { handleStatelessMcpRequest } from "./mcp-stateless-fallback.js";
import { createApiRouter } from "./api-routes.js";
import { generateOpenApiSpec } from "./openapi.js";
import { loadConfig, SERVER_VERSION } from "./config.js";
import { createLogger } from "./logger.js";
import { youtubeProbe } from "./youtube-probe.js";
import { youtubeCircuitBreaker } from "./youtube-circuit-breaker.js";
import { youtubeCookiePool, authCookieFingerprint } from "./youtube-cookie-pool.js";
import { youtubeTranscriptMetrics } from "./youtube-transcript-status.js";

const log = createLogger("remote");
const serverConfig = loadConfig();
const PORT = parseInt(process.env.PORT || "3000", 10);
const startedAt = new Date();

const app = express();
// Claude 모바일/웹 connector는 브라우저 컨텍스트에서 동작하므로 CORS 필요.
// 정상 동작 사례(sns-monitor)와 동일하게 origin "*" 와일드카드 사용 — 일부 모바일
// 클라이언트가 Origin 헤더 없이 요청하거나 와일드카드 응답을 기대할 수 있다.
// mcp-session-id 헤더를 노출해야 클라이언트가 세션을 유지할 수 있다.
app.use(cors({
  origin: "*",
  exposedHeaders: ["mcp-session-id"],
  allowedHeaders: ["Content-Type", "mcp-session-id", "Accept", "Authorization"],
}));
app.use(express.json());

// Claude.ai의 OAuth proxy(python-httpx)는 Accept: */* 만 보내서 StreamableHTTPServerTransport가
// "Not Acceptable: Client must accept both application/json and text/event-stream" 으로 406을
// 거절한다. SDK는 req.headers와 req.rawHeaders 양쪽을 참조할 수 있으므로 둘 다 정상화한다.
app.use((req, res, next) => {
  if (req.path === "/mcp" || req.path === "/") {
    const accept = (req.headers.accept || "").toString();
    const ok = accept.includes("application/json") && accept.includes("text/event-stream");
    if (!ok) {
      const normalized = "application/json, text/event-stream";
      req.headers.accept = normalized;
      // rawHeaders는 [name, value, name, value, ...] 형태. case-insensitive로 찾아 교체.
      const raw = req.rawHeaders;
      let replaced = false;
      for (let i = 0; i < raw.length; i += 2) {
        if (raw[i].toLowerCase() === "accept") {
          raw[i + 1] = normalized;
          replaced = true;
        }
      }
      if (!replaced) {
        raw.push("Accept", normalized);
      }
    }
  }
  next();
});

// 요청/응답 로깅 — connector 디버깅용.
app.use((req, res, next) => {
  const ua = (req.headers["user-agent"] || "-").toString().slice(0, 40);
  const accept = req.headers.accept || "-";
  const ct = req.headers["content-type"] || "-";
  const sid = req.headers["mcp-session-id"] || "-";
  log.info(`→ ${req.method} ${req.path}`, { ua, accept, ct, sid: String(sid) });
  if (req.method === "POST" && req.body && Object.keys(req.body).length > 0) {
    log.info(`  body: ${JSON.stringify(req.body).slice(0, 600)}`);
  }
  res.on("finish", () => {
    log.info(`← ${req.method} ${req.path} ${res.statusCode}`);
  });
  next();
});

// 세션별 transport 관리 (TTL: 30분 미사용 시 자동 정리)
const SESSION_TTL_MS = 30 * 60 * 1000;
const sessions = new Map<string, StreamableHTTPServerTransport>();
const sessionTimers = new Map<string, ReturnType<typeof setTimeout>>();

function touchSession(id: string): void {
  const prev = sessionTimers.get(id);
  if (prev) clearTimeout(prev);
  sessionTimers.set(id, setTimeout(() => {
    const transport = sessions.get(id);
    if (transport) transport.close().catch(() => {});
    sessions.delete(id);
    sessionTimers.delete(id);
  }, SESSION_TTL_MS));
}

function removeSession(id: string): void {
  const timer = sessionTimers.get(id);
  if (timer) clearTimeout(timer);
  sessionTimers.delete(id);
  sessions.delete(id);
}

// Railway 재배포 시 기존 세션 정리 후 종료
function gracefulShutdown(signal: string) {
  log.warn(`${signal} received — closing ${sessions.size} session(s)`);
  for (const [id, transport] of sessions) {
    transport.close().catch(() => {});
    removeSession(id);
  }
  process.exit(0);
}
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// Health check
app.get("/health", (_req, res) => {
  const uptimeSec = Math.floor((Date.now() - startedAt.getTime()) / 1000);
  res.json({
    status: "ok",
    server: "public-data",
    version: SERVER_VERSION,
    uptime: uptimeSec,
    sessions: sessions.size,
    startedAt: startedAt.toISOString(),
    memoryMB: Math.round(process.memoryUsage.rss() / 1024 / 1024),
  });
});

// YouTube 헬스 체크 — 합성 프로브 결과 + 쿠키 풀 + 서킷 브레이커 상태
//   + 자막 계열 실호출 30일 롤링 집계(transcriptCalls30d).
// 계측용 엔드포인트를 따로 만들지 않고 이미 있는 곳에 붙인다 — 표면을 늘리지 않기 위해서다.
// 인메모리라 재배포하면 초기화되므로 since 를 반드시 함께 낸다(설계 §4.3).
app.get("/health/youtube", (_req, res) => {
  const data = youtubeProbe.getHealthData(youtubeCookiePool.getHealthInfo(), youtubeCircuitBreaker.state);
  res.json({ ...data, transcriptCalls30d: youtubeTranscriptMetrics.snapshot() });
});

// REST API (GPT Actions 등 일반 HTTP 클라이언트용)
app.use("/api", createApiRouter(serverConfig));

// OpenAPI 스펙 (GPT Actions 임포트용)
app.get("/openapi.json", (req, res) => {
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  res.json(generateOpenApiSpec({
    baseUrl,
    hasLaw: !!serverConfig.lawApiOc,
    hasDart: !!serverConfig.dartApiKey,
    hasData20: !!serverConfig.data20ServiceKey,
    hasUnipass: !!(serverConfig.unipassApiKeys && Object.keys(serverConfig.unipassApiKeys).length > 0),
    hasExim: !!serverConfig.eximApiKey,
    hasMafra: !!serverConfig.mafraApiKey,
    hasFinlife: !!serverConfig.finlifeApiKey,
    hasCourtlistener: !!serverConfig.courtlistenerApiToken,
    hasOpenLegalData: !!serverConfig.openLegalDataApiToken || !!serverConfig.foreignCaseEnabled,
    hasData20Tourism: !!serverConfig.data20ServiceKey,
  }));
});

/** Express async 라우트에서 거부된 Promise를 next(err)로 넘겨 전역 에러 미들웨어가 로깅·응답하도록 함 */
function asyncRoute(
  fn: (req: express.Request, res: express.Response) => Promise<void>,
) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

// MCP endpoint — POST (클라이언트 → 서버 메시지)
async function handleMcpPost(req: express.Request, res: express.Response): Promise<void> {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (sessionId && sessions.has(sessionId)) {
    const transport = sessions.get(sessionId)!;
    touchSession(sessionId);
    await transport.handleRequest(req, res, req.body);
    return;
  }

  // sessionId가 있는데 sessions에 없으면 stale (재배포로 인메모리 세션 소실).
  // 과거엔 404를 돌려줬지만 claude.ai 게이트웨이는 재초기화 없이 포기해
  // 대화에서 툴이 통째로 사라짐(2026-06-12 장애). stateless 폴백으로 그대로 응답한다.
  // (stateless transport는 세션 검증을 생략하므로 initialize 없는 tools/list도 처리 가능)
  if (sessionId) {
    log.warn(`stale session ${sessionId} — serving via stateless fallback`);
    await handleStatelessMcpRequest(serverConfig, req, res);
    return;
  }

  // 새 세션 — initialize 메시지 처리
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });

  transport.onclose = () => {
    if (transport.sessionId) {
      removeSession(transport.sessionId);
    }
  };

  const server = createServer(serverConfig);
  await server.connect(transport);

  await transport.handleRequest(req, res, req.body);

  if (transport.sessionId) {
    sessions.set(transport.sessionId, transport);
    touchSession(transport.sessionId);
  }
}

// MCP endpoint — GET (서버 → 클라이언트 SSE 스트림)
async function handleMcpGet(req: express.Request, res: express.Response): Promise<void> {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (!sessionId || !sessions.has(sessionId)) {
    res.status(400).json({ error: "Invalid or missing session ID" });
    return;
  }

  touchSession(sessionId);
  const transport = sessions.get(sessionId)!;
  await transport.handleRequest(req, res);
}

// MCP endpoint — DELETE (세션 종료)
async function handleMcpDelete(req: express.Request, res: express.Response): Promise<void> {
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (sessionId && sessions.has(sessionId)) {
    const transport = sessions.get(sessionId)!;
    await transport.close();
    removeSession(sessionId);
  }

  res.status(200).json({ message: "Session closed" });
}

// /mcp 와 / 양쪽 모두 등록
// Claude 모바일 connector는 등록된 URL의 루트(`/`)로 직접 MCP 메시지를 보내는 케이스가 있어
// 양쪽을 모두 받아야 "Failed to generate authorization URL" 같은 디스커버리 실패를 피할 수 있다.
app.post("/mcp", asyncRoute(handleMcpPost));
app.get("/mcp", asyncRoute(handleMcpGet));
app.delete("/mcp", asyncRoute(handleMcpDelete));
app.post("/", asyncRoute(handleMcpPost));
app.get("/", asyncRoute(handleMcpGet));
app.delete("/", asyncRoute(handleMcpDelete));

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  log.error("unhandled HTTP error", {
    path: req.path,
    method: req.method,
    message: err instanceof Error ? err.message : String(err),
  });
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, "0.0.0.0", () => {
  log.info(`public-data remote server running on port ${PORT}`);
  log.info(`MCP endpoint: http://0.0.0.0:${PORT}/mcp`);
  log.info(`REST API: http://0.0.0.0:${PORT}/api`);
  log.info(`OpenAPI spec: http://0.0.0.0:${PORT}/openapi.json`);
  youtubeProbe.start();
  logYoutubeEgress();
});

/**
 * 기동마다 출구 IP·인증 쿠키 지문을 남긴다 — 재배포로 자막이 되살아났을 때 IP 가 바뀐 덕인지
 * 쿠키가 바뀐 덕인지 가를 유일한 기록이다(09-20·10-09 둘 다 못 갈랐다). 실패해도 기동은 계속.
 */
function logYoutubeEgress(): void {
  const cookies = process.env.YOUTUBE_COOKIES ?? "";
  const fingerprint = cookies ? authCookieFingerprint(cookies) : null;
  fetch("https://api.ipify.org", { signal: AbortSignal.timeout(5000) })
    .then((r) => r.text())
    .catch(() => "unknown")
    .then((ip) => log.info("youtube egress", { ip: ip.trim().slice(0, 45), authCookieFingerprint: fingerprint }));
}
