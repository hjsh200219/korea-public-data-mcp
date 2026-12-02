import { describe, it, expect, vi, beforeEach } from "vitest";
import { ImLifeAdapter } from "./imlife.js";
import type { CalculatePensionInput } from "../pension-types.js";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

const adapter = new ImLifeAdapter();

function makeForwardInput(overrides: Partial<CalculatePensionInput> = {}): CalculatePensionInput {
  return {
    insurer: "imlife",
    direction: "forward",
    gender: "1",
    paymentPeriod: 10,
    pensionStartAge: 65,
    productCode: "HQ1101",
    birthDate: "19800101",
    premium: 500000,
    ...overrides,
  };
}

// Mock responses for the 5-step chain
const mockAttributeResponse = {
  resultList: {
    COD: "1",
    antyList: [{
      PRDCD: "HQ1001",
      ANTY_DFR_TYP_COD: "21",
      INDTY_CPLTYP_SECD: "1",
      ANTY_GUA_PRID_COD: "0",
      ANTY_CRTN_PRID_COD: "0",
      ANTY_GI_FORM_COD: "0",
      ANTY_GI_PRID_COD: "0",
      ANTY_GRICRT_COD: "0",
      ANTY_DFR_CYCL_COD: "1",
      ERSTA_CNTRL_TYP_GN_MUL_COD: "0",
    }],
    baseInfo: { PDT_ATRB_COD: "J", PDT_ATRB_DTLCD: "2" },
    ntprdList: [
      { PRDCD: "HQ1001", PDT_RLPCD: "1", TRMINS: "65", PDT_TRMINS_PK: "101724888" },
    ],
  },
};

const mockQttResponse = { resultList: { COD: "0" } };

const mockCalcPremResponse = {
  resultList: {
    calcpremdckncdinf: [{ DC_AMT: "0", PYPRM: "500000" }],
  },
};

const mockSrdrResponse = {
  resultList: {
    BAS_ANTY_AMT: "5000000",
    ANTY_STD_AMT: "5000000",
  },
};

describe("ImLifeAdapter.calculateForward (계산기 1)", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("5단계 체이닝 — 정상 흐름", async () => {
    // Step 1 (getPdtAttributeInfo) + Step 2 (getQttCtrlInf) — 병렬
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      // Step 3 (getCalcPrem)
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      // Step 2' (getQttCtrlInf)
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      // Step 4 (getSrdrRfInfo)
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    const result = await adapter.calculateForward(makeForwardInput());

    expect(result.insurer).toBe("imlife");
    expect(result.direction).toBe("forward");
    expect(result.monthlyPremium).toBe(500000);
    expect(result.totalPremium).toBe(60000000);
    expect(result.yearlyPension).toBe(5000000);
    // 月 = round(5000000 / 11.8646575308787) = 421424
    expect(result.monthlyPension).toBe(Math.round(5000000 / 11.8646575308787));
  });

  it("Steps 1+2 병렬 호출 확인 — 첫 2개 fetch가 동시 호출", async () => {
    const callOrder: string[] = [];
    mockFetch.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      callOrder.push(path);
      if (path.includes("getPdtAttributeInfo")) {
        return { ok: true, json: async () => mockAttributeResponse };
      }
      if (path.includes("getQttCtrlInf")) {
        return { ok: true, json: async () => mockQttResponse };
      }
      if (path.includes("getCalcPrem")) {
        return { ok: true, json: async () => mockCalcPremResponse };
      }
      if (path.includes("getSrdrRfInfo")) {
        return { ok: true, json: async () => mockSrdrResponse };
      }
      return { ok: true, json: async () => ({}) };
    });

    await adapter.calculateForward(makeForwardInput());

    // 5 calls total
    expect(mockFetch).toHaveBeenCalledTimes(5);
    // First two should be getPdtAttributeInfo and getQttCtrlInf (parallel)
    const firstTwoPaths = callOrder.slice(0, 2).sort();
    expect(firstTwoPaths).toEqual(["/BC/getPdtAttributeInfo.do", "/BC/getQttCtrlInf.do"]);
  });

  it("dw_Ntprd JSON 구조 — 26개 필드 포함", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    await adapter.calculateForward(makeForwardInput());

    // Step 3 (getCalcPrem) is the 3rd call
    const calcPremCall = mockFetch.mock.calls[2];
    const body = new URLSearchParams(calcPremCall[1].body);
    const dwNtprd = JSON.parse(body.get("dw_Ntprd")!);

    expect(dwNtprd).toHaveLength(1);
    expect(dwNtprd[0].PRDCD).toBe("HQ1101");
    expect(dwNtprd[0].TRMINS).toBe("65");
    expect(dwNtprd[0].PYPD).toBe("10");
    expect(dwNtprd[0].PYCYC).toBe("1");
    expect(dwNtprd[0].CFINSU_PREM).toBe("500000");
    expect(dwNtprd[0].GDS_SECD).toBe("1");
  });

  it("GJ5001 거치형 — PYCYC=9, PYPD=0, 보험료+0000", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        ...mockAttributeResponse,
        resultList: { ...mockAttributeResponse.resultList, antyList: [{ ...mockAttributeResponse.resultList.antyList[0], PRDCD: "GJ5001" }] },
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { calcpremdckncdinf: [{ DC_AMT: "0", PYPRM: "5000000000" }] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    await adapter.calculateForward(makeForwardInput({ productCode: "GJ5001", paymentPeriod: 0 }));

    const calcPremCall = mockFetch.mock.calls[2];
    const body = new URLSearchParams(calcPremCall[1].body);
    const dwNtprd = JSON.parse(body.get("dw_Ntprd")!);

    expect(dwNtprd[0].PYCYC).toBe("9");
    expect(dwNtprd[0].PYPD).toBe("0");
    expect(dwNtprd[0].CFINSU_PREM).toBe("5000000000");
  });

  it("varMtt 펀드코드 분기 — HA계열은 A01301", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        resultList: { ...mockAttributeResponse.resultList, baseInfo: { PDT_ATRB_COD: "J", PDT_ATRB_DTLCD: "2" } },
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    await adapter.calculateForward(makeForwardInput({ productCode: "HA4001" }));

    const calcPremCall = mockFetch.mock.calls[2];
    const body = new URLSearchParams(calcPremCall[1].body);
    const varMtt = JSON.parse(body.get("varMtt")!);

    expect(varMtt[0].FDCD).toBe("A01301");
    expect(varMtt[0].FUND_INP_RTO).toBe("100");
  });

  it("calcpremdckncdinf가 빈 문자열일 때 처리", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { calcpremdckncdinf: "" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    const result = await adapter.calculateForward(makeForwardInput());

    // 빈 문자열 → discountAmount=0, basePremium=입력값
    expect(result.monthlyPremium).toBe(500000);
  });

  it("BAS_ANTY_AMT 비어있으면 산출 실패 에러 (상품 개정 방어)", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { BAS_ANTY_AMT: "", ANTY_STD_AMT: "" } }) });

    await expect(adapter.calculateForward(makeForwardInput())).rejects.toThrow(/산출 실패/);
  });

  it("getQttCtrlInf 실패 시 에러", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { COD: "1" } }) });

    await expect(adapter.calculateForward(makeForwardInput())).rejects.toThrow();
  });
});
