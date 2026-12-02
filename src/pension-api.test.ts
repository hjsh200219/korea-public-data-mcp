import { describe, it, expect, vi } from "vitest";
import {
  calculatePension,
  comparePension,
  listPensionProducts,
} from "./pension-api.js";
import type { InsurerAdapter, CalculatePensionInput } from "./pension-types.js";

function fakeAdapter(overrides: Partial<InsurerAdapter> = {}): InsurerAdapter {
  return {
    calculateForward: vi.fn(async (i: CalculatePensionInput) => ({
      insurer: i.insurer,
      direction: "forward" as const,
      productName: "가짜상품",
      monthlyPension: 100000,
    })),
    getProducts: () => ({ insurer: "kdb", name: "가짜보험", products: [] }),
    ...overrides,
  };
}

const base: CalculatePensionInput = {
  insurer: "kdb",
  direction: "forward",
  gender: "M",
  paymentPeriod: 10,
  pensionStartAge: 65,
  premium: 300000,
};

describe("pension-api", () => {
  it("listPensionProducts_보험사미지정_3사전체반환", () => {
    const insurers = listPensionProducts().map((p) => p.insurer);
    expect(insurers.sort()).toEqual(["ibk", "imlife", "kdb"]);
  });

  it("listPensionProducts_보험사지정_해당사만반환", () => {
    const result = listPensionProducts("kdb");
    expect(result).toHaveLength(1);
    expect(result[0].insurer).toBe("kdb");
  });

  it("calculatePension_미지원보험사_한글오류", async () => {
    await expect(
      calculatePension({ ...base, insurer: "zzz" as never }),
    ).rejects.toThrow("미지원 보험사");
  });

  it("calculatePension_direction생략_정방향호출", async () => {
    const adapter = fakeAdapter();
    const out = await calculatePension(
      { ...base, direction: undefined as never },
      { kdb: adapter },
    );
    expect(adapter.calculateForward).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "forward" }),
    );
    expect(out.monthlyPension).toBe(100000);
  });

  it("calculatePension_역방향미지원어댑터_한글오류", async () => {
    await expect(
      calculatePension({ ...base, direction: "reverse" }, { kdb: fakeAdapter() }),
    ).rejects.toThrow("역방향 계산을 지원하지 않습니다");
  });

  it("calculatePension_역방향지원_역방향호출", async () => {
    const calculateReverse = vi.fn(async () => ({
      insurer: "kdb" as const,
      direction: "reverse" as const,
      productName: "가짜상품",
      monthlyPremium: 500000,
    }));
    const out = await calculatePension(
      { ...base, direction: "reverse", desiredMonthlyPension: 1000000 },
      { kdb: fakeAdapter({ calculateReverse }) },
    );
    expect(calculateReverse).toHaveBeenCalled();
    expect(out.monthlyPremium).toBe(500000);
  });

  it("comparePension_주입어댑터로_비교결과반환", async () => {
    const result = await comparePension(
      { gender: "M", age: 40, premium: 30, paymentPeriod: 10, pensionStartAge: 65 },
      { kdb: fakeAdapter() },
    );
    expect(result).toHaveProperty("summary");
    expect(Array.isArray(result.comparisons)).toBe(true);
  });
});
