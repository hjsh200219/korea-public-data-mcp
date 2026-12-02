import { findValue } from "./find-value.js";
import { calculateInsuranceAge } from "./insurance-age.js";

/** "1976-11-19" or "19761119" → "19761119" */
function normalizeBirthDate(bd: string): string {
  return bd.replace(/-/g, "");
}
import type {
  CalculatePensionInput,
  CalculatePensionOutput,
  InsurerAdapter,
  InsurerProducts,
} from "../pension-types.js";

interface SaveDataSet {
  saveData1: Record<string, string>; // 평생연금 지급률(연금개시나이×성별)
  saveData2: Record<string, string>; // 장기유지가산율(거치기간)
  saveData3: Record<string, string>; // 평생연금기준금액이율(연단리·경과기간)
  saveData4: Record<string, string>; // 월연금 환산율
}

// 요율 출처(2026-07 약관 대조 완료): saveData1(기본지급률)·saveData2(장기유지가산율)·saveData3(연단리 이율)은
//   KDB 공시 약관과 대조·교정함 — 변액형 (무)더!행복드림 변액연금보험 약관 V03(2025-06-30) "마.기본지급률/
//   바.장기유지 가산율", 보증형 (무)더!행복플러스 연금보험(보증형) 약관 V01(2025-02-01) 동일 조항.
//   실지급률 = 기본지급률 × (1 + 장기유지 가산율 [+ 투자실적 가산율]). 본 계산은 최저보증(연금기준금액) 기준이라
//   변액형 투자실적 가산율(60%↓:0 / 60~90%:15 / 90%↑:30)=0 적용 → 축 생략은 의도된 설계(보증형은 축 없음).
//   ⚠️ saveData4(월연금 환산율 2.0%)는 대외 비공개 '산출방법서'에만 존재 → 미검증(잔여 리스크). 요율 개정 시 약관 재대조.
const VARIABLE_DATA: SaveDataSet = {
  saveData1: {
    "3039m": "0", "3039w": "0", "4044m": "0", "4044w": "0",
    "4549m": "0", "4549w": "0", "5054m": "0", "5054w": "0",
    "5559m": "4.00", "5559w": "3.80", "6064m": "4.65", "6064w": "4.45",
    "6569m": "5.10", "6569w": "4.85", "7074m": "5.50", "7074w": "5.30",
    "7599m": "5.50", "7599w": "5.30",
  },
  saveData2: {
    "0019": "0", "2024": "5", "2529": "10",
    "3039": "15", "4054": "25", "5599": "25",
  },
  saveData3: { "0020": "7.0", "2199": "6.0" },
  saveData4: { "0099": "2.0" }, // ⚠️ 월연금 환산율 — 산출방법서(대외 비공개)에만 존재 → 약관 대조 불가·미검증
};

const GUARANTEE_DATA: SaveDataSet = {
  saveData1: {
    "3039m": "0", "3039w": "0", "4044m": "0", "4044w": "0",
    "4549m": "0", "4549w": "0", "5054m": "0", "5054w": "0",
    "5559m": "3.43", "5559w": "3.31", "6064m": "3.78", "6064w": "3.62",
    "6569m": "4.25", "6569w": "4.04", "7074m": "4.78", "7074w": "4.57",
    "7599m": "5.36", "7599w": "5.15",
  },
  saveData2: {
    "0019": "0", "2024": "0", "2529": "30",
    "3039": "30", "4054": "35", "5499": "40",
  },
  saveData3: { "0020": "7", "2199": "5" },
  saveData4: { "0099": "2.0" }, // ⚠️ 월연금 환산율 — 산출방법서(대외 비공개)에만 존재 → 약관 대조 불가·미검증
};

