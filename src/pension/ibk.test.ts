import { describe, it, expect, vi, beforeEach } from "vitest";
import { IBKAdapter } from "./ibk.js";

const adapter = new IBKAdapter();

describe("IBKAdapter", () => {
  describe("getProducts", () => {
    it("2개 상품 반환", () => {
      const products = adapter.getProducts();
      expect(products.insurer).toBe("ibk");
      expect(products.products).toHaveLength(2);
      expect(products.products[0].code).toBe("633021DG2");
      expect(products.products[1].code).toBe("790721DJ2");
    });
  });

  describe("calculateForward — 하이브리드 (integration)", () => {
    it("42세 남 30만원 10년 65세 보증20년 → 총납입액 반환", async () => {
      const result = await adapter.calculateForward({
        insurer: "ibk",
        direction: "forward",
        productCode: "633021DG2",
        name: "홍길동",
        birthDate: "19840505",
        gender: "1",
        paymentPeriod: 10,
        pensionStartAge: 65,
        premium: 300000,
        guaranteePeriod: "20",
      });

      expect(result.insurer).toBe("ibk");
      expect(result.monthlyPremium).toBe(300000);
      expect(result.totalPremium).toBe(36000000);
    }, 30000);
  });
});
