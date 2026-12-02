/**
 * 보험사 연금계산기 (iM라이프·KDB생명·IBK연금보험) — 보험사 공개 계산기 연동.
 * 인증키 불필요. 각 어댑터는 src/pension/ 에 있다.
 */

import { ImLifeAdapter } from "./pension/imlife.js";
import { KDBAdapter } from "./pension/kdb.js";
import { IBKAdapter } from "./pension/ibk.js";
import { compareInsurers } from "./pension/compare.js";
import type { CompareInput, CompareResult } from "./pension/compare.js";
import type {
  CalculatePensionInput,
  CalculatePensionOutput,
  Insurer,
  InsurerAdapter,
  InsurerProducts,
} from "./pension-types.js";

type AdapterMap = Partial<Record<Insurer, InsurerAdapter>>;

const DEFAULT_ADAPTERS: Record<Insurer, InsurerAdapter> = {
  imlife: new ImLifeAdapter(),
  kdb: new KDBAdapter(),
  ibk: new IBKAdapter(),
};

export function listPensionProducts(insurer?: Insurer): InsurerProducts[] {
  if (insurer) {
    const adapter = DEFAULT_ADAPTERS[insurer];
    return adapter ? [adapter.getProducts()] : [];
  }
  return Object.values(DEFAULT_ADAPTERS).map((a) => a.getProducts());
}

/** insurer·direction 으로 어댑터를 골라 계산한다. direction 생략 시 정방향. */
export async function calculatePension(
  input: CalculatePensionInput,
  adapters: AdapterMap = DEFAULT_ADAPTERS,
): Promise<CalculatePensionOutput> {
  const adapter = adapters[input.insurer];
  if (!adapter) throw new Error(`미지원 보험사: ${input.insurer} (imlife·kdb·ibk 중 선택)`);
  const direction = input.direction ?? "forward";
  if (direction === "reverse") {
    if (!adapter.calculateReverse) {
      throw new Error(`${input.insurer} 는 역방향 계산을 지원하지 않습니다.`);
    }
    return adapter.calculateReverse({ ...input, direction });
  }
  return adapter.calculateForward({ ...input, direction });
}

/** 같은 조건으로 3사 가능 상품을 모두 계산해 순위 표를 만든다. premium 은 만원 단위. */
export async function comparePension(
  input: CompareInput,
  adapters: AdapterMap = DEFAULT_ADAPTERS,
): Promise<CompareResult> {
  return compareInsurers(input, adapters as Record<string, InsurerAdapter>);
}
