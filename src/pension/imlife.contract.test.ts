import { describe, it, expect } from "vitest";
import { ImLifeAdapter } from "./imlife.js";

// 라이브 계약 테스트 — 실제 iM라이프 공개 계산기 API 호출. RUN_LIVE_TESTS=1 일 때만 실행.
//   RUN_LIVE_TESTS=1 npx vitest run src/pension/imlife.contract.test.ts
// 보험나이가 경계에 걸리지 않도록 N년 1개월 전 생년월일을 사용한다.
function birthForAge(age: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - age);
  d.setUTCMonth(d.getUTCMonth() - 1, 1);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

const adapter = new ImLifeAdapter();

describe.skipIf(!process.env.RUN_LIVE_TESTS)("iM라이프 라이브 계약 테스트", () => {
  // [상품코드, 나이, 성별, 납입기간, 납입보험료(원), 연금개시나이]
  const cases = [
    ["HO1101", 25, "M", 10, 300_000, 65],
    ["HQ1101", 40, "W", 10, 300_000, 65],
    ["HR1101", 55, "1", 7, 500_000, 75],
    ["HA4001", 40, "1", 10, 300_000, 65],
    ["HA4002", 40, "F", 10, 300_000, 65],
    ["GJ5001", 40, "1", 0, 10_000_000, 65],
    ["HN1001", 40, "1", 10, 300_000, 65],
  ] as const;

  it.each(cases)("정방향 %s (%i세, 성별 %s)", async (productCode, age, gender, paymentPeriod, premium, pensionStartAge) => {
    const r = await adapter.calculateForward({
      insurer: "imlife", direction: "forward", gender, paymentPeriod, premium,
      productCode, birthDate: birthForAge(age), pensionStartAge,
    });
    expect(r.monthlyPension).toBeGreaterThan(0);
    if (paymentPeriod === 0) expect(r.totalPremium).toBe(premium);
  }, 30000);

  it.each(cases)("역방향 %s (%i세, 성별 %s)", async (productCode, age, gender, paymentPeriod, _premium, pensionStartAge) => {
    const r = await adapter.calculateReverse({
      insurer: "imlife", direction: "reverse", gender, paymentPeriod,
      productCode, joinAge: age, pensionStartAge, desiredMonthlyPension: 1000000,
    });
    expect(r.premiumAfterDiscount).toBeGreaterThan(0);
    if (paymentPeriod === 0) expect(r.totalPremium).toBe(r.premiumAfterDiscount);
  }, 30000);
});
