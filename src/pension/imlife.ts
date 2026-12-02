import { calculateInsuranceAge } from "./insurance-age.js";
import type {
  CalculatePensionInput,
  CalculatePensionOutput,
  InsurerAdapter,
  InsurerProducts,
} from "../pension-types.js";

const BASE_URL = "https://www.imlifeins.co.kr";

// 상품코드 — 2026-07 iM라이프 라인업 개편으로 PRO 3종이 2601→2606판으로 교체됨(코드 1001→1101).
//   forward(getSrdrRfInfo.do)는 PRDCD 직접 사용 → 구코드는 연금액 빈값 반환(死). 신코드로 갱신.
//   그랑에이지(GJ5001)·HighFive(HA4001/HA4002)는 여전히 2601판 유지(코드 불변).
//   reverse(getCalcAnnIns.do)의 prdType(5/6/7/4/8/9)은 상품군 코드라 불변(라이브 검증됨).
//   출처: 라이브 계산기 www.imlifeins.co.kr/www/BC/AnnInsCalc.do 주계약 코드 + getSrdrRfInfo 실응답.
const PRODUCT_TO_PRDTYPE: Record<string, string> = {
  HO1101: "5",
  HQ1101: "6",
  HR1101: "7",
  GJ5001: "4",
  HA4001: "8",
  HA4002: "9",
};

const PRDTYPE_WITH_DISCOUNT = new Set(["8", "9"]);

const PRODUCT_NAMES: Record<string, string> = {
  HO1101: "iM스타트 PRO변액연금보험(무) 2606",
  HQ1101: "iM마스터 PRO변액연금보험(무) 2606",
  HR1101: "iM트래블 PRO변액연금보험(무) 2606",
  GJ5001: "HighFive그랑에이지변액연금보험(무) 2601",
  HA4001: "iM HighFive변액연금보험(무) 2601 적립형",
  HA4002: "iM HighFive변액연금보험(무) 2601 초기집중강화형",
};

const PENSION_ANNUITY_FACTOR = 11.8646575308787;

