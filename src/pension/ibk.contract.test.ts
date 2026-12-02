import { describe, it, expect } from "vitest";
import { IBKAdapter } from "./ibk.js";

// 실제 IBK연금보험 공개 계산기 호출 — RUN_LIVE_TESTS=1 일 때만 실행
describe.skipIf(!process.env.RUN_LIVE_TESTS)("IBKAdapter 라이브 계약", () => {
  const adapter = new IBKAdapter();
  const base = {
    insurer: "ibk" as const,
    direction: "forward" as const,
    gender: "M",
    paymentPeriod: 10,
    premium: 300000,
    birthDate: "19860101",
    pensionStartAge: 60,
  };

  for (const p of adapter.getProducts().products) {
    it(`${p.code} 정방향 월연금액 > 0`, async () => {
      const r = await adapter.calculateForward({
        ...base,
        productCode: p.code,
        pensionStartAge: Math.max(60, p.constraints.pensionStartAgeMin ?? 60),
      });
      expect(r.totalPremium).toBe(36000000);
      expect(r.monthlyPension).toBeGreaterThan(0);
    }, 60000);
  }

  it("하이브리드 역방향 월보험료 > 0", async () => {
    const r = await adapter.calculateReverse({
      ...base,
      direction: "reverse",
      productCode: "633021DG2",
      desiredMonthlyPension: 150000,
    });
    expect(r.monthlyPremium).toBeGreaterThan(0);
    expect(r.monthlyPension).toBeGreaterThan(0);
  }, 90000);
});
