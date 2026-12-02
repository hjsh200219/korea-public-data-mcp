import { formatYYYYMMDD, toKSTDate } from "../kst-date.js";
import type { InsurerAdapter } from "../pension-types.js";
import { normalizeGender } from "./kdb.js";

export interface CompareInput {
  gender: string;
  age: number;
  premium: number;
  paymentPeriod: number;
  pensionStartAge: number;
}

interface ComparisonItem {
  insurer: string;
  productName: string;
  monthlyPremium?: number;
  totalPremium?: number;
  pensionBase?: number;
  yearlyPension?: number;
  monthlyPension?: number;
}

interface CompareError {
  insurer: string;
  product: string;
  error: string;
}

export interface CompareResult {
  summary: string;
  comparisons: ComparisonItem[];
  errors: CompareError[];
  best?: ComparisonItem;
}

export async function compareInsurers(
  input: CompareInput,
  adapters: Record<string, InsurerAdapter>,
): Promise<CompareResult> {
  const genderLabel = normalizeGender(input.gender) === "m" ? "남성" : "여성";
  const comparisons: ComparisonItem[] = [];
  const errors: CompareError[] = [];

  const promises: Promise<void>[] = [];

  // KST 기준일에서 보험나이만큼 연도를 빼고, 2월 29일은 28일로 맞춘다.
  const stdYmd = formatYYYYMMDD(toKSTDate());
  const birthYear = Number(stdYmd.slice(0, 4)) - input.age;
  const monthDay = stdYmd.slice(4);
  const birthDate = `${birthYear}${monthDay === "0229" ? "0228" : monthDay}`;

  for (const [key, adapter] of Object.entries(adapters)) {
    const products = adapter.getProducts();
    for (const product of products.products) {
      if (!product.directions.includes("forward")) continue;

      // 제약조건 사전 필터링
      const c = product.constraints;
      if (c.ageMin !== undefined && input.age < c.ageMin) continue;
      if (c.ageMax !== undefined && input.age > c.ageMax) continue;
      if (c.pensionStartAgeMin !== undefined && input.pensionStartAge < c.pensionStartAgeMin) continue;
      if (c.pensionStartAgeMax !== undefined && input.pensionStartAge > c.pensionStartAgeMax) continue;
      if (c.paymentPeriods && !c.paymentPeriods.includes(input.paymentPeriod)) continue;

      const isKdb = key === "kdb";

      const promise = (async () => {
        // KDB: forward (클라이언트 계산)
        if (isKdb) {
          const result = await adapter.calculateForward({
            insurer: products.insurer,
            direction: "forward",
            gender: input.gender,
            paymentPeriod: input.paymentPeriod,
            pensionStartAge: input.pensionStartAge,
            premium: input.premium,
            productCode: product.code,
            productType: product.code,
            insuranceAge: input.age,
          });
          comparisons.push({
            insurer: key,
            productName: result.productName,
            monthlyPremium: result.monthlyPremium,
            totalPremium: result.totalPremium,
            pensionBase: result.pensionBase,
            yearlyPension: result.yearlyPension,
            monthlyPension: result.monthlyPension,
          });
          return;
        }

        // iM라이프·IBK 등: 전부 forward(정방향) — 동일 조건 apples-to-apples 비교.
        // (구버전은 iM라이프만 reverse로 우회해 "입력 보험료"를 연금액 열에 되비추어 비교를 왜곡했음.
        //  reverse 우회 제거 → 정방향/역방향 혼용으로 인한 순위 왜곡 방지.)
        const isIbkVariable = product.code === "790921DJ2";
        const result = await adapter.calculateForward({
          insurer: products.insurer,
          direction: "forward",
          gender: input.gender,
          paymentPeriod: input.paymentPeriod,
          pensionStartAge: input.pensionStartAge,
          premium: input.premium * 10000,
          productCode: product.code,
          productType: product.code,
          birthDate,
          joinAge: input.age,
          name: "비교조회",
          guaranteePeriod: isIbkVariable ? "999" : "20",
        });
        // 정방향이 연금액을 못 낸 경우(예: iM라이프 상품 개정으로 API가 0 반환) → 산출 불가로 표기(오도 방지).
        const monthlyPension = result.monthlyPension || undefined;
        comparisons.push({
          insurer: key,
          productName: result.productName,
          monthlyPremium: result.monthlyPremium,
          totalPremium: result.totalPremium,
          pensionBase: result.pensionBase || undefined,
          yearlyPension: monthlyPension ? result.yearlyPension : undefined,
          monthlyPension,
        });
      })().catch((err: Error) => {
        errors.push({
          insurer: key,
          product: product.name,
          error: err.message,
        });
      });

      promises.push(promise);
    }
  }

  await Promise.all(promises);

  // 연금액 있는 상품 우선, 그 안에서 월지급액 내림차순
  comparisons.sort((a, b) => {
    const aHas = a.monthlyPension != null ? 1 : 0;
    const bHas = b.monthlyPension != null ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    return (b.monthlyPension ?? 0) - (a.monthlyPension ?? 0);
  });

  const best = comparisons.find(c => c.monthlyPension != null);
  const summary = formatSummary(input, genderLabel, comparisons, best);

  return { summary, comparisons, errors, best };
}

function fmt(n: number | undefined): string {
  if (n === undefined) return "-";
  return n.toLocaleString("ko-KR");
}

function formatSummary(
  input: CompareInput,
  genderLabel: string,
  comparisons: ComparisonItem[],
  best?: ComparisonItem,
): string {
  const lines: string[] = [];

  lines.push(`## 연금 상품 비교 결과`);
  lines.push(``);
  lines.push(`**조건:** ${input.age}세 ${genderLabel}, 월 ${fmt(input.premium)}만원, ${input.paymentPeriod}년 납입, ${input.pensionStartAge}세 연금 개시`);
  lines.push(``);

  if (comparisons.length === 0) {
    lines.push(`> 조건에 맞는 상품이 없습니다.`);
    return lines.join("\n");
  }

  lines.push(`| 순위 | 보험사 | 상품명 | 월납보험료 | 총납입액 | 연금기준금액 | **月연금액** |`);
  lines.push(`|:----:|:------:|:------:|----------:|--------:|------------:|------------:|`);

  for (let i = 0; i < comparisons.length; i++) {
    const c = comparisons[i];
    const rank = i + 1;
    const insLabel = c.insurer === "kdb" ? "KDB생명" : c.insurer === "imlife" ? "iM라이프" : "IBK연금";
    const pensionCell = c.monthlyPension != null
      ? `**${fmt(c.monthlyPension)}원**`
      : "산출 불가";
    const baseCell = c.pensionBase != null ? `${fmt(c.pensionBase)}원` : "-";
    lines.push(
      `| ${rank} | ${insLabel} | ${c.productName} | ${fmt(c.monthlyPremium)}원 | ${fmt(c.totalPremium)}원 | ${baseCell} | ${pensionCell} |`,
    );
  }

  lines.push(``);

  const monthlyAmounts = comparisons.map((c) => c.monthlyPension).filter((amount) => amount != null);
  if (best?.monthlyPension != null && monthlyAmounts.length > 1) {
    const diff = best.monthlyPension - monthlyAmounts[monthlyAmounts.length - 1];
    lines.push(`> 이 조건에서 월연금이 가장 큰 상품: ${best.productName} — 월 ${fmt(best.monthlyPension)}원 (가장 작은 상품과 월 ${fmt(diff)}원 차이)`);
  } else if (best) {
    lines.push(`> **결과:** ${best.productName} — 월 **${fmt(best.monthlyPension)}원** 수령`);
  }

  return lines.join("\n");
}
