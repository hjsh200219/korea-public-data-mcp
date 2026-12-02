import type {
  CalculatePensionInput,
  CalculatePensionOutput,
  InsurerAdapter,
  InsurerProducts,
} from "../pension-types.js";
import { formatYYYYMMDD, toKSTDate } from "../kst-date.js";
import { calculateInsuranceAge } from "./insurance-age.js";
import iconv from "iconv-lite";

const BASE_URL = "https://www.ibki.co.kr";

interface IBKProduct {
  code: string;
  name: string;
  /** 보증기간 기본값(ANTY_GUA_PRID_COD). 종신보증형은 999. */
  defaultGuarantee: string;
}

const PRODUCTS: IBKProduct[] = [
  { code: "633021DG2", name: "(무) IBK 하이브리드 연금저축보험_2601(GA)", defaultGuarantee: "20" },
  { code: "790921DJ2", name: "(무)IBK연금액 평생보증받는 변액연금보험_2611", defaultGuarantee: "999" },
  { code: "790821DJ2", name: "(무)IBK 평생든든 변액연금보험_2604", defaultGuarantee: "20" },
];

/** 변액연금 상품은 상품코드 앞 2자리(RPS_PRDCD)가 79. */
const isVariableCode = (code: string): boolean => code.startsWith("79");

// ── HTTP helpers ─────────────────────────────────────────────────────────────

async function getWithCookies(
  url: string,
  cookies: string,
): Promise<{ setCookies: string[] }> {
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Cookie: cookies,
      Referer: `${BASE_URL}/process/HP_INDYANTY_PDT_LIST`,
    },
    redirect: "follow",
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  return { setCookies };
}

async function postFormRaw(
  url: string,
  body: string,
  cookies: string,
): Promise<{ body: Buffer; setCookies: string[] }> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookies,
      Referer: `${BASE_URL}/process/HP_INDYANTY_PREMCACL_POP`,
    },
    body,
    redirect: "follow",
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const buf = Buffer.from(await res.arrayBuffer());
  return { body: buf, setCookies };
}

