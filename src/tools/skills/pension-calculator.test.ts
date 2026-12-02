import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../pension-api.js", () => ({
  listPensionProducts: vi.fn(),
  calculatePension: vi.fn(),
  comparePension: vi.fn(),
}));

import {
  listPensionProducts,
  calculatePension,
  comparePension,
} from "../../pension-api.js";
import { createPensionCalculatorHandler } from "./pension-calculator.js";

const handler = createPensionCalculatorHandler();

describe("pension_calculator 스킬", () => {
  beforeEach(() => vi.clearAllMocks());

  it("products_보험사전달_목록JSON반환", async () => {
    vi.mocked(listPensionProducts).mockReturnValue([
      { insurer: "kdb", name: "KDB생명보험", products: [] },
    ]);
    const r = await handler({ action: "products", insurer: "kdb" });
    expect(listPensionProducts).toHaveBeenCalledWith("kdb");
    expect(r.isError).toBeFalsy();
    expect(r.content[0].text).toContain("KDB생명보험");
  });

  it("calculate_필수값누락_한글오류", async () => {
    const r = await handler({ action: "calculate", insurer: "kdb" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("gender");
    expect(calculatePension).not.toHaveBeenCalled();
  });

  it("calculate_정상_결과와면책문구반환", async () => {
    vi.mocked(calculatePension).mockResolvedValue({
      insurer: "kdb",
      direction: "forward",
      productName: "(무)더!행복드림 변액연금보험",
      monthlyPension: 412345,
    });
    const r = await handler({
      action: "calculate",
      insurer: "kdb",
      gender: "M",
      payment_period: 10,
      pension_start_age: 65,
      premium: 300000,
      insurance_age: 40,
    });
    expect(calculatePension).toHaveBeenCalledWith(
      expect.objectContaining({
        insurer: "kdb",
        direction: "forward",
        gender: "M",
        paymentPeriod: 10,
        pensionStartAge: 65,
        premium: 300000,
        insuranceAge: 40,
      }),
    );
    expect(r.content[0].text).toContain("412345");
    expect(r.content[0].text).toContain("예시");
  });

  it("calculate_어댑터오류_isError와원문메시지", async () => {
    vi.mocked(calculatePension).mockRejectedValue(new Error("연금개시나이는 55세~80세입니다."));
    const r = await handler({
      action: "calculate",
      insurer: "kdb",
      gender: "M",
      payment_period: 10,
      pension_start_age: 90,
      premium: 300000,
    });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("55세~80세");
  });

  it("compare_필수값누락_한글오류", async () => {
    const r = await handler({ action: "compare", gender: "M" });
    expect(r.isError).toBe(true);
    expect(comparePension).not.toHaveBeenCalled();
  });

  it("compare_정상_요약표반환", async () => {
    vi.mocked(comparePension).mockResolvedValue({
      summary: "| 순위 | 보험사 |",
      comparisons: [],
      errors: [],
    });
    const r = await handler({
      action: "compare",
      gender: "M",
      age: 40,
      premium_10k: 30,
      payment_period: 10,
      pension_start_age: 65,
    });
    expect(comparePension).toHaveBeenCalledWith({
      gender: "M",
      age: 40,
      premium: 30,
      paymentPeriod: 10,
      pensionStartAge: 65,
    });
    expect(r.content[0].text).toContain("| 순위 | 보험사 |");
  });
});
