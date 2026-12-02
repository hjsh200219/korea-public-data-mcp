/**
 * Skill: pension_calculator — 보험사 연금계산기 (iM라이프·KDB생명·IBK연금보험)
 *
 *   - products   상품 목록·가입 조건 (보험나이·보험료·납입기간·연금개시나이 범위)
 *   - calculate  한 상품 계산 — 정방향(보험료→연금액) 또는 역방향(희망연금액→보험료)
 *   - compare    같은 조건으로 3사 가능 상품을 모두 계산해 순위 표
 *
 * 인증키 불필요(보험사 공개 계산기). 결과는 보험사 계산기의 예시 금액이다.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  calculatePension,
  comparePension,
  listPensionProducts,
} from "../../pension-api.js";
import type { Insurer } from "../../pension-types.js";
import { errorResponse, truncate } from "../../shared.js";
import { createDispatcher, registerSkillTool, type SkillResult } from "./_shared.js";

const ACTIONS = ["products", "calculate", "compare"] as const;
const INSURERS = ["imlife", "kdb", "ibk"] as const;

const DISCLAIMER =
  "\n\n※ 보험사 공개 계산기의 예시 금액입니다. 공시이율·펀드 수익률 가정에 따라 달라지며 가입 권유가 아닙니다.";

type PensionParams = {
  action: string;
  insurer?: Insurer;
  direction?: "forward" | "reverse";
  product_code?: string;
  gender?: string;
  birth_date?: string;
  insurance_age?: number;
  age?: number;
  payment_period?: number;
  pension_start_age?: number;
  premium?: number;
  premium_10k?: number;
  desired_monthly_pension?: number;
  guarantee_period?: string;
};

function text(body: string, isError = false): SkillResult {
  return { content: [{ type: "text", text: truncate(body) }], ...(isError ? { isError } : {}) };
}

function missing(params: PensionParams, keys: (keyof PensionParams)[]): string[] {
  return keys.filter((k) => params[k] === undefined || params[k] === "") as string[];
}

async function handleProducts(p: PensionParams): Promise<SkillResult> {
  return text(JSON.stringify({ insurers: listPensionProducts(p.insurer) }, null, 2));
}

async function handleCalculate(p: PensionParams): Promise<SkillResult> {
  const lack = missing(p, ["insurer", "gender", "payment_period", "pension_start_age"]);
  if (lack.length > 0) return text(`[pension_calculator] calculate 필수값 누락: ${lack.join(", ")}`, true);
  try {
    const result = await calculatePension({
      insurer: p.insurer as Insurer,
      direction: p.direction ?? "forward",
      gender: p.gender as string,
      paymentPeriod: p.payment_period as number,
      pensionStartAge: p.pension_start_age as number,
      premium: p.premium,
      desiredMonthlyPension: p.desired_monthly_pension,
      productCode: p.product_code,
      birthDate: p.birth_date,
      insuranceAge: p.insurance_age,
      joinAge: p.insurance_age,
      guaranteePeriod: p.guarantee_period,
    });
    return text(JSON.stringify(result, null, 2) + DISCLAIMER);
  } catch (err) {
    return errorResponse("연금 계산", err);
  }
}

async function handleCompare(p: PensionParams): Promise<SkillResult> {
  const lack = missing(p, ["gender", "age", "premium_10k", "payment_period", "pension_start_age"]);
  if (lack.length > 0) return text(`[pension_calculator] compare 필수값 누락: ${lack.join(", ")}`, true);
  try {
    const result = await comparePension({
      gender: p.gender as string,
      age: p.age as number,
      premium: p.premium_10k as number,
      paymentPeriod: p.payment_period as number,
      pensionStartAge: p.pension_start_age as number,
    });
    return text(result.summary + DISCLAIMER);
  } catch (err) {
    return errorResponse("연금 비교", err);
  }
}

export function createPensionCalculatorHandler() {
  return createDispatcher<PensionParams>("pension_calculator", {
    products: handleProducts,
    calculate: handleCalculate,
    compare: handleCompare,
  });
}

export function registerPensionCalculator(server: McpServer): void {
  const handler = createPensionCalculatorHandler();

  registerSkillTool(server, {
    name: "pension_calculator",
    title: "Pension Insurance Calculator / 연금보험 계산기",
    description:
      "Simulate pension amounts with insurers' public calculators (iM Life, KDB Life, IBK Pension) — product list, single calculation (premium→pension or desired pension→premium), and 3-insurer comparison. No API key. / 보험사 공개 연금계산기(iM라이프·KDB생명·IBK연금보험)로 연금액을 계산합니다 — 상품 목록, 정방향(보험료→연금액)·역방향(희망연금액→보험료) 계산, 3사 비교.",
    inputSchema: {
      action: z.enum(ACTIONS).describe(
        "products=상품 목록·가입 조건 | calculate=한 상품 연금 계산 | compare=같은 조건 3사 비교 순위",
      ),
      insurer: z.enum(INSURERS).optional().describe("[products/calculate] 보험사 imlife=iM라이프 | kdb=KDB생명 | ibk=IBK연금보험"),
      direction: z.enum(["forward", "reverse"]).optional().describe("[calculate] forward=보험료→연금액(기본) | reverse=희망 월연금액→보험료"),
      product_code: z.string().optional().describe("[calculate] 상품코드 (products 결과의 code)"),
      gender: z.string().optional().describe("[calculate/compare] 성별 M/F (또는 1/2)"),
      birth_date: z.string().optional().describe("[calculate] 생년월일 YYYYMMDD (iM라이프·IBK 필수)"),
      insurance_age: z.number().int().optional().describe("[calculate] 보험나이 (KDB 필수, 생년월일 대신)"),
      age: z.number().int().optional().describe("[compare] 보험나이"),
      payment_period: z.number().int().optional().describe("[calculate/compare] 납입기간(년)"),
      pension_start_age: z.number().int().optional().describe("[calculate/compare] 연금개시나이(세)"),
      premium: z.number().optional().describe("[calculate] 월 보험료(원)"),
      premium_10k: z.number().optional().describe("[compare] 월 보험료(만원 단위)"),
      desired_monthly_pension: z.number().optional().describe("[calculate reverse] 희망 월연금액(원)"),
      guarantee_period: z.string().optional().describe("[calculate] 보증기간 (상품별, 선택)"),
    },
    callback: async (params) => handler(params as PensionParams),
  });
}
