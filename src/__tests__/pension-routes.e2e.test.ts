/**
 * E2E: 연금계산기 REST 라우트 (/api/pension/*) — 인증키 없이 등록된다.
 * KDB 는 네트워크 없는 클라이언트 측 계산이라 fetch 목 없이 검증한다.
 */

import { withTestServer } from "./helpers/test-server.js";
import { describe, it, expect } from "vitest";
import express from "express";
import { createApiRouter } from "../api-routes.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api", createApiRouter({}));
  return app;
}

async function get(path: string) {
  return withTestServer(createTestApp(), (request) => request.get(path));
}

describe("연금계산기 REST 라우트", () => {
  it("GET /api/pension/products_키없이_3사목록", async () => {
    const res = await get("/api/pension/products");
    expect(res.status).toBe(200);
    const insurers = res.body.insurers.map((i: { insurer: string }) => i.insurer).sort();
    expect(insurers).toEqual(["ibk", "imlife", "kdb"]);
  });

  it("GET /api/pension/products?insurer=kdb_한곳만", async () => {
    const res = await get("/api/pension/products?insurer=kdb");
    expect(res.status).toBe(200);
    expect(res.body.insurers).toHaveLength(1);
  });

  it("GET /api/pension/calculate_필수값누락_400", async () => {
    const res = await get("/api/pension/calculate?insurer=kdb");
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("gender");
  });

  it("GET /api/pension/calculate_kdb_계산결과", async () => {
    const res = await get(
      "/api/pension/calculate?insurer=kdb&gender=M&payment_period=10&pension_start_age=65&premium=300000&insurance_age=40&product_code=variable",
    );
    expect(res.status).toBe(200);
    expect(res.body.insurer).toBe("kdb");
    expect(res.body.totalPremium).toBe(36000000);
  });

  it("GET /api/pension/compare_필수값누락_400", async () => {
    const res = await get("/api/pension/compare?gender=M");
    expect(res.status).toBe(400);
  });
});
