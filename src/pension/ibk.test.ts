import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IBKAdapter } from "./ibk.js";

const adapter = new IBKAdapter();

describe("IBKAdapter", () => {
  describe("getProducts", () => {
    it("현재 판매 상품 3개 반환(하이브리드·변액 2종)", () => {
      const products = adapter.getProducts();
      expect(products.insurer).toBe("ibk");
      expect(products.products.map((p) => p.code)).toEqual([
        "633021DG2",
        "790921DJ2",
        "790821DJ2",
      ]);
    });
  });

  describe("calculateForward — 목 fetch (MSG 응답 형상)", () => {
    // 실제 MSG 응답 형상: 한 응답에 같은 RPS 의 상품별 보험기간 블록이 이어진다.
    const block = (code: string, ages: number[], pkBase: number) =>
      ages
        .map(
          (a, i) =>
            `<input type="hidden" id="PDT_PRDCD" name="PDT_PRDCD" value="${code}" />` +
            `<input type="hidden" id="PDT_TRMINS_PK" name="PDT_TRMINS_PK" value="${pkBase + i}" />` +
            `<input type="hidden" id="PDT_TRMINS" name="PDT_TRMINS" value="${a}" />`,
        )
        .join("\n");
    const msg =
      block("790821DJ2", [50, 60], 1000) + "\n" + block("790921DJ2", [60, 70], 2000);

    let bodies: string[];
    beforeEach(() => {
      bodies = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init?: { body?: string }) => {
          const n = bodies.length;
          bodies.push(String(init?.body ?? ""));
          const text = n === 1 ? msg : "";
          return new Response(text, { status: 200 });
        }),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it("평생보증 변액(790921DJ2)은 보증기간 기본값 999 로 보낸다", async () => {
      await adapter
        .calculateForward({
          insurer: "ibk",
          direction: "forward",
          paymentPeriod: 10,
          premium: 300000,
          birthDate: "19860101",
          gender: "1",
          productCode: "790921DJ2",
          pensionStartAge: 60,
        })
        .catch(() => undefined);
      expect(new URLSearchParams(bodies[2]).get("sAntyGuaPridCod")).toBe("999");
    });

    const base = {
      insurer: "ibk" as const,
      direction: "forward" as const,
      paymentPeriod: 10,
      premium: 300000,
      birthDate: "19860101",
    };

    it("KST 7월 1일 자정부터 STD_YMD와 보험나이에 7월 1일을 적용한다", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-06-30T15:00:00Z"));
      await adapter.calculateForward({
        ...base, gender: "M", productCode: "790921DJ2", pensionStartAge: 60,
      });

      const forms = bodies.slice(1).map((body) => new URLSearchParams(body));
      expect(forms.map((form) => form.get("STD_YMD"))).toEqual(["20260701", "20260701", "20260701"]);
      expect(forms.slice(1).map((form) => form.get("entryage"))).toEqual(["41", "41"]);
    });

    it("성별 대문자 M 도 남성(1)으로 정규화한다", async () => {
      await adapter
        .calculateForward({ ...base, gender: "M", productCode: "790921DJ2", pensionStartAge: 60 })
        .catch(() => undefined);
      expect(new URLSearchParams(bodies[1]).get("GNDR_APPT_COD")).toBe("1");
    });

    it("같은 응답에 상품이 둘이어도 요청 상품 블록의 보험기간 PK 를 쓴다", async () => {
      await adapter
        .calculateForward({ ...base, gender: "1", productCode: "790921DJ2", pensionStartAge: 60 })
        .catch(() => undefined);
      expect(new URLSearchParams(bodies[2]).get("PDT_TRMINS_PK")).toBe("2000");
    });

    it("요청 상품에 없는 연금개시나이는 오류(다른 상품 블록 값을 쓰지 않음)", async () => {
      await expect(
        adapter.calculateForward({
          ...base,
          gender: "1",
          productCode: "790921DJ2",
          pensionStartAge: 50,
        }),
      ).rejects.toThrow("연금개시나이 50세");
    });
  });
});
