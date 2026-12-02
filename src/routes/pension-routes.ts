/**
 * 보험사 연금계산기 REST API 라우트 (/pension/*) — 인증키 불필요
 */

import type { Router, Response } from "express";
import { handle } from "./route-helpers.js";
import { calculatePension, comparePension, listPensionProducts } from "../pension-api.js";
import type { Insurer } from "../pension-types.js";

type Query = Record<string, unknown>;

const num = (v: unknown) => (v === undefined || v === "" ? undefined : Number(v));
const str = (v: unknown) => (v === undefined || v === "" ? undefined : String(v));

function missing(q: Query, keys: string[]): string[] {
  return keys.filter((k) => q[k] === undefined || q[k] === "");
}

function rejectMissing(res: Response, q: Query, keys: string[]): boolean {
  const lack = missing(q, keys);
  if (lack.length === 0) return false;
  res.status(400).json({ error: `필수 파라미터 누락: ${lack.join(", ")}` });
  return true;
}

export function registerPensionRoutes(router: Router): void {
  router.get("/pension/products", handle(async (req) => {
    return { insurers: listPensionProducts(str(req.query.insurer) as Insurer | undefined) };
  }));

  router.get("/pension/calculate", (req, res, next) => {
    const q = req.query as Query;
    if (rejectMissing(res, q, ["insurer", "gender", "payment_period", "pension_start_age"])) return;
    const age = num(q.insurance_age);
    return handle(async () => calculatePension({
      insurer: String(q.insurer) as Insurer,
      direction: q.direction === "reverse" ? "reverse" : "forward",
      gender: String(q.gender),
      paymentPeriod: Number(q.payment_period),
      pensionStartAge: Number(q.pension_start_age),
      premium: num(q.premium),
      desiredMonthlyPension: num(q.desired_monthly_pension),
      productCode: str(q.product_code),
      birthDate: str(q.birth_date),
      insuranceAge: age,
      joinAge: age,
      guaranteePeriod: str(q.guarantee_period),
    }))(req, res).catch(next);
  });

  router.get("/pension/compare", (req, res, next) => {
    const q = req.query as Query;
    if (rejectMissing(res, q, ["gender", "age", "premium_10k", "payment_period", "pension_start_age"])) return;
    return handle(async () => comparePension({
      gender: String(q.gender),
      age: Number(q.age),
      premium: Number(q.premium_10k),
      paymentPeriod: Number(q.payment_period),
      pensionStartAge: Number(q.pension_start_age),
    }))(req, res).catch(next);
  });
}