/** 성별 표기("M"·"m"·"1"·"W"·"F"·"2" 등)를 요율표 키 문자("m"|"w")로 통일. 알 수 없으면 에러 */
export function normalizeGender(gender: string): "m" | "w" {
  const g = String(gender).trim().toLowerCase();
  if (g === "m" || g === "1") return "m";
  if (g === "w" || g === "f" || g === "2") return "w";
  throw new Error("성별은 m(남)/w(여) 또는 1/2 여야 합니다.");
}

function getDataSet(productType: string): SaveDataSet {
  return productType === "guarantee" ? GUARANTEE_DATA : VARIABLE_DATA;
}

function getProductName(productType: string): string {
  return productType === "guarantee"
    ? "(무)더!행복플러스 연금보험(보증형)"
    : "(무)더!행복드림 변액연금보험";
}

function validateInput(input: CalculatePensionInput): void {
  const age = input.insuranceAge!;
  const premium = input.premium!;
  const payPeriod = input.paymentPeriod;
  const pensionAge = input.pensionStartAge;
  const isGuarantee = input.productType === "guarantee";

  const maxAge = isGuarantee ? 70 : 60;
  if (age < 15 || age > maxAge) {
    throw new Error(`가입가능나이는 15세~${maxAge}세입니다.`);
  }

  if (premium < 10 || premium > 15000) {
    throw new Error("보험료는 10만원~1억5천만원입니다.");
  }

  if (pensionAge < 55 || pensionAge > 80) {
    throw new Error("연금개시나이는 55세~80세입니다.");
  }

  const minDeferral = payPeriod === 20 ? 5 : 20 - payPeriod;
  if (age + payPeriod + minDeferral > pensionAge) {
    throw new Error(
      `연금개시나이는 보험나이+납입기간+${minDeferral} 이상이어야 합니다.`,
    );
  }
}

function compute(
  age: number,
  sex: string,
  premiumWon: number,
  payPeriod: number,
  pensionAge: number,
  data: SaveDataSet,
): { pensionBase: number; yearlyPension: number; monthlyPension: number } {
  const rate3 = findValue(19, "", data.saveData3) / 100;

  let pensionBase: number;
  if (pensionAge - age <= 20) {
    pensionBase =
      (premiumWon * rate3) / 12 * (12 * payPeriod) * (12 * payPeriod + 1) / 2 +
      premiumWon * 12 * payPeriod * (1 + rate3 * (pensionAge - payPeriod - age));
  } else {
    const rate3Over20 = findValue(21, "", data.saveData3) / 100;
    pensionBase =
      (premiumWon * rate3) / 12 * (12 * payPeriod) * (12 * payPeriod + 1) / 2 +
      premiumWon * 12 * payPeriod * (1 + rate3 * (20 - payPeriod)) +
      premiumWon * 12 * payPeriod * rate3Over20 * (pensionAge - age - 20);
  }
  pensionBase = Math.round(parseFloat(pensionBase.toFixed(3)));

  let yearlyPension = 0;
  if (pensionAge - payPeriod - age >= 5) {
    const payoutRate = findValue(pensionAge, sex, data.saveData1) / 100;
    const bonusRate = findValue(pensionAge - age, sex, data.saveData2) / 100;
    yearlyPension = pensionBase * payoutRate * (1 + bonusRate);
  }
  yearlyPension = Math.round(parseFloat(yearlyPension.toFixed(3)));

  const rate4 = findValue(pensionAge, sex, data.saveData4) / 100;
  let monthlyPension =
    (1 / (12 + (12 * 13) / 24 * rate4)) * (1 + rate4) * yearlyPension;
  monthlyPension = Math.round(parseFloat(monthlyPension.toFixed(3)));

  return { pensionBase, yearlyPension, monthlyPension };
}

