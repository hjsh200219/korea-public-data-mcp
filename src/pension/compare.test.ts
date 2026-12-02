import { afterEach, describe, it, expect, vi } from "vitest";
import { compareInsurers } from "./compare.js";
import type { CompareInput } from "./compare.js";
import type { InsurerAdapter, CalculatePensionOutput, InsurerProducts } from "../pension-types.js";
import { IBKAdapter } from "./ibk.js";
import { calculateInsuranceAge } from "./insurance-age.js";

function makeOutput(overrides: Partial<CalculatePensionOutput> = {}): CalculatePensionOutput {
  return {
    insurer: "kdb",
    direction: "forward",
    productName: "테스트 상품",
    monthlyPremium: 500000,
    totalPremium: 60000000,
    yearlyPension: 7200000,
    monthlyPension: 600000,
    ...overrides,
  };
}

function makeKdbAdapter(pension: number | undefined = 600000): InsurerAdapter {
  return {
    calculateForward: vi.fn().mockResolvedValue(
      makeOutput({ insurer: "kdb", monthlyPension: pension }),
    ),
    getProducts: vi.fn().mockReturnValue({
      insurer: "kdb",
      name: "KDB생명",
      products: [
        {
          code: "variable",
          name: "(무)더!행복드림 변액연금보험",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15,
            ageMax: 60,
            premiumMin: 100000,
            premiumMax: 150000000,
            paymentPeriods: [5, 7, 10, 12, 15, 20],
            pensionStartAgeMin: 55,
            pensionStartAgeMax: 80,
          },
        },
      ],
    } as InsurerProducts),
  };
}

function makeImlifeAdapter(pension: number = 700000): InsurerAdapter {
  return {
    calculateForward: vi.fn().mockResolvedValue(
      makeOutput({ insurer: "imlife", productName: "iM상품", monthlyPension: pension }),
    ),
    calculateReverse: vi.fn().mockResolvedValue({
      insurer: "imlife",
      direction: "reverse",
      productName: "iM상품",
      premiumAfterDiscount: 450000,
      totalPremium: 54000000,
    }),
    getProducts: vi.fn().mockReturnValue({
      insurer: "imlife",
      name: "iM라이프",
      products: [
        {
          code: "HQ1001",
          name: "iM마스터 PRO변액연금보험(무) 2601",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 31,
            ageMax: 50,
            premiumMin: 200000,
            premiumMax: 50000000,
            paymentPeriods: [5, 7, 10, 12, 15, 20],
            pensionStartAgeMin: 50,
            pensionStartAgeMax: 80,
          },
        },
      ],
    } as InsurerProducts),
  };
}

const baseInput: CompareInput = {
  gender: "m",
  age: 40,
  premium: 50,
  paymentPeriod: 10,
  pensionStartAge: 65,
};

