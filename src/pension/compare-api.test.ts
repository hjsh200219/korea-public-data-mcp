import { describe, it, expect, vi, beforeEach } from "vitest";
import { compareInsurers } from "./compare.js";
import type { CalculatePensionOutput } from "../pension-types.js";

// Mock adapters
const mockKdbForward = vi.fn<() => Promise<CalculatePensionOutput>>();
const mockImlifeReverse = vi.fn<() => Promise<CalculatePensionOutput>>();

const mockAdapters = {
  kdb: {
    calculateForward: mockKdbForward,
    getProducts: () => ({
      insurer: "kdb" as const,
      name: "KDB생명",
      products: [
        { code: "variable", name: "변액연금", directions: ["forward" as const], constraints: { ageMin: 15, ageMax: 60, paymentPeriods: [5, 7, 10], pensionStartAgeMin: 55, pensionStartAgeMax: 80 } },
        { code: "guarantee", name: "보증형", directions: ["forward" as const], constraints: { ageMin: 15, ageMax: 70, paymentPeriods: [5, 7, 10], pensionStartAgeMin: 55, pensionStartAgeMax: 80 } },
      ],
    }),
  },
  imlife: {
    calculateForward: vi.fn().mockRejectedValue(new Error("iM라이프 정방향은 birthDate 필요")),
    calculateReverse: mockImlifeReverse,
    getProducts: () => ({
      insurer: "imlife" as const,
      name: "iM라이프",
      products: [
        { code: "HQ1001", name: "iM마스터", directions: ["forward" as const, "reverse" as const], constraints: { ageMin: 31, ageMax: 50, paymentPeriods: [5, 7, 10], pensionStartAgeMin: 50, pensionStartAgeMax: 80 } },
      ],
    }),
  },
};

describe("compareInsurers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("정방향 비교 — KDB 변액 + 보증형 동시 계산", async () => {
    mockKdbForward
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "변액연금",
        monthlyPremium: 500000, totalPremium: 60000000,
        pensionBase: 133975000, yearlyPension: 7301638, monthlyPension: 613988,
      })
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "보증형",
        monthlyPremium: 500000, totalPremium: 60000000,
        pensionBase: 132175000, yearlyPension: 7393209, monthlyPension: 621688,
      });

    const result = await compareInsurers(
      { gender: "m", age: 42, premium: 50, paymentPeriod: 10, pensionStartAge: 65 },
      mockAdapters as any,
    );

    expect(result.comparisons).toHaveLength(2);
    // 내림차순 정렬: [0]=최고, [1]=차순
    expect(result.comparisons[0].monthlyPension).toBe(621688);
    expect(result.comparisons[1].monthlyPension).toBe(613988);
    expect(result.comparisons[0].monthlyPension).toBeGreaterThanOrEqual(result.comparisons[1].monthlyPension!);
    // imlife forward 에러 → errors에 포함
    expect(result.errors).toHaveLength(1);
    // summary 마크다운 포함
    expect(result.summary).toContain("연금 상품 비교 결과");
    expect(result.summary).toContain("621,688");
    expect(result.summary).toContain("이 조건에서 월연금이 가장 큰 상품: 보증형");
  });

  it("결과가 월지급액 내림차순 정렬", async () => {
    mockKdbForward
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "변액",
        monthlyPension: 500000,
      } as any)
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "보증형",
        monthlyPension: 700000,
      } as any);

    const result = await compareInsurers(
      { gender: "m", age: 42, premium: 50, paymentPeriod: 10, pensionStartAge: 65 },
      mockAdapters as any,
    );

    expect(result.comparisons[0].monthlyPension).toBe(700000);
    expect(result.comparisons[1].monthlyPension).toBe(500000);
  });

  it("제약조건 미달 상품은 스킵 (에러 포함하여 반환)", async () => {
    mockKdbForward
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "변액",
        monthlyPension: 500000,
      } as any)
      .mockRejectedValueOnce(new Error("가입가능나이 초과"));

    const result = await compareInsurers(
      { gender: "m", age: 42, premium: 50, paymentPeriod: 10, pensionStartAge: 65 },
      mockAdapters as any,
    );

    expect(result.comparisons.length).toBeGreaterThanOrEqual(1);
    // kdb 1 reject + imlife 1 reject = 2 errors
    expect(result.errors).toHaveLength(2);
    expect(result.errors.some(e => e.error.includes("가입가능나이"))).toBe(true);
  });

  it("best 필드에 최고 월지급 상품 표시", async () => {
    mockKdbForward
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "변액",
        monthlyPension: 613988,
      } as any)
      .mockResolvedValueOnce({
        insurer: "kdb", direction: "forward", productName: "보증형",
        monthlyPension: 621688,
      } as any);

    const result = await compareInsurers(
      { gender: "m", age: 42, premium: 50, paymentPeriod: 10, pensionStartAge: 65 },
      mockAdapters as any,
    );

    expect(result.best?.productName).toBe("보증형");
    expect(result.best?.monthlyPension).toBe(621688);
  });

  it("모든 상품 실패 시 빈 comparisons + errors", async () => {
    mockKdbForward
      .mockRejectedValueOnce(new Error("에러1"))
      .mockRejectedValueOnce(new Error("에러2"));

    const result = await compareInsurers(
      { gender: "m", age: 42, premium: 50, paymentPeriod: 10, pensionStartAge: 65 },
      mockAdapters as any,
    );

    expect(result.comparisons).toHaveLength(0);
    // kdb 2 reject + imlife 1 reject = 3 errors
    expect(result.errors).toHaveLength(3);
    expect(result.best).toBeUndefined();
  });
});