export class KDBAdapter implements InsurerAdapter {
  async calculateForward(
    input: CalculatePensionInput,
  ): Promise<CalculatePensionOutput> {
    // productCode로 "variable"/"guarantee"가 올 수도 있음
    if (!input.productType && input.productCode) {
      input.productType = input.productCode;
    }
    input.gender = normalizeGender(input.gender);
    // birthDate → insuranceAge 자동 변환
    if (!input.insuranceAge && input.birthDate) {
      const bd = normalizeBirthDate(input.birthDate);
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      input.insuranceAge = calculateInsuranceAge(bd, today);
    }
    // premium: 만원 단위이면 그대로, 원 단위(>=10000)이면 자동 변환
    const rawPremium = input.premium!;
    const premiumManwon = rawPremium >= 10000 ? Math.round(rawPremium / 10000) : rawPremium;
    input.premium = premiumManwon;

    validateInput(input);

    const productType = input.productType ?? "variable";
    const data = getDataSet(productType);
    const premiumWon = premiumManwon * 10000;

    const { pensionBase, yearlyPension, monthlyPension } = compute(
      input.insuranceAge!,
      input.gender,
      premiumWon,
      input.paymentPeriod,
      input.pensionStartAge,
      data,
    );

    return {
      insurer: "kdb",
      direction: "forward",
      productName: getProductName(productType),
      monthlyPremium: premiumWon,
      totalPremium: premiumWon * 12 * input.paymentPeriod,
      pensionBase,
      yearlyPension,
      monthlyPension,
    };
  }

  async calculateReverse(
    input: CalculatePensionInput,
  ): Promise<CalculatePensionOutput> {
    if (!input.desiredMonthlyPension) throw new Error("desiredMonthlyPension 필수");
    if (!input.insuranceAge) throw new Error("insuranceAge 필수");
    const gender = normalizeGender(input.gender);
    const productType = input.productType ?? "variable";
    const data = getDataSet(productType);
    const target = input.desiredMonthlyPension;

    // 이분탐색: monthlyPension === target이 되는 premium(만원) 찾기
    let lo = 10;
    let hi = 15000;
    let bestPremium = 0;
    let bestResult = { pensionBase: 0, yearlyPension: 0, monthlyPension: 0 };

    for (let i = 0; i < 50; i++) {
      const mid = Math.round((lo + hi) / 2);
      const premiumWon = mid * 10000;
      const result = compute(
        input.insuranceAge,
        gender,
        premiumWon,
        input.paymentPeriod,
        input.pensionStartAge,
        data,
      );

      bestPremium = mid;
      bestResult = result;

      if (result.monthlyPension === target) break;
      if (result.monthlyPension < target) lo = mid + 1;
      else hi = mid - 1;
      if (lo > hi) break;
    }

    const premiumWon = bestPremium * 10000;
    return {
      insurer: "kdb",
      direction: "reverse",
      productName: getProductName(productType),
      monthlyPremium: premiumWon,
      totalPremium: premiumWon * 12 * input.paymentPeriod,
      pensionBase: bestResult.pensionBase,
      yearlyPension: bestResult.yearlyPension,
      monthlyPension: bestResult.monthlyPension,
      premiumBeforeDiscount: premiumWon,
      discountAmount: 0,
      premiumAfterDiscount: premiumWon,
    };
  }

  getProducts(): InsurerProducts {
    return {
      insurer: "kdb",
      name: "KDB생명보험",
      products: [
        {
          code: "variable",
          name: "(무)더!행복드림 변액연금보험",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15, ageMax: 60,
            premiumMin: 100000, premiumMax: 150000000,
            paymentPeriods: [5, 7, 10, 12, 15, 20],
            pensionStartAgeMin: 55, pensionStartAgeMax: 80,
          },
        },
        {
          code: "guarantee",
          name: "(무)더!행복플러스 연금보험(보증형)",
          directions: ["forward", "reverse"],
          constraints: {
            ageMin: 15, ageMax: 70,
            premiumMin: 100000, premiumMax: 150000000,
            paymentPeriods: [5, 7, 10, 12, 15, 20],
            pensionStartAgeMin: 55, pensionStartAgeMax: 80,
          },
        },
      ],
    };
  }
}
