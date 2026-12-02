import { describe, it, expect } from "vitest";
import { KDBAdapter } from "./kdb.js";
import type { CalculatePensionInput } from "../pension-types.js";

const adapter = new KDBAdapter();

function makeInput(overrides: Partial<CalculatePensionInput> = {}): CalculatePensionInput {
  return {
    insurer: "kdb",
    direction: "forward",
    gender: "m",
    paymentPeriod: 10,
    pensionStartAge: 65,
    premium: 50,
    productType: "variable",
    insuranceAge: 42,
    ...overrides,
  };
}

describe("KDBAdapter", () => {
  describe("calculateForward — 변액연금", () => {
    it("42세 남 50만원 10년 65세 → 월지급 603,285원 (약관 V03 대조)", async () => {
      const result = await adapter.calculateForward(makeInput());
      expect(result.insurer).toBe("kdb");
      expect(result.direction).toBe("forward");
      expect(result.monthlyPremium).toBe(500000);
      expect(result.totalPremium).toBe(60000000);
      expect(result.pensionBase).toBe(133975000);
      // 기본지급률 65-69남 5.10% × (1 + 장기유지 20-24년 5%)  [약관 V03]
      expect(result.yearlyPension).toBe(7174361);
      expect(result.monthlyPension).toBe(603285);
    });

    it("42세 여 50만원 10년 65세", async () => {
      const result = await adapter.calculateForward(makeInput({ gender: "w" }));
      expect(result.monthlyPremium).toBe(500000);
      expect(result.totalPremium).toBe(60000000);
      // 여성 기본지급률 4.85% (남성 5.10%보다 낮음)
      expect(result.yearlyPension).toBeLessThan(7174361);
      expect(result.monthlyPension).toBeLessThan(603285);
    });

    it("거치기간 20년 이하 분기 (30세 남 50만원 10년 55세, 거치=15년)", async () => {
      const result = await adapter.calculateForward(
        makeInput({ insuranceAge: 30, pensionStartAge: 55 }),
      );
      expect(result.monthlyPremium).toBe(500000);
      expect(result.totalPremium).toBe(60000000);
      // 거치기간 25년 > 20 → else 분기 사용되지 않음. 55-30=25 > 20이므로 else 분기
      expect(result.pensionBase).toBeGreaterThan(0);
    });
  });

  describe("calculateForward — 보증형", () => {
    it("42세 남 50만원 10년 65세 → 월지급 472,365원 (약관 V01 대조)", async () => {
      const result = await adapter.calculateForward(
        makeInput({ productType: "guarantee" }),
      );
      expect(result.monthlyPremium).toBe(500000);
      expect(result.totalPremium).toBe(60000000);
      expect(result.pensionBase).toBe(132175000);
      // 기본지급률 65-69남 4.25% × (1 + 장기유지 20-24년 0%)  [약관 V01]
      expect(result.yearlyPension).toBe(5617438);
      expect(result.monthlyPension).toBe(472365);
    });
  });

  describe("성별 표기 정규화", () => {
    it.each(["M", "m", "1"])("남성 표기 %s 는 월지급 603,285원", async (g) => {
      const r = await adapter.calculateForward(makeInput({ gender: g }));
      expect(r.monthlyPension).toBe(603285);
    });
    it.each(["W", "w", "F", "f", "2"])("여성 표기 %s 는 0원이 아니고 남성보다 낮다", async (g) => {
      const r = await adapter.calculateForward(makeInput({ gender: g }));
      expect(r.monthlyPension).toBeGreaterThan(0);
      expect(r.monthlyPension).toBeLessThan(603285);
    });
    it("원 단위 보험료·대문자 성별·productCode 입력(40세 30만원 10년 65세)도 연금액이 0이 아니다", async () => {
      const r = await adapter.calculateForward({
        insurer: "kdb", direction: "forward", gender: "M", paymentPeriod: 10,
        premium: 300000, productCode: "variable", insuranceAge: 40, pensionStartAge: 65,
      });
      expect(r.pensionBase).toBe(84705000);
      expect(r.yearlyPension).toBe(4751951);
      expect(r.monthlyPension).toBe(399587);
    });
    it("알 수 없는 성별은 에러", async () => {
      await expect(adapter.calculateForward(makeInput({ gender: "x" }))).rejects.toThrow("성별");
    });
    it("역산도 대문자 성별을 받아들인다", async () => {
      const r = await adapter.calculateReverse(makeInput({ gender: "M", desiredMonthlyPension: 603285 }));
      expect(r.monthlyPension).toBe(603285);
    });
  });

  describe("유효성 검증", () => {
    it("가입나이 범위 초과 시 에러 (변액: 15~60)", async () => {
      await expect(
        adapter.calculateForward(makeInput({ insuranceAge: 61 })),
      ).rejects.toThrow();
    });

    it("가입나이 범위 초과 시 에러 (보증형: 15~70)", async () => {
      await expect(
        adapter.calculateForward(makeInput({ productType: "guarantee", insuranceAge: 71 })),
      ).rejects.toThrow();
    });

    it("보험료 범위 초과 시 에러 (10만~1억5천만)", async () => {
      await expect(
        adapter.calculateForward(makeInput({ premium: 9 })),
      ).rejects.toThrow();
    });

    it("연금개시나이 범위 초과 시 에러 (55~80)", async () => {
      await expect(
        adapter.calculateForward(makeInput({ pensionStartAge: 54 })),
      ).rejects.toThrow();
    });

    it("최소거치기간 미달 시 에러", async () => {
      // 나이42 + 납입20 + 최소거치5 = 67 > 연금개시65
      await expect(
        adapter.calculateForward(makeInput({ paymentPeriod: 20, pensionStartAge: 65 })),
      ).rejects.toThrow();
    });
  });

  describe("calculateReverse — 변액연금", () => {
    it("42세 남 희망60만원 10년 65세 → 월보험료 근사 589,428원 이하", async () => {
      const result = await adapter.calculateReverse!({
        insurer: "kdb",
        direction: "reverse",
        gender: "m",
        paymentPeriod: 10,
        pensionStartAge: 65,
        productType: "variable",
        insuranceAge: 42,
        desiredMonthlyPension: 600000,
      });
      expect(result.insurer).toBe("kdb");
      expect(result.direction).toBe("reverse");
      expect(result.monthlyPremium).toBeGreaterThan(0);
      // 희망 월연금액에 근사한 결과
      expect(result.monthlyPension).toBeCloseTo(600000, -5);
      expect(result.premiumBeforeDiscount).toBe(result.monthlyPremium);
      expect(result.discountAmount).toBe(0);
      expect(result.premiumAfterDiscount).toBe(result.monthlyPremium);
    });

    it("30세 여 희망100만원 변액 10년 65세", async () => {
      const result = await adapter.calculateReverse!({
        insurer: "kdb",
        direction: "reverse",
        gender: "w",
        paymentPeriod: 10,
        pensionStartAge: 65,
        productType: "variable",
        insuranceAge: 30,
        desiredMonthlyPension: 1000000,
      });
      expect(result.monthlyPension).toBeCloseTo(1000000, -5);
      expect(result.monthlyPremium).toBeGreaterThan(0);
    });

    it("desiredMonthlyPension 없으면 에러", async () => {
      await expect(
        adapter.calculateReverse!({
          insurer: "kdb",
          direction: "reverse",
          gender: "m",
          paymentPeriod: 10,
          pensionStartAge: 65,
          productType: "variable",
          insuranceAge: 42,
        }),
      ).rejects.toThrow("desiredMonthlyPension 필수");
    });

    it("insuranceAge 없으면 에러", async () => {
      await expect(
        adapter.calculateReverse!({
          insurer: "kdb",
          direction: "reverse",
          gender: "m",
          paymentPeriod: 10,
          pensionStartAge: 65,
          productType: "variable",
          desiredMonthlyPension: 600000,
        }),
      ).rejects.toThrow("insuranceAge 필수");
    });
  });

  describe("자동 변환", () => {
    it("gender '1' → 'm' 자동 변환", async () => {
      const result = await adapter.calculateForward(makeInput({ gender: "1" }));
      // gender=1 → m으로 변환 후 남성 연금 계산
      expect(result.monthlyPension).toBe(603285);
    });

    it("gender '2' → 'w' 자동 변환", async () => {
      const resultW = await adapter.calculateForward(makeInput({ gender: "w" }));
      const result2 = await adapter.calculateForward(makeInput({ gender: "2" }));
      expect(result2.monthlyPension).toBe(resultW.monthlyPension);
    });

    it("premium 원 단위(>=10000) → 만원 단위 자동 변환", async () => {
      const resultWon = await adapter.calculateForward(makeInput({ premium: 500000 }));
      const resultManwon = await adapter.calculateForward(makeInput({ premium: 50 }));
      expect(resultWon.monthlyPremium).toBe(500000);
      expect(resultWon.monthlyPension).toBe(resultManwon.monthlyPension);
    });

    it("birthDate → insuranceAge 자동 변환 (insuranceAge 없을 때)", async () => {
      // birthDate로부터 42세 정도 계산되도록 설정
      const today = new Date();
      const birthYear = today.getFullYear() - 42;
      const birthDate = `${birthYear}0101`;
      const result = await adapter.calculateForward(
        makeInput({ insuranceAge: undefined, birthDate }),
      );
      expect(result.monthlyPremium).toBe(500000);
      expect(result.monthlyPension).toBeGreaterThan(0);
    });

    it("productCode로 productType 자동 매핑 (variable)", async () => {
      const result = await adapter.calculateForward(
        makeInput({ productType: undefined, productCode: "variable" }),
      );
      expect(result.productName).toContain("변액연금");
    });

    it("productCode로 productType 자동 매핑 (guarantee)", async () => {
      const result = await adapter.calculateForward(
        makeInput({ productType: undefined, productCode: "guarantee" }),
      );
      expect(result.productName).toContain("보증형");
    });
  });

  describe("유효성 검증 — 보증형 나이 초과", () => {
    it("보증형 71세 → 에러 (ageMax=70)", async () => {
      await expect(
        adapter.calculateForward(makeInput({ productType: "guarantee", insuranceAge: 71 })),
      ).rejects.toThrow("70세");
    });
  });

  describe("getProducts", () => {
    it("2개 상품 반환 (변액 + 보증형)", () => {
      const products = adapter.getProducts();
      expect(products.insurer).toBe("kdb");
      expect(products.products).toHaveLength(2);
      expect(products.products[0].code).toBe("variable");
      expect(products.products[1].code).toBe("guarantee");
    });
  });
});