function mergeCookies(existing: string, incoming: string[]): string {
  if (!incoming.length) return existing;
  const map = new Map<string, string>();
  for (const pair of existing.split("; ")) {
    const idx = pair.indexOf("=");
    if (idx > 0) map.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
  for (const c of incoming) {
    const raw = c.split(";")[0];
    const idx = raw.indexOf("=");
    if (idx > 0) map.set(raw.slice(0, idx), raw.slice(idx + 1));
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

// ── MSG HTML parsers ──────────────────────────────────────────────────────────

/**
 * PDT_TRMINS_PK를 pensionStartAge와 매칭하여 반환.
 * id 속성 기반 파싱 (기존 로직 유지).
 */
function parsePdtTrimnsPk(html: string, productCode: string, targetAge: number): string | null {
  // 한 응답에 같은 RPS 의 여러 상품(예: 변액 2종) 블록이 이어지므로
  // 직전 PDT_PRDCD 를 따라가며 요청 상품 블록의 값만 대조한다.
  const re =
    /id="(PDT_PRDCD|PDT_TRMINS_PK|PDT_TRMINS)"[^>]*value="([^"]*)"/g;
  let currentCode = "";
  let pk = "";
  for (const m of html.matchAll(re)) {
    if (m[1] === "PDT_PRDCD") currentCode = m[2];
    else if (m[1] === "PDT_TRMINS_PK") pk = m[2];
    else if (currentCode === productCode && m[2] === String(targetAge) && pk) return pk;
  }
  return null;
}

/**
 * MSG HTML의 ibkFrm에서 ANTY DataWindow 배열을 파싱하여
 * productCode 인덱스에 해당하는 단일 레코드를 URL-encoded string으로 반환.
 *
 * KEY 배열에서 productCode와 일치하는 첫 번째 인덱스를 찾고,
 * 각 필드 배열의 해당 인덱스 값을 추출한다.
 */
function parseAntyRecord(html: string, productCode: string): string {
  const fields = [
    "ANTY_DFR_TYP_COD",
    "INDTY_CPLTYP_SECD",
    "ANTY_GUA_PRID_COD",
    "ANTY_CRTN_PRID_COD",
    "ANTY_GI_FORM_COD",
    "ANTY_GI_PRID_COD",
    "ANTY_GRICRT_COD",
    "ANTY_DFR_CYCL_COD",
    "PLU_ANTY_SLC_PSBY_YN",
    "SAL_ORG_CSNUM",
    "KEY",
    "ANTY_RFD_RTO",
    "ANTY_DFR_TYP_COD_Temp",
  ];

  // KEY 배열에서 productCode와 일치하는 모든 인덱스 찾기
  const keyMatch = html.match(new RegExp(`name='KEY'\\s+value='([^']*)'`));
  if (!keyMatch) return "";

  const keys = keyMatch[1].split(",");
  const indices = keys
    .map((k, i) => (k.trim() === productCode ? i : -1))
    .filter((i) => i >= 0);
  if (!indices.length) return "";

  // 각 필드의 값 배열을 미리 파싱
  const fieldArrays: Record<string, string[]> = {};
  for (const field of fields) {
    const re = new RegExp(`name='${field}'\\s+value='([^']*)'`);
    const m = html.match(re);
    if (m) fieldArrays[field] = m[1].split(",");
  }

  // 매칭되는 모든 인덱스에 대해 레코드 생성
  const allParts: string[] = [];
  for (const idx of indices) {
    allParts.push(`PRDCD=${encodeURIComponent(productCode)}`);
    for (const field of fields) {
      const vals = fieldArrays[field];
      if (!vals) continue;
      const val = vals[idx]?.trim() ?? "";
      allParts.push(`${field}=${encodeURIComponent(val)}`);
    }
  }

  return allParts.join("&");
}

/**
 * MSG HTML에서 PYPD 배열을 파싱하여 productCode에 해당하는 항목들을
 * URL-encoded string으로 반환.
 *
 * 각 PYPD 블록은 여러 hidden input으로 구성되어 있으며,
 * PYPD_KEY 값이 productCode인 블록만 추출한다.
 */
function parsePypdRecords(html: string, productCode: string): string {
  // PYPD_KEY가 productCode인 블록들 추출
  // 각 블록 패턴: PYPD_PDT_TRMINS_PK, PYPD_AD_PRDCD, PYPD_TRMINS, PYPD, PYPD_UNT_COD, PYPD_DISPLAY
  // PYPD_KEY는 PYPD_AD_PRDCD와 동일한 값으로 사용
  const parts: string[] = [];

  // 전체 PYPD 블록을 순서대로 파싱
  // 패턴: PYPD_PDT_TRMINS_PK hidden input 등장부터 다음 PYPD_PDT_TRMINS_PK까지가 한 블록
  const blockRe = /PYPD_PDT_TRMINS_PK[\s\S]*?(?=PYPD_PDT_TRMINS_PK|$)/g;
  const allBlocks = [...html.matchAll(blockRe)];

  for (const block of allBlocks) {
    const bHtml = block[0];

    const adPrdcdMatch = bHtml.match(/name="PYPD_AD_PRDCD"[^>]*value="([^"]*)"/);
    if (!adPrdcdMatch || adPrdcdMatch[1] !== productCode) continue;

    const pkMatch = bHtml.match(/name="PYPD_PDT_TRMINS_PK"[^>]*value="([^"]*)"/);
    const trminsMatch = bHtml.match(/name="PYPD_TRMINS"[^>]*value="([^"]*)"/);
    const pypdMatch = bHtml.match(/name="PYPD"[^>]*value="([^"]*)"/);
    const untCodMatch = bHtml.match(/name="PYPD_UNT_COD"[^>]*value="([^"]*)"/);
    const displayMatch = bHtml.match(/name="PYPD_DISPLAY"[^>]*value="([^"]*)"/);

    if (!pkMatch || !trminsMatch || !pypdMatch || !untCodMatch || !displayMatch) continue;

    const record = [
      `PYPD_PDT_TRMINS_PK=${encodeURIComponent(pkMatch[1])}`,
      `PYPD_AD_PRDCD=${encodeURIComponent(adPrdcdMatch[1])}`,
      `PYPD_TRMINS=${encodeURIComponent(trminsMatch[1])}`,
      `PYPD=${encodeURIComponent(pypdMatch[1])}`,
      `PYPD_UNT_COD=${encodeURIComponent(untCodMatch[1])}`,
      `PYPD_DISPLAY=${encodeURIComponent(displayMatch[1])}`,
    ].join("&");

    parts.push(record);
  }

  return parts.join("&");
}

