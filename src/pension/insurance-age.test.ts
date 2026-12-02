import { describe, it, expect } from "vitest";
import { calculateInsuranceAge } from "./insurance-age.js";

describe("calculateInsuranceAge", () => {
  it("1984-05-05 남, 기준일 2026-04-13 → 42세", () => {
    expect(calculateInsuranceAge("19840505", "20260413")).toBe(42);
  });

  it("1976-11-19, 기준일 2026-04-13 → 49세 (6개월 미만이므로 반올림 없음)", () => {
    expect(calculateInsuranceAge("19761119", "20260413")).toBe(49);
  });

  it("1980-01-01, 기준일 2026-04-13 → 46세 (3개월 경과, 반올림 없음)", () => {
    expect(calculateInsuranceAge("19800101", "20260413")).toBe(46);
  });

  it("1980-10-01, 기준일 2026-04-13 → 46세 (6개월 이상 → +1)", () => {
    expect(calculateInsuranceAge("19801001", "20260413")).toBe(46);
  });

  it("1990-04-01, 기준일 2026-04-13 → 36세 (0개월 12일 → 반올림 없음)", () => {
    expect(calculateInsuranceAge("19900401", "20260413")).toBe(36);
  });

  it("1990-10-14, 기준일 2026-04-13 → 35세 (5개월 29일 → 반올림 없음)", () => {
    // stdMonth(4) < birthMonth(10) → age=35, iMod=4+12-10=6, birthDay(14)>stdDay(13) → iMod=5, 5<6 → no +1
    expect(calculateInsuranceAge("19901014", "20260413")).toBe(35);
  });

  it("1990-10-13, 기준일 2026-04-13 → 36세 (정확히 6개월 → +1)", () => {
    // stdMonth(4) < birthMonth(10) → age=35, iMod=6, birthDay(13)<=stdDay(13) → iMod stays 6, 6>=6 → +1
    expect(calculateInsuranceAge("19901013", "20260413")).toBe(36);
  });
});
