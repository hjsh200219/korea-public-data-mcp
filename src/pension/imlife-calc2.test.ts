import { describe, it, expect, vi, beforeEach } from "vitest";
import { ImLifeAdapter } from "./imlife.js";
import type { CalculatePensionInput } from "../pension-types.js";

// Mock fetch
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

const adapter = new ImLifeAdapter();

function makeReverseInput(overrides: Partial<CalculatePensionInput> = {}): CalculatePensionInput {
  return {
    insurer: "imlife",
    direction: "reverse",
    gender: "1",
    paymentPeriod: 10,
    pensionStartAge: 65,
    productCode: "HQ1101",
    joinAge: 40,
    desiredMonthlyPension: 1000000,
    ...overrides,
  };
}

describe("ImLifeAdapter.calculateReverse (계산기 2)", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("HQ1101 남 40세 10년 65세 희망100만원 → HALJUN_MON 700000", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cv_1: [{
          p_sqlerrm: "Mission Complete",
          HALJUN_MON: 700000,
          HAL_AC: null,
          HALHU_MON: null,
          TOTAL_AMT: null,
        }],
      }),
    });

    const result = await adapter.calculateReverse!(makeReverseInput({ gender: "M" }));

    expect(result.insurer).toBe("imlife");
    expect(result.direction).toBe("reverse");
    expect(result.premiumBeforeDiscount).toBe(700000);
    expect(result.discountAmount).toBe(0); // prdType 6 → 할인 0 처리
    expect(result.premiumAfterDiscount).toBe(700000);
    expect(result.totalPremium).toBe(84000000); // 700000 × 10 × 12

    // fetch 호출 검증
    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("https://www.imlifeins.co.kr/www/BC/getCalcAnnIns.do");
    expect(options.method).toBe("POST");
    expect(options.body).toContain("prdType=6");
    expect(options.body).toContain("gender=1");
    expect(options.body).toContain("joinAge=40");
    expect(options.body).toContain("payPeriod=10");
    expect(options.body).toContain("startPension=65");
    expect(options.body).toContain("insPayAmt=1000000");
  });

  it("productCode → prdType 매핑 확인", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cv_1: [{ p_sqlerrm: "Mission Complete", HALJUN_MON: 500000, HAL_AC: null, HALHU_MON: null, TOTAL_AMT: null }],
      }),
    });

    await adapter.calculateReverse!(makeReverseInput({ productCode: "HN1001", joinAge: 0 }));
    expect(mockFetch.mock.calls[0][1].body).toContain("prdType=10");
    expect(mockFetch.mock.calls[0][1].body).toContain("joinAge=0");
  });

  it("거치형 역방향의 총납입보험료는 서버의 일시납 보험료를 사용", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cv_1: [{ p_sqlerrm: "Mission Complete", HALJUN_MON: 124074850, TOTAL_AMT: 124074850 }],
      }),
    });

    const result = await adapter.calculateReverse(makeReverseInput({ productCode: "GJ5001", paymentPeriod: 0 }));
    expect(result.premiumAfterDiscount).toBe(124074850);
    expect(result.totalPremium).toBe(124074850);
  });

  it("prdType 8 (HA4001) — 할인 적용", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cv_1: [{
          p_sqlerrm: "Mission Complete",
          HALJUN_MON: 800000,
          HAL_AC: 50000,
          HALHU_MON: 750000,
          TOTAL_AMT: 90000000,
        }],
      }),
    });

    const result = await adapter.calculateReverse!(
      makeReverseInput({ productCode: "HA4001" }),
    );
    expect(result.premiumBeforeDiscount).toBe(800000);
    expect(result.discountAmount).toBe(50000);
    expect(result.premiumAfterDiscount).toBe(750000);
    expect(result.totalPremium).toBe(90000000);
  });

  it("API 실패 시 에러 throw", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        cv_1: [{ p_sqlerrm: "Error occurred" }],
      }),
    });

    await expect(
      adapter.calculateReverse!(makeReverseInput()),
    ).rejects.toThrow();
  });

  it("네트워크 에러 시 에러 throw", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network error"));

    await expect(
      adapter.calculateReverse!(makeReverseInput()),
    ).rejects.toThrow("Network error");
  });

  it("유효성 검증 — 희망연금액 1억 초과 시 에러", async () => {
    await expect(
      adapter.calculateReverse!(makeReverseInput({ desiredMonthlyPension: 100000001 })),
    ).rejects.toThrow();
  });
});