// ── AJAX HTML parsers ─────────────────────────────────────────────────────────

interface AjaxResult {
  entrymoney: string;
  paymoney: string;
  totalPremium: number;
  monthlyPremium: number;
}

function parseAjaxResult(html: string, inputPremium: number, paymentPeriod: number): AjaxResult {
  const totalMatch = html.match(/spSMSU[^"]*moneyForm\("(\d+)"\)/);
  const premMatch = html.match(/spCFINSU_PREM[^"]*moneyForm\("(\d+)"\)/);
  const entryMatch = html.match(/entrymoney\.value\s*=\s*"(\d+)"/);
  const payMoneyMatch = html.match(/paymoney\.value\s*=\s*"(\d+)"/);

  const totalPremium = totalMatch
    ? Number(totalMatch[1])
    : entryMatch
      ? Number(entryMatch[1])
      : inputPremium * paymentPeriod * 12;

  const monthlyPremium = premMatch ? Number(premMatch[1]) : inputPremium;
  const entrymoney = entryMatch ? entryMatch[1] : String(totalPremium);
  const paymoney = payMoneyMatch ? payMoneyMatch[1] : String(inputPremium);

  return { entrymoney, paymoney, totalPremium, monthlyPremium };
}

// ── Variable annuity fund data builder ───────────────────────────────────────

/**
 * Step 2/3 payload의 펀드 편입비율 데이터 구성.
 * 변액연금: 채권형(BBC100) 100%, 나머지 0% (IBK 사이트 기본값).
 * 비변액: ds_VarMttSize=0만 반환.
 */
/**
 * MSG HTML의 fundSelect innerHTML에서 펀드 hidden input을 파싱하여
 * Step 3 payload에 필요한 형태로 반환.
 * 비변액: "ds_VarMttSize=0"
 * 변액: "ds_VarMttSize=36&790821DJ2=790821DJ2&790821DJ2=BBC100&..." + "BBC100=100&choiceCod=BBC100&..."
 */
function parseFundData(msgHtml: string, productCode: string, isVariable: boolean): string {
  if (!isVariable) return "ds_VarMttSize=0";

  // fundSelect innerHTML에서 hidden input 추출
  const fundMatch = msgHtml.match(/fundSelect[^"]*innerHTML\s*=\s*"([^"]*)"/);
  if (!fundMatch) return "ds_VarMttSize=0";

  const fundHtml = fundMatch[1]
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");

  // hidden input의 name=value 쌍 추출
  // 한 응답에 같은 RPS 의 변액 상품 여러 개의 펀드가 이어지므로 요청 상품 항목만 쓰고
  // 펀드 수(ds_VarMttSize)도 요청 상품 기준으로 다시 센다.
  const inputs = [...fundHtml.matchAll(/name='([^']+)'\s+value='([^']*)'/g)].filter(
    (m) => m[1] === productCode,
  );
  const fundCount = inputs.filter((m) => m[2] === productCode).length;
  const parts: string[] = [`ds_VarMttSize=${fundCount}`];
  const fundCodes = new Set<string>();

  for (const m of inputs) {
    const name = m[1];
    const value = m[2];
    parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(value)}`);

    // BBC로 시작하는 펀드코드 수집
    if (value.match(/^BBC[A-Z0-9]+$/)) {
      fundCodes.add(value);
    }
  }

  // 펀드 편입비율 추가: BBC100(채권형)=100, 나머지 빈값
  for (const code of fundCodes) {
    parts.push(`${code}=${code === "BBC100" ? "100" : ""}`);
    parts.push(`choiceCod=${code}`);
  }

  return parts.join("&");
}

// ── END_21N result parser ─────────────────────────────────────────────────────

interface PensionResult {
  yearlyPension: number;
  monthlyPension: number;
}

function extractCellText(tdInnerHtml: string): string {
  return tdInnerHtml.replace(/<[^>]+>/g, "").trim().replace(/,/g, "");
}

/**
 * Step 3 응답 HTML에서 연금액 파싱.
 *
 * 변액연금: "연금액 예상금액 예시" 테이블의 "월 지급액" 행
 *   → cells[1] (투자수익률 2.5% 기준, 열 인덱스 1)
 *
 * 하이브리드: "경과기간별 연금액" 테이블의 0년차 행
 *   → cells[4] (공시이율 기준 연금액)
 */
function parsePensionResult(html: string): PensionResult | null {
  // ── 변액연금 파싱 ──────────────────────────────────────────────────────────
  const varSectionIdx = html.indexOf("연금액 예상금액 예시");
  if (varSectionIdx >= 0) {
    const tableStart = html.indexOf("<table", varSectionIdx);
    const tableEnd = tableStart >= 0 ? html.indexOf("</table>", tableStart) : -1;
    if (tableStart >= 0 && tableEnd >= 0) {
      const tableHtml = html.slice(tableStart, tableEnd + 8);
      const tbodyMatch = tableHtml.match(/<tbody>([\s\S]*?)<\/tbody>/);
      if (tbodyMatch) {
        const rows = [...tbodyMatch[1].matchAll(/<tr[\s\S]*?<\/tr>/g)];
        for (const row of rows) {
          const rowHtml = row[0];
          if (!rowHtml.includes("월 지급액")) continue;
          const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
            extractCellText(m[1]),
          );
          // cells[0] = "월 지급액" 라벨, cells[1] = 첫 번째 수익률 열 값
          if (cells.length >= 2) {
            const monthly = Number(cells[1]);
            if (!isNaN(monthly) && monthly > 0) {
              return {
                yearlyPension: monthly * 12,
                monthlyPension: monthly,
              };
            }
          }
        }
      }
    }
  }

  // ── 하이브리드 파싱 ────────────────────────────────────────────────────────
  const sectionIdx = html.indexOf("경과기간별 연금액");
  if (sectionIdx < 0) return null;

  const tableStart = html.indexOf("<table", sectionIdx);
  if (tableStart < 0) return null;

  const tableEnd = html.indexOf("</table>", tableStart);
  if (tableEnd < 0) return null;

  const tableHtml = html.slice(tableStart, tableEnd + 8);

  const tbodyMatch = tableHtml.match(/<tbody>([\s\S]*?)<\/tbody>/);
  if (!tbodyMatch) return null;

  const rows = [...tbodyMatch[1].matchAll(/<tr[\s\S]*?<\/tr>/g)];

  for (const row of rows) {
    const rowHtml = row[0];
    if (!rowHtml.includes(">0년<")) continue;

    const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      extractCellText(m[1]),
    );

    if (cells.length < 5) continue;

    const yearly = Number(cells[4]);
    if (!isNaN(yearly) && yearly > 0) {
      return {
        yearlyPension: yearly,
        monthlyPension: Math.floor(yearly / 12),
      };
    }
  }

  return null;
}

// ── Adapter ───────────────────────────────────────────────────────────────────

export class IBKAdapter implements InsurerAdapter {
  async calculateForward(input: CalculatePensionInput): Promise<CalculatePensionOutput> {
    // productCode 없으면 기본 상품 (하이브리드 GA)
    if (!input.productCode) input.productCode = "633021DG2";
    const product = PRODUCTS.find((p) => p.code === input.productCode);
    if (!product) throw new Error(`미지원 IBK 상품코드: ${input.productCode}`);
    if (!input.birthDate) throw new Error("birthDate 필수 (YYYYMMDD)");

    // 입력 정규화
    const g = input.gender.toLowerCase();
    if (g === "m") input.gender = "1";
    if (g === "w" || g === "f") input.gender = "2";
    input.birthDate = input.birthDate.replace(/-/g, "");
    // premium 자동 변환: 만원 단위(< 10000)이면 × 10000
    if (input.premium && input.premium < 10000) {
      input.premium = input.premium * 10000;
    }

    const today = formatYYYYMMDD(toKSTDate());
    const insuranceAge = calculateInsuranceAge(input.birthDate, today);
    const regNo = input.birthDate.substring(2, 8) + input.gender;
    const rps = product.code.substring(0, 2);
    const isVariable = isVariableCode(product.code);
    const guarantee = input.guaranteePeriod ?? product.defaultGuarantee;

    // ── Step 0: 세션 생성 (GET) ───────────────────────────────────────────────
    const step0 = await getWithCookies(
      `${BASE_URL}/process/HP_INDYANTY_PREMCACL_POP?bcsrc_seq=${product.code}&page_type=/process/HP_INDYANTY_PDT_LIST&GA_i_YN=Y`,
      "",
    );
    let cookies = mergeCookies("", step0.setCookies);

    // ── Step 1: MSG (상품 옵션 로딩) ──────────────────────────────────────────
    const step1 = await postFormRaw(
      `${BASE_URL}/process/HP_INDYANTY_PREMCACL_MSG`,
      new URLSearchParams({
        _biz_op_code: "IQY",
        CHOICE_PRDCD: product.code,
        RPS_PRDCD: rps,
        bcsrc_seq: rps,
        STD_YMD: today,
        GNDR_APPT_COD: input.gender,
        RES_REG_NO: regNo,
        birth: input.birthDate,
        jname: input.name ?? "홍길동",
        gender: input.gender,
        relation: "1",
        order_site: "Y",
        isPop: "Y",
        initSelProdTyp: "Y",
        pdDiv: "Y",
        qttNwoldKnd: "1",
        sFcrChkYN: "N",
        sPdtChkDate: "20201231",
      }).toString(),
      cookies,
    );
    cookies = mergeCookies(cookies, step1.setCookies);

    const msgHtml = iconv.decode(step1.body, "euc-kr");

    const pdtTrimnsPk = parsePdtTrimnsPk(msgHtml, product.code, input.pensionStartAge);
    if (!pdtTrimnsPk)
      throw new Error(`연금개시나이 ${input.pensionStartAge}세에 해당하는 상품 정보를 찾을 수 없습니다.`);

    const antyRecord = parseAntyRecord(msgHtml, product.code);
    const pypdRecords = parsePypdRecords(msgHtml, product.code);

    // ── Step 2: AJAX (보험료 계산) ────────────────────────────────────────────
    const step2 = await postFormRaw(
      `${BASE_URL}/process/HP_INDYANTY_PREMCACL_AJAX`,
      new URLSearchParams({
        _biz_op_code: "",
        RPS_PRDCD: rps,
        CHOICE_PRDCD: product.code,
        STD_YMD: today,
        GNDR_APPT_COD: input.gender,
        RES_REG_NO: regNo,
        PDT_TRMINS_PK: pdtTrimnsPk,
        policycd: product.code,
        insureterm: `${input.pensionStartAge}-2`,
        payterm: `${input.paymentPeriod}-1`,
        paycycle: "1",
        relation: "1",
        entryage: String(insuranceAge),
        bcsrc_seq: rps,
        _biz_dw_00:
          "PRDCD, ANTY_DFR_TYP_COD, INDTY_CPLTYP_SECD,ANTY_GUA_PRID_COD, ANTY_CRTN_PRID_COD, ANTY_GI_FORM_COD, ANTY_GI_PRID_COD, ANTY_GRICRT_COD, ANTY_DFR_CYCL_COD, PLU_ANTY_SLC_PSBY_YN,SAL_ORG_CSNUM,KEY,ANTY_RFD_RTO",
        order_site: "Y",
        rexPrintViw: "default",
        sDcMetdSlcCod: "0",
        pdcAmtVal: "0",
        pdDiv: "Y",
        antyPdtKncd: "2",
        isPop: "Y",
        varNonCauYN: isVariable ? "Y" : "N",
        varGLWB: isVariable ? "1" : "",
        sFcrChkYN: "N",
        sPdtChkDate: "20201231",
        qttNwoldKnd: "1",
        hdnAntyDfrCd: guarantee,
        hdnAntyDfrNM: `${guarantee}year`,
        sAntyGuaPridCod: guarantee,
        jname: input.name ?? "홍길동",
        birth: input.birthDate,
        gender: input.gender,
        prod_type: product.code,
        insurance_term: pdtTrimnsPk,
        anty_dfr_form: guarantee,
        pay_term: String(input.paymentPeriod),
        pay_period: "1",
        premDcSlc: "0",
        paymoney: String(input.premium),
        premAmt: "",
        initSelProdTyp: "N",
        entrymoney: "",
        ihtPentypVal: "",
        rtoCntVal: "",
        page_type: "/process/HP_INDYANTY_PDT_LIST",
      }).toString() + "&" + parseFundData(msgHtml, product.code, isVariable),
      cookies,
    );
    cookies = mergeCookies(cookies, step2.setCookies);

    const ajaxHtml = step2.body.toString("utf-8");
    const ajaxResult = parseAjaxResult(ajaxHtml, input.premium!, input.paymentPeriod);

    // ── Step 3: END_21N (연금액 결과 페이지) ──────────────────────────────────
    // ANTY/PYPD 배열 파라미터를 raw string으로 조합 (이미 encoded)
    const endBodyParts: string[] = [
      `_biz_op_code=UDQ03`,
      `RPS_PRDCD=${encodeURIComponent(rps)}`,
      `CHOICE_PRDCD=${encodeURIComponent(product.code)}`,
      `STD_YMD=${encodeURIComponent(today)}`,
      `GNDR_APPT_COD=${encodeURIComponent(input.gender)}`,
      `RES_REG_NO=${encodeURIComponent(regNo)}`,
      `PDT_TRMINS_PK=${encodeURIComponent(pdtTrimnsPk)}`,
      `policycd=${encodeURIComponent(product.code)}`,
      `insureterm=${encodeURIComponent(`${input.pensionStartAge}-2`)}`,
      `payterm=${encodeURIComponent(`${input.paymentPeriod}-1`)}`,
      `paycycle=1`,
      `relation=1`,
      `entryage=${encodeURIComponent(String(insuranceAge))}`,
      `bcsrc_seq=${encodeURIComponent(rps)}`,
      `order_site=Y`,
      `rexPrintViw=default`,
      `sDcMetdSlcCod=0`,
      `pdcAmtVal=0`,
      `pdDiv=Y`,
      `antyPdtKncd=2`,
      `isPop=Y`,
      `varNonCauYN=${isVariable ? "Y" : "N"}`,
      `varGLWB=${isVariable ? "1" : ""}`,
      `sFcrChkYN=N`,
      `sPdtChkDate=20201231`,
      `qttNwoldKnd=1`,
      `hdnAntyDfrCd=${encodeURIComponent(guarantee)}`,
      `hdnAntyDfrNM=${encodeURIComponent(`${guarantee}year`)}`,
      `sAntyGuaPridCod=${encodeURIComponent(guarantee)}`,
      `jname=${encodeURIComponent(input.name ?? "홍길동")}`,
      `birth=${encodeURIComponent(input.birthDate)}`,
      `gender=${encodeURIComponent(input.gender)}`,
      `prod_type_prv=1`,
      `sInsAge=${encodeURIComponent(String(insuranceAge))}`,
      `prod_type=${encodeURIComponent(product.code)}`,
      `insurance_term=${encodeURIComponent(pdtTrimnsPk)}`,
      `anty_dfr_form=${encodeURIComponent(guarantee)}`,
      `pay_term=${encodeURIComponent(pdtTrimnsPk)}`,
      `pay_period=1`,
      `txt_insurance_term=${encodeURIComponent(`${input.pensionStartAge}세`)}`,
      `txt_pay_term=${encodeURIComponent(`${input.paymentPeriod}년`)}`,
      `premDcSlc=0`,
      `paymoney=${encodeURIComponent(ajaxResult.paymoney)}`,
      `premAmt=`,
      `initSelProdTyp=N`,
      `entrymoney=-999`,
      `ihtPentypVal=`,
      `rtoCntVal=0`,
      `GLWB_YN=`,
      `_biz_dw_00=${encodeURIComponent("PRDCD, ANTY_DFR_TYP_COD, INDTY_CPLTYP_SECD,ANTY_GUA_PRID_COD, ANTY_CRTN_PRID_COD, ANTY_GI_FORM_COD, ANTY_GI_PRID_COD, ANTY_GRICRT_COD, ANTY_DFR_CYCL_COD, PLU_ANTY_SLC_PSBY_YN,SAL_ORG_CSNUM,KEY,ANTY_RFD_RTO")}`,
      `page_type=${encodeURIComponent("/process/HP_INDYANTY_PDT_LIST")}`,
      `livgDfrChk=noGoldLivgChk`,
      `ptilRto=0`,
      `crtnIht=0`,
      `livgDfrCycl=-1`,
      `goldAnty=-1`,
    ];

    // ANTY 레코드 추가
    if (antyRecord) endBodyParts.push(antyRecord);

    // PYPD 레코드 추가
    if (pypdRecords) endBodyParts.push(pypdRecords);

    // 펀드 편입비율 데이터 (변액연금 필수)
    endBodyParts.push(parseFundData(msgHtml, product.code, isVariable));

    const endBody = endBodyParts.join("&");

    const step3 = await postFormRaw(
      `${BASE_URL}/process/HP_INDYANTY_PREMCACL_END_21N`,
      endBody,
      cookies,
    );

    const endHtml = iconv.decode(step3.body, "euc-kr");
    const pensionResult = parsePensionResult(endHtml);

    return {
      insurer: "ibk",
      direction: "forward",
      productName: product.name,
      monthlyPremium: ajaxResult.monthlyPremium,
      totalPremium: ajaxResult.totalPremium,
      yearlyPension: pensionResult?.yearlyPension,
      monthlyPension: pensionResult?.monthlyPension,
    };
  }

  async calculateReverse(input: CalculatePensionInput): Promise<CalculatePensionOutput> {
    if (!input.desiredMonthlyPension) throw new Error("desiredMonthlyPension 필수");

    // forward 1회 호출로 기준점 잡기
    const baseResult = await this.calculateForward({ ...input, premium: 300000 });

    const baseMonthly = baseResult.monthlyPension;
    let bestPremium = 300000;
    let bestResult = baseResult;

    if (baseMonthly && baseMonthly > 0) {
      // 단순 비례: 희망 월연금 / 기준 월연금 * 기준 보험료
      const estimatedPremium = Math.round(
        (input.desiredMonthlyPension / baseMonthly) * 300000 / 10000,
      ) * 10000;

      // 범위 클램핑
      bestPremium = Math.max(200000, Math.min(5000000, estimatedPremium));
      bestResult = await this.calculateForward({ ...input, premium: bestPremium });
    }

    return {
      insurer: "ibk",
      direction: "reverse",
      productName: bestResult.productName,
      monthlyPremium: bestPremium,
      totalPremium: bestResult.totalPremium,
      yearlyPension: bestResult.yearlyPension,
      monthlyPension: bestResult.monthlyPension,
      premiumBeforeDiscount: bestPremium,
      discountAmount: 0,
      premiumAfterDiscount: bestPremium,
    };
  }

  getProducts(): InsurerProducts {
    return {
      insurer: "ibk",
      name: "IBK연금보험",
      products: [
        {
          code: "633021DG2",
          name: "(무) IBK 하이브리드 연금저축보험_2601(GA)",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15,
            ageMax: 75,
            premiumMin: 200000,
            premiumMax: 5000000,
            paymentPeriods: [5, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18],
            pensionStartAgeMin: 56,
            pensionStartAgeMax: 85,
          },
        },
        {
          code: "790921DJ2",
          name: "(무)IBK연금액 평생보증받는 변액연금보험_2611",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15,
            ageMax: 70,
            premiumMin: 200000,
            premiumMax: 5000000,
            paymentPeriods: [5, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18],
            pensionStartAgeMin: 53,
            pensionStartAgeMax: 80,
          },
        },
        {
          code: "790821DJ2",
          name: "(무)IBK 평생든든 변액연금보험_2604",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15,
            ageMax: 70,
            premiumMin: 200000,
            premiumMax: 5000000,
            paymentPeriods: [5, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18],
            pensionStartAgeMin: 46,
            pensionStartAgeMax: 80,
          },
        },
      ],
    };
  }
}