describe("compareInsurers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["2025-12-31T15:00:00Z", "20260101", "19860101"],
    ["2026-06-30T00:00:00Z", "20260630", "19860630"],
    ["2026-06-30T15:00:00Z", "20260701", "19860701"],
    ["2026-12-02T00:00:00Z", "20261202", "19861202"],
    ["2024-02-28T15:00:00Z", "20240229", "19840228"],
  ])("KST 기준일 %s → %s에 iM·IBK 보험나이 40세 유지", async (instant, stdYmd, expectedBirthDate) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instant));
    const imlife = makeImlifeAdapter();
    const ibk = new IBKAdapter();
    const ibkForward = vi.spyOn(ibk, "calculateForward").mockResolvedValue(makeOutput({ insurer: "ibk" }));

    await compareInsurers(baseInput, { imlife, ibk });

    for (const forward of [vi.mocked(imlife.calculateForward), ibkForward]) {
      expect(forward).toHaveBeenCalled();
      for (const [input] of forward.mock.calls) {
        expect(calculateInsuranceAge(input.birthDate!, stdYmd)).toBe(baseInput.age);
        expect(input.birthDate).toBe(expectedBirthDate);
      }
    }
  });

  it("KDB 단일 어댑터 — 기본 비교 반환", async () => {
    const result = await compareInsurers(baseInput, { kdb: makeKdbAdapter() });
    expect(result.comparisons).toHaveLength(1);
    expect(result.comparisons[0].insurer).toBe("kdb");
    expect(result.comparisons[0].monthlyPension).toBe(600000);
    expect(result.best?.monthlyPension).toBe(600000);
    expect(result.errors).toHaveLength(0);
    expect(result.summary).toContain("연금 상품 비교 결과");
  });

  it.each([
    ["M", "남성"],
    ["m", "남성"],
    ["1", "남성"],
    ["W", "여성"],
    ["F", "여성"],
    ["f", "여성"],
    ["2", "여성"],
  ])("성별 %s 입력의 비교 조건에 %s 표시", async (gender, label) => {
    const result = await compareInsurers({ ...baseInput, gender }, { kdb: makeKdbAdapter() });
    expect(result.summary).toContain(`**조건:** 40세 ${label},`);
  });

  it("알 수 없는 성별은 상품 조회 전에 거부", async () => {
    const adapter = makeKdbAdapter();
    await expect(compareInsurers({ ...baseInput, gender: "x" }, { kdb: adapter })).rejects.toThrow("성별");
    expect(adapter.getProducts).not.toHaveBeenCalled();
  });

  it("어댑터 오류 시 errors 배열에 포함, comparisons는 빈 배열", async () => {
    const failAdapter: InsurerAdapter = {
      calculateForward: vi.fn().mockRejectedValue(new Error("API 오류")),
      getProducts: vi.fn().mockReturnValue({
        insurer: "kdb",
        name: "KDB생명",
        products: [
          {
            code: "variable",
            name: "변액연금",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 60, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };

    const result = await compareInsurers(baseInput, { kdb: failAdapter });
    expect(result.comparisons).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].error).toBe("API 오류");
    expect(result.best).toBeUndefined();
  });

  it("연금액 없는 상품은 하단 배치 (monthlyPension=undefined)", async () => {
    const noPensionAdapter: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "kdb", monthlyPension: undefined, yearlyPension: undefined }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "kdb",
        name: "KDB생명",
        products: [
          {
            code: "variable",
            name: "변액연금",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 60, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };
    const withPensionAdapter = makeKdbAdapter(500000);
    // Two separate insurers: one with pension, one without
    const noPensionAdapter2: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "ibk", productName: "IBK상품", monthlyPension: undefined }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "ibk",
        name: "IBK연금",
        products: [
          {
            code: "633021DG2",
            name: "IBK상품",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 75, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 85,
            },
          },
        ],
      } as InsurerProducts),
    };

    const result = await compareInsurers(baseInput, {
      kdb: withPensionAdapter,
      ibk: noPensionAdapter2,
    });

    // 연금액 있는 상품이 먼저 와야 함
    expect(result.comparisons[0].monthlyPension).toBeDefined();
    expect(result.comparisons[result.comparisons.length - 1].monthlyPension).toBeUndefined();
    expect(result.summary.split("\n").at(-1)).toBe("> **결과:** 테스트 상품 — 월 **500,000원** 수령");
  });

  it("best가 monthlyPension null이면 undefined", async () => {
    const adapter: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "kdb", monthlyPension: undefined }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "kdb",
        name: "KDB생명",
        products: [
          {
            code: "variable",
            name: "변액연금",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 60, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };

    const result = await compareInsurers(baseInput, { kdb: adapter });
    expect(result.best).toBeUndefined();
  });

  it("summary에 '산출 불가' 포함 — monthlyPension 없는 항목", async () => {
    const adapter: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "kdb", monthlyPension: undefined }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "kdb",
        name: "KDB생명",
        products: [
          {
            code: "variable",
            name: "변액연금",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 60, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };

    const result = await compareInsurers(baseInput, { kdb: adapter });
    expect(result.summary).toContain("산출 불가");
  });

  it("나이 범위 필터링 — ageMax 초과 상품은 제외", async () => {
    const adapter = makeKdbAdapter(600000);
    // age=65이므로 kdb variable (ageMax=60) 제외됨
    const result = await compareInsurers({ ...baseInput, age: 65 }, { kdb: adapter });
    expect(result.comparisons).toHaveLength(0);
  });

  it("pensionStartAge 필터링 — pensionStartAgeMin 미달 제외", async () => {
    const adapter = makeKdbAdapter();
    // pensionStartAge=50 < pensionStartAgeMin=55
    const result = await compareInsurers({ ...baseInput, pensionStartAge: 50 }, { kdb: adapter });
    expect(result.comparisons).toHaveLength(0);
  });

  it("paymentPeriod 필터링 — 지원 안 되는 납입기간 제외", async () => {
    const adapter = makeKdbAdapter();
    // paymentPeriod=3 은 KDB [5,7,10,...] 에 없음
    const result = await compareInsurers({ ...baseInput, paymentPeriod: 3 }, { kdb: adapter });
    expect(result.comparisons).toHaveLength(0);
  });

  it("forward 방향 없는 상품 제외", async () => {
    const adapter: InsurerAdapter = {
      calculateForward: vi.fn(),
      getProducts: vi.fn().mockReturnValue({
        insurer: "kdb",
        name: "KDB생명",
        products: [
          {
            code: "variable",
            name: "변액연금",
            directions: ["reverse"],  // forward 없음
            constraints: {
              ageMin: 15, ageMax: 60, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };
    const result = await compareInsurers(baseInput, { kdb: adapter });
    expect(result.comparisons).toHaveLength(0);
    expect(adapter.calculateForward).not.toHaveBeenCalled();
  });

  it("iM라이프 어댑터 — forward(정방향)로 계산·reverse 미호출", async () => {
    const adapter = makeImlifeAdapter();
    const result = await compareInsurers(baseInput, { imlife: adapter });

    // 정방향/역방향 혼용 제거: iM라이프도 forward로 통일(보험료 되비추기 없음)
    expect(adapter.calculateForward).toHaveBeenCalled();
    expect(adapter.calculateReverse).not.toHaveBeenCalled();
    expect(result.comparisons).toHaveLength(1);
    // forward 결과 연금액 그대로
    expect(result.comparisons[0].monthlyPension).toBe(700000);
  });

  it("forward 연금액 0 → 산출 불가(undefined)로 표기 (iM라이프 상품 개정 대비)", async () => {
    // 상품 개정으로 forward API가 연금액 0을 반환하는 상황 — 0을 그대로 보여주지 않고 산출 불가 처리
    const adapter = makeImlifeAdapter(0);
    const result = await compareInsurers(baseInput, { imlife: adapter });

    expect(result.comparisons).toHaveLength(1);
    expect(result.comparisons[0].monthlyPension).toBeUndefined();
    expect(result.summary).toContain("산출 불가");
  });

  it("여러 어댑터 — 월연금액 내림차순 정렬", async () => {
    const kdb = makeKdbAdapter(500000);
    const imlife = makeImlifeAdapter(700000);

    // Make imlife not have reverse so it goes through forward path
    const imlifeForwardOnly: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "imlife", productName: "iM상품", monthlyPension: 700000 }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "imlife",
        name: "iM라이프",
        products: [
          {
            code: "HQ1001",
            name: "iM마스터 PRO",
            directions: ["forward"],
            constraints: {
              ageMin: 31, ageMax: 50, paymentPeriods: [10],
              pensionStartAgeMin: 50, pensionStartAgeMax: 80,
            },
          },
        ],
      } as InsurerProducts),
    };

    const result = await compareInsurers(baseInput, { kdb, imlife: imlifeForwardOnly });
    expect(result.comparisons).toHaveLength(2);
    // 높은 연금이 먼저
    expect(result.comparisons[0].monthlyPension).toBeGreaterThanOrEqual(
      result.comparisons[1].monthlyPension!,
    );
    expect(result.best?.insurer).toBe("imlife");
  });

  it("단일 결과 → summary에 '결과:' 포함", async () => {
    const result = await compareInsurers(baseInput, { kdb: makeKdbAdapter() });
    expect(result.summary).toContain("결과:");
  });

  it("여러 결과 → 높은 월연금과 격차를 중립적으로 표시하고 순위를 숫자로 표기", async () => {
    const kdb = makeKdbAdapter(500000);
    const ibkAdapter: InsurerAdapter = {
      calculateForward: vi.fn().mockResolvedValue(
        makeOutput({ insurer: "ibk", productName: "IBK상품", monthlyPension: 400000 }),
      ),
      getProducts: vi.fn().mockReturnValue({
        insurer: "ibk",
        name: "IBK연금",
        products: [
          {
            code: "633021DG2",
            name: "IBK상품",
            directions: ["forward"],
            constraints: {
              ageMin: 15, ageMax: 75, paymentPeriods: [10],
              pensionStartAgeMin: 55, pensionStartAgeMax: 85,
            },
          },
        ],
      } as InsurerProducts),
    };
    const imlife = makeImlifeAdapter(0);
    const result = await compareInsurers(baseInput, { kdb, ibk: ibkAdapter, imlife });
    const rows = result.summary.split("\n").filter((line) => /^\| \d+ \|/.test(line));
    expect(rows.map((row) => row.split("|")[1].trim())).toEqual(["1", "2", "3"]);
    expect(result.summary.split("\n").at(-1)).toBe(
      "> 이 조건에서 월연금이 가장 큰 상품: 테스트 상품 — 월 500,000원 (가장 작은 상품과 월 100,000원 차이)",
    );
  });

  it("상품이 아예 없으면 '조건에 맞는 상품이 없습니다' 메시지", async () => {
    const result = await compareInsurers(baseInput, {});
    expect(result.summary).toContain("조건에 맞는 상품이 없습니다");
    expect(result.comparisons).toHaveLength(0);
  });

  it("gender=1 → summary에 '남성' 표시", async () => {
    const result = await compareInsurers({ ...baseInput, gender: "1" }, { kdb: makeKdbAdapter() });
    expect(result.summary).toContain("남성");
  });

  it("gender=w → summary에 '여성' 표시", async () => {
    const result = await compareInsurers({ ...baseInput, gender: "w" }, {});
    expect(result.summary).toContain("여성");
  });
});
