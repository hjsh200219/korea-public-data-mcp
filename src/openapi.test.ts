import { describe, it, expect } from "vitest";
import { generateOpenApiSpec } from "./openapi.js";

describe("generateOpenApiSpec — 법제처 경로 게이팅", () => {
  it("키가 없으면 법제처 경로를 제외한다", () => {
    const spec = generateOpenApiSpec({ baseUrl: "http://localhost" });
    expect(Object.keys(spec.paths)).toEqual([
      "/api/pension/products", "/api/pension/calculate", "/api/pension/compare",
    ]);
  });

  it("키가 있으면 법제처 검색 및 상세 경로를 포함한다", () => {
    const spec = generateOpenApiSpec({ baseUrl: "http://localhost", hasLaw: true });
    expect(Object.keys(spec.paths)).toEqual(expect.arrayContaining([
      "/api/search/laws", "/api/detail/case/{id}",
    ]));
  });
});

describe("generateOpenApiSpec — 해외 판례 경로 게이팅", () => {
  it("hasCourtlistener=false → /api/courtlistener/* 경로 부재", () => {
    const spec = generateOpenApiSpec({ baseUrl: "http://localhost" });
    const keys = Object.keys(spec.paths);
    expect(keys.some((k) => k.startsWith("/api/courtlistener"))).toBe(false);
  });

  it("hasCourtlistener=true → 검색/상세 경로 모두 포함", () => {
    const spec = generateOpenApiSpec({
      baseUrl: "http://localhost",
      hasCourtlistener: true,
    });
    const keys = Object.keys(spec.paths);
    expect(keys).toContain("/api/courtlistener/search");
    expect(keys).toContain("/api/courtlistener/opinions/{opinionId}");
  });

  it("hasOpenLegalData=false → /api/openlegaldata/* 경로 부재", () => {
    const spec = generateOpenApiSpec({ baseUrl: "http://localhost" });
    const keys = Object.keys(spec.paths);
    expect(keys.some((k) => k.startsWith("/api/openlegaldata"))).toBe(false);
  });

  it("hasOpenLegalData=true → 검색/상세 경로 모두 포함", () => {
    const spec = generateOpenApiSpec({
      baseUrl: "http://localhost",
      hasOpenLegalData: true,
    });
    const keys = Object.keys(spec.paths);
    expect(keys).toContain("/api/openlegaldata/search");
    expect(keys).toContain("/api/openlegaldata/cases/{caseId}");
  });
});

describe("generateOpenApiSpec — 연금계산기 경로", () => {
  it("법제처 경로와 연금계산기 3경로를 함께 제공한다", () => {
    const keys = Object.keys(generateOpenApiSpec({ baseUrl: "http://localhost", hasLaw: true }).paths);
    expect(keys).toEqual(
      expect.arrayContaining(["/api/pension/products", "/api/pension/calculate", "/api/pension/compare"]),
    );
  });
});