async function postForm(
  url: string,
  params: Record<string, string>,
): Promise<unknown> {
  const body = new URLSearchParams(params).toString();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`API error: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

function validateReverseInput(input: CalculatePensionInput): void {
  if (!input.productCode || !PRODUCT_TO_PRDTYPE[input.productCode]) {
    throw new Error(`미지원 상품코드: ${input.productCode}`);
  }
  if (!input.desiredMonthlyPension || input.desiredMonthlyPension > 100000000) {
    throw new Error("희망연금액은 1억 이하로 입력가능합니다.");
  }
}

export class ImLifeAdapter implements InsurerAdapter {
  async calculateForward(
    input: CalculatePensionInput,
  ): Promise<CalculatePensionOutput> {
    if (!input.productCode) throw new Error("productCode는 필수입니다.");
    if (!input.birthDate) throw new Error("birthDate는 필수입니다 (YYYYMMDD).");
    if (!input.premium) throw new Error("premium은 필수입니다 (원 단위).");
    // gender 자동 변환: "m"→"1", "w"/"f"→"2"
    if (input.gender === "m") input.gender = "1";
    if (input.gender === "w" || input.gender === "f") input.gender = "2";
    // birthDate 정규화: "1976-11-19" → "19761119"
    input.birthDate = input.birthDate.replace(/-/g, "");
    const productCode = input.productCode;
    const birthDate = input.birthDate;
    const isGJ5001 = productCode === "GJ5001";

    // Step 1 + Step 2: 병렬 호출
    const [attrRes, qttRes] = await Promise.all([
      postForm(`${BASE_URL}/BC/getPdtAttributeInfo.do`, {
        PRDCD: productCode,
        ID: "ajaxCall",
        USER_NM: "홍길동",
        USER_BIRTH: birthDate,
        USER_AGE: "",
        GENDER: input.gender,
      }),
      postForm(`${BASE_URL}/BC/getQttCtrlInf.do`, {
        PRDCD: productCode,
        PRT_SECD: "04",
      }),
    ]) as [{ resultList: Record<string, unknown> }, { resultList: { COD: string } }];

    if (qttRes.resultList.COD !== "0") {
      throw new Error("유효성 검증 실패 (getQttCtrlInf)");
    }

    const attr = attrRes.resultList;
    const antyList = attr.antyList as Record<string, string>[];
    const baseInfo = attr.baseInfo as Record<string, string>;

    const premiumStr = isGJ5001
      ? String(input.premium) + "0000"
      : String(input.premium);

    const dwNtprd = [{
      PRDCD: productCode, GDS_SECD: "1",
      TRMINS: String(input.pensionStartAge), TRMINS_SCTN: "2",
      PYPD: isGJ5001 ? "0" : String(input.paymentPeriod), PYPD_SCTN: "1",
      PYCYC: isGJ5001 ? "9" : "1",
      SMSU: "", CFINSU_PREM: premiumStr, MW_AD_PDT_YN: "0",
      PDT_INQ_SEQNO: "", PREM_CLAPD_SECD: "",
      PRDNM: "기본형",
      YYFRS_CONV: "", YEAR_PYPD: "", YEAR_INS: "", RENW_PR_YMD: "",
      COLCMRT: "", COLCMS: "", CONVPRM: "", LST_ORD: "",
      LSTPYM_YMD: "", LTYM: "", MATYMD: "", MHYPRE: "", OYR_CONV: "",
    }];

    // RES_REG_NO: 13자리 (YYMMDD + 성별 + 000000)
    const regNo = birthDate.substring(2, 8) + input.gender + "000000";
    const custBase = {
      AGE: "", CS_NAM: "홍길동", CSID: "",
      DIAG_CD: "", DRVG_SECD: "00", DTH_BNFC_RTO: "", FUL_AGE: "",
      GENDER: input.gender, HIS_INF: "", HMBD_OBS_COD: "",
      MAIPSN_RLP: "1", OCPT_KND: "12021", PELGRD: "",
      RES_REG_NO: regNo, RFU_CD: "", XCLCLV_YN: "0",
    };
    const custData = [
      { ...custBase, INCT_INTPSCTN: "11" },
      { ...custBase, INCT_INTPSCTN: "21" },
    ];

    const isHA = ["HA4001", "HA4002", "HA4003"].includes(productCode);
    const varMtt = baseInfo.PDT_ATRB_COD === "J"
      ? [{ FDCD: isHA ? "A01301" : "A02301", FUND_INP_RTO: "100" }]
      : "";

    // antyMtt — 배열로 전송 (브라우저와 동일)
    const anty = antyList[0] ?? {};
    const antyMttObj = {
      PRDCD: anty.PRDCD ?? productCode,
      ANTY_DFR_TYP_COD: anty.ANTY_DFR_TYP_COD ?? "21",
      INDTY_CPLTYP_SECD: anty.INDTY_CPLTYP_SECD ?? "1",
      ANTY_GUA_PRID_COD: anty.ANTY_GUA_PRID_COD ?? "0",
      ANTY_CRTN_PRID_COD: anty.ANTY_CRTN_PRID_COD ?? "0",
      ANTY_GI_FORM_COD: anty.ANTY_GI_FORM_COD ?? "0",
      ANTY_GI_PRID_COD: anty.ANTY_GI_PRID_COD ?? "0",
      ANTY_GRICRT_COD: anty.ANTY_GRICRT_COD ?? "0",
      ANTY_DFR_CYCL_COD: "12",
      ERSTA_CNTRL_TYP_GN_MUL_COD: anty.ERSTA_CNTRL_TYP_GN_MUL_COD ?? "0",
      ANTY_RFD_RTO: "100", ANTY_OPYMD: "", ASAG: "",
    };
    const antyMtt = (baseInfo.PDT_ATRB_DTLCD === "2" || baseInfo.PDT_ATRB_COD === "G")
      ? [antyMttObj]
      : "";

    const calcParams: Record<string, string> = {
      sChdAdDcMetdSlcCod: "0",
      sDlfg_Empno: "C0220000",
      sDcMetdSlcCod: "0",
      sOblg_Pym_Mtcnt: "0",
      sPlyno: "",
      sWinsu: "0",
      sBrofcCod: "BG18",
      sCrtn_Dlng_Yn: "0",
      sIndv_Grp: "1",
      sUd_Ymd: "",
      sChdNcse: "",
      sUptSecd: "1",
      sPremClapdSecdChkYn: "0",
      sOageWelDgnCaptRto: "0",
      sChnCod: "B0000005",
      sAntySwtDfrmPrid: "0",
      sTmpPlarYn: "0",
      sUd_Sctn: "10",
      sCol_Plar_Empno: "C0220000",
      sMaiPrdcdPremModYn: "0",
      sMaiPremModYn: "0",
      sPrpm_Numtm: "",
      sAd_Prem: "",
      sAntyOpnAge: "",
      sHqCod: "B0000015",
      sPoymd: "",
      sBzgrpCod: "B0000025",
      PRDCD: productCode,
      dw_Ntprd: JSON.stringify(dwNtprd),
      dw_Inct_intp: JSON.stringify(custData),
      antyMtt: JSON.stringify(antyMtt),
      varMtt: JSON.stringify(varMtt),
    };

    // Step 3: getCalcPrem
    const calcPremRes = (await postForm(
      `${BASE_URL}/BC/getCalcPrem.do`, calcParams,
    )) as { resultList?: Record<string, unknown> };

    let dcAmt = 0;
    let pyprm = input.premium;
    if (calcPremRes.resultList) {
      const premInfo = calcPremRes.resultList.calcpremdckncdinf;
      if (premInfo && premInfo !== "" && Array.isArray(premInfo) && premInfo.length > 0) {
        dcAmt = Number((premInfo[0] as Record<string, string>).DC_AMT) || 0;
        pyprm = Number((premInfo[0] as Record<string, string>).PYPRM) || input.premium;
      }
    }

    const monthlyPremium = pyprm - dcAmt;
    const totalPremium = isGJ5001 ? pyprm : monthlyPremium * input.paymentPeriod * 12;

    // Step 2': 재검증
    const qttRes2 = (await postForm(`${BASE_URL}/BC/getQttCtrlInf.do`, {
      PRDCD: productCode, PRT_SECD: "04",
    })) as { resultList: { COD: string } };

    if (qttRes2.resultList.COD !== "0") {
      throw new Error("재검증 실패");
    }

    // Step 4: getSrdrRfInfo
    const srdrParams = { ...calcParams, sAntyOpnAge: String(input.pensionStartAge) };
    const srdrRes = (await postForm(
      `${BASE_URL}/BC/getSrdrRfInfo.do`, srdrParams,
    )) as { resultList?: { BAS_ANTY_AMT?: string | number; ANTY_STD_AMT?: string | number } };

    const basAntyAmt = Number(srdrRes.resultList?.BAS_ANTY_AMT) || 0;
    // 상품·계산 API 개정 방어: getSrdrRfInfo가 연금액을 비워서 반환하면(BAS_ANTY_AMT 빈값)
    // 0을 그대로 내보내지 않고 명시적으로 실패시킨다(무의미한 0 연금 노출 방지). forward 흐름 갱신 필요 신호.
    if (basAntyAmt <= 0) {
      throw new Error(
        "iM라이프 연금액 산출 실패 (getSrdrRfInfo 응답에 연금액 없음 — 상품·계산 API 개정 추정). 어댑터 forward 흐름 갱신 필요.",
      );
    }
    const yearlyPension = Math.round(basAntyAmt);
    const monthlyPension = Math.round(yearlyPension / PENSION_ANNUITY_FACTOR);

    return {
      insurer: "imlife",
      direction: "forward",
      productName: PRODUCT_NAMES[productCode] ?? productCode,
      monthlyPremium,
      totalPremium,
      pensionBase: Math.round(Number(srdrRes.resultList?.ANTY_STD_AMT) || 0),
      yearlyPension,
      monthlyPension,
    };
  }

  async calculateReverse(
    input: CalculatePensionInput,
  ): Promise<CalculatePensionOutput> {
    // gender 자동 변환: "m"→"1", "w"/"f"→"2"
    if (input.gender === "m") input.gender = "1";
    if (input.gender === "w" || input.gender === "f") input.gender = "2";
    // birthDate 정규화
    if (input.birthDate) input.birthDate = input.birthDate.replace(/-/g, "");

    // joinAge가 없으면 birthDate에서 자동 계산
    if (!input.joinAge && input.birthDate) {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      input.joinAge = calculateInsuranceAge(input.birthDate, today);
    }
    if (!input.joinAge) throw new Error("joinAge 또는 birthDate가 필요합니다.");

    validateReverseInput(input);

    const productCode = input.productCode!;
    const prdType = PRODUCT_TO_PRDTYPE[productCode];

    const response = (await postForm(
      `${BASE_URL}/www/BC/getCalcAnnIns.do`,
      {
        prdType,
        gender: input.gender,
        joinAge: String(input.joinAge),
        payPeriod: String(input.paymentPeriod),
        startPension: String(input.pensionStartAge),
        insPayAmt: String(input.desiredMonthlyPension),
      },
    )) as { cv_1: Array<Record<string, unknown>> };

    const result = response.cv_1?.[0];
    if (!result || result.p_sqlerrm !== "Mission Complete") {
      throw new Error(`계산 실패: ${result?.p_sqlerrm ?? "응답 없음"}`);
    }

    const haljunMon = Number(result.HALJUN_MON) || 0;
    const halAc = Number(result.HAL_AC) || 0;
    const halhuMon = Number(result.HALHU_MON) || 0;
    const totalAmt = Number(result.TOTAL_AMT) || 0;

    const applyDiscount = PRDTYPE_WITH_DISCOUNT.has(prdType);

    const premiumBeforeDiscount = haljunMon;
    const discountAmount = applyDiscount ? halAc : 0;
    const premiumAfterDiscount = applyDiscount
      ? (halhuMon || haljunMon - halAc)
      : haljunMon;
    const totalPremium = applyDiscount
      ? (totalAmt || Math.round(premiumAfterDiscount * input.paymentPeriod * 12))
      : Math.round(premiumAfterDiscount * input.paymentPeriod * 12);

    return {
      insurer: "imlife",
      direction: "reverse",
      productName: PRODUCT_NAMES[productCode] ?? productCode,
      premiumBeforeDiscount,
      discountAmount,
      premiumAfterDiscount,
      totalPremium,
    };
  }

  getProducts(): InsurerProducts {
    return {
      insurer: "imlife",
      name: "iM라이프",
      products: [
        {
          code: "HO1101", name: "iM스타트 PRO변액연금보험(무) 2606",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 0, ageMax: 30, premiumMin: 200000, premiumMax: 50000000, paymentPeriods: [5, 7, 10, 12, 15, 20], pensionStartAgeMin: 35, pensionStartAgeMax: 80 },
        },
        {
          code: "HQ1101", name: "iM마스터 PRO변액연금보험(무) 2606",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 31, ageMax: 50, premiumMin: 200000, premiumMax: 50000000, paymentPeriods: [5, 7, 10, 12, 15, 20], pensionStartAgeMin: 50, pensionStartAgeMax: 80 },
        },
        {
          // ⚠️ 라이브 reverse(getCalcAnnIns.do) 에러 메시지상 트래블 연금개시 하한 = 66세로 관찰됨
          //   (현 pensionStartAgeMin: 55). 정식 미검증이라 미변경 — compare 사전필터에만 영향, 벗어난 조합은
          //   API가 에러 반환→graceful 처리. 확정 시 55→66 조정.
          code: "HR1101", name: "iM트래블 PRO변액연금보험(무) 2606",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 51, ageMax: 70, premiumMin: 200000, premiumMax: 50000000, paymentPeriods: [5, 7], pensionStartAgeMin: 55, pensionStartAgeMax: 85 },
        },
        {
          code: "GJ5001", name: "HighFive그랑에이지변액연금보험(무) 2601 거치형",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 25, ageMax: 84, paymentPeriods: [0], pensionStartAgeMin: 50, pensionStartAgeMax: 85 },
        },
        {
          code: "HA4001", name: "iM HighFive변액연금보험(무) 2601 적립형",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 15, ageMax: 75, paymentPeriods: [5, 7, 10, 12, 15, 20], pensionStartAgeMin: 50, pensionStartAgeMax: 85 },
        },
        {
          code: "HA4002", name: "iM HighFive변액연금보험(무) 2601 초기집중강화형",
          directions: ["forward", "reverse"],
          constraints: { ageMin: 15, ageMax: 60, paymentPeriods: [5, 7, 10, 12, 15, 20], pensionStartAgeMin: 50, pensionStartAgeMax: 70 },
        },
      ],
    };
  }
}
