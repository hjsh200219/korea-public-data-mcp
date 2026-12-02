/**
 * 보험사 연금계산기 OpenAPI 경로 정의 (iM라이프·KDB생명·IBK연금보험)
 */

import { apiPath, jsonResponse, param } from "./shared.js";
import type { OpenApiParam, OpenApiPaths } from "./shared.js";

const INSURER = (required: boolean): OpenApiParam =>
  param("insurer", "보험사 imlife=iM라이프 | kdb=KDB생명 | ibk=IBK연금보험", {
    required,
    schema: { type: "string", enum: ["imlife", "kdb", "ibk"] },
  });

const int = (name: string, desc: string, required = false) =>
  param(name, desc, { required, schema: { type: "integer" } });
const text = (name: string, desc: string, required = false) =>
  param(name, desc, { required, schema: { type: "string" } });

export function getPensionPaths(): OpenApiPaths {
  return {
    ...apiPath({
      path: "/api/pension/products",
      operationId: "pensionListProducts",
      summary: "연금보험 상품 목록·가입 조건",
      description: "보험사 공개 연금계산기가 지원하는 상품과 보험나이·보험료·납입기간·연금개시나이 범위를 조회합니다.",
      parameters: [INSURER(false)],
      responses: jsonResponse("보험사별 상품 목록"),
    }),
    ...apiPath({
      path: "/api/pension/calculate",
      operationId: "pensionCalculate",
      summary: "연금액 계산 (정방향·역방향)",
      description: "보험사 계산기로 보험료→연금액(forward) 또는 희망 월연금액→보험료(reverse)를 계산합니다. 예시 금액이며 가입 권유가 아닙니다.",
      parameters: [
        INSURER(true),
        text("direction", "forward(기본) | reverse"),
        text("gender", "성별 M/F", true),
        int("payment_period", "납입기간(년)", true),
        int("pension_start_age", "연금개시나이(세)", true),
        int("premium", "월 보험료(원)"),
        int("desired_monthly_pension", "희망 월연금액(원, reverse)"),
        text("product_code", "상품코드 (products 결과의 code)"),
        text("birth_date", "생년월일 YYYYMMDD (iM라이프·IBK 필수)"),
        int("insurance_age", "보험나이 (KDB 필수)"),
        text("guarantee_period", "보증기간 (상품별, 선택)"),
      ],
      responses: jsonResponse("연금 계산 결과"),
    }),
    ...apiPath({
      path: "/api/pension/compare",
      operationId: "pensionCompare",
      summary: "3사 연금액 비교",
      description: "같은 조건으로 3사 가능 상품을 모두 계산해 월연금액 순위 표(마크다운)를 만듭니다.",
      parameters: [
        text("gender", "성별 M/F", true),
        int("age", "보험나이", true),
        int("premium_10k", "월 보험료(만원 단위)", true),
        int("payment_period", "납입기간(년)", true),
        int("pension_start_age", "연금개시나이(세)", true),
      ],
      responses: jsonResponse("비교 요약·항목·오류"),
    }),
  };
}
