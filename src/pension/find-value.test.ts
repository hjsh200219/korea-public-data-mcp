import { describe, it, expect } from "vitest";
import { findValue } from "./find-value.js";

const variableSaveData1: Record<string, string> = {
  "3039m": "0", "3039w": "0",
  "4044m": "0", "4044w": "0",
  "4549m": "0", "4549w": "0",
  "5054m": "0", "5054w": "0",
  "5559m": "4.28", "5559w": "4.06",
  "6064m": "4.97", "6064w": "4.76",
  "6569m": "5.45", "6569w": "5.18",
  "7074m": "5.88", "7074w": "5.67",
  "7599m": "5.88", "7599w": "5.67",
};

const variableSaveData2: Record<string, string> = {
  "0019": "0", "2024": "0", "2529": "10",
  "3039": "15", "4054": "25", "5599": "25",
};

const variableSaveData3: Record<string, string> = {
  "0020": "7.0", "2199": "6.0",
};

const saveData4: Record<string, string> = {
  "0099": "2.0",
};

describe("findValue", () => {
  describe("5자리 키 (나이+성별)", () => {
    it("findValue(65, 'm', saveData1) → 5.45", () => {
      expect(findValue(65, "m", variableSaveData1)).toBe(5.45);
    });

    it("findValue(65, 'w', saveData1) → 5.18", () => {
      expect(findValue(65, "w", variableSaveData1)).toBe(5.18);
    });

    it("findValue(55, 'm', saveData1) → 4.28", () => {
      expect(findValue(55, "m", variableSaveData1)).toBe(4.28);
    });

    it("findValue(42, 'm', saveData1) → 0 (40~44 범위)", () => {
      expect(findValue(42, "m", variableSaveData1)).toBe(0);
    });

    it("findValue(75, 'm', saveData1) → 5.88", () => {
      expect(findValue(75, "m", variableSaveData1)).toBe(5.88);
    });
  });

  describe("4자리 키 (나이만, 성별 무관)", () => {
    it("findValue(19, '', saveData3) → 7.0 (0~20년 범위)", () => {
      expect(findValue(19, "", variableSaveData3)).toBe(7.0);
    });

    it("findValue(21, '', saveData3) → 6.0 (21~99년 범위)", () => {
      expect(findValue(21, "", variableSaveData3)).toBe(6.0);
    });

    it("findValue(23, '', saveData2) → 0 (20~24 범위)", () => {
      expect(findValue(23, "", variableSaveData2)).toBe(0);
    });

    it("findValue(30, '', saveData2) → 15 (30~39 범위)", () => {
      expect(findValue(30, "", variableSaveData2)).toBe(15);
    });
  });

  describe("매치 없음", () => {
    it("범위 밖 → 0 반환", () => {
      expect(findValue(100, "m", variableSaveData1)).toBe(0);
    });
  });

  describe("saveData4 (전 연령)", () => {
    it("findValue(65, 'm', saveData4) → 2.0", () => {
      expect(findValue(65, "m", saveData4)).toBe(2.0);
    });

    it("findValue(0, '', saveData4) → 2.0", () => {
      expect(findValue(0, "", saveData4)).toBe(2.0);
    });
  });
});
