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
    expect(result.monthlyPension).toBe(420929);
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

  it.each([10_000_000, 1_000])("GJ5001 거치형 보험료 %i → 요청과 응답 모두 1천만원", async (premium) => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        ...mockAttributeResponse,
        resultList: { ...mockAttributeResponse.resultList, antyList: [{ ...mockAttributeResponse.resultList.antyList[0], PRDCD: "GJ5001" }] },
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { calcpremdckncdinf: "" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });

    const result = await adapter.calculateForward(makeForwardInput({ productCode: "GJ5001", paymentPeriod: 0, premium }));

    const calcPremCall = mockFetch.mock.calls[2];
    const body = new URLSearchParams(calcPremCall[1].body);
    const dwNtprd = JSON.parse(body.get("dw_Ntprd")!);

    expect(dwNtprd[0].PYCYC).toBe("9");
    expect(dwNtprd[0].PYPD).toBe("0");
    expect(dwNtprd[0].CFINSU_PREM).toBe("10000000");
    expect(result.monthlyPremium).toBe(10_000_000);
    expect(result.totalPremium).toBe(10_000_000);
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

  it("BAS_ANTY_AMT 비어있으면 산출 실패 에러", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { BAS_ANTY_AMT: "", ANTY_STD_AMT: "" } }) });

    await expect(adapter.calculateForward(makeForwardInput())).rejects.toThrow(/산출 실패/);
  });

  it("2000년 이후 출생은 RES_REG_NO 성별코드 3(남)/4(여) — 계산기 페이지 getCustRegNo 와 동일", async () => {
    const run = async (gender: string) => {
      mockFetch.mockReset();
      mockFetch
        .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
        .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
        .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
        .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
        .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });
      await adapter.calculateForward(makeForwardInput({ gender, birthDate: "2001-03-05" }));
      const body = new URLSearchParams(mockFetch.mock.calls[2][1].body);
      return JSON.parse(body.get("dw_Inct_intp")!)[0];
    };
    expect((await run("1")).RES_REG_NO).toBe("0103053000000");
    expect((await run("2")).RES_REG_NO).toBe("0103054000000");
  });

  it.each([["M", "1"], ["W", "2"], ["F", "2"]])("gender %s를 %s로 변환", async (gender, code) => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockSrdrResponse });
    await adapter.calculateForward(makeForwardInput({ gender }));
    const attrBody = new URLSearchParams(mockFetch.mock.calls[0][1].body);
    const body = new URLSearchParams(mockFetch.mock.calls[2][1].body);
    const cust = JSON.parse(body.get("dw_Inct_intp")!)[0];
    expect(attrBody.get("GENDER")).toBe(code);
    expect(cust.GENDER).toBe(code);
    expect(cust.RES_REG_NO).toBe(`800101${code}000000`);
  });

  it("연금액 산출 실패 에러에 서버 RLT_CD·메시지 포함", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockCalcPremResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => mockQttResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { BAS_ANTY_AMT: "", ANTY_STD_AMT: "", RLT_CD: "-2", message: "보험료 계산 오류 발생 []" } }) });
    await expect(adapter.calculateForward(makeForwardInput())).rejects.toThrow(/RLT_CD=-2.*보험료 계산 오류/);
  });

  it("getQttCtrlInf 실패 시 에러", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => mockAttributeResponse })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resultList: { COD: "1" } }) });

    await expect(adapter.calculateForward(makeForwardInput())).rejects.toThrow();
  });
});

it("공개 계산기의 PRO 상품 코드와 가입조건을 노출한다", () => {
  expect(adapter.getProducts().products).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "HO1101", constraints: expect.objectContaining({ ageMax: 30, premiumMin: 100_000 }) }),
    expect.objectContaining({ code: "HQ1101", constraints: expect.objectContaining({ pensionStartAgeMin: 51 }) }),
    expect.objectContaining({ code: "HR1101", constraints: expect.objectContaining({ pensionStartAgeMin: 66, premiumMin: 500_000 }) }),
    {
      code: "HN1001",
      name: "iM세이프 PRO연금보험(무) 2601",
      directions: ["forward", "reverse"],
      constraints: {
        ageMin: 0, ageMax: 68, premiumMin: 200_000, premiumMax: 50_000_000,
        paymentPeriods: [5, 7, 10, 12, 15, 20], pensionStartAgeMin: 50, pensionStartAgeMax: 80,
      },
    },
  ]));
});
