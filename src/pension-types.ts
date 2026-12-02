export type Insurer = "imlife" | "ibk" | "kdb";
export type Direction = "forward" | "reverse";

export interface CalculatePensionInput {
  insurer: Insurer;
  direction: Direction;
  gender: string;
  paymentPeriod: number;
  pensionStartAge: number;
  premium?: number;
  desiredMonthlyPension?: number;
  productCode?: string;
  productType?: string;
  birthDate?: string;
  insuranceAge?: number;
  joinAge?: number;
  name?: string;
  guaranteePeriod?: string;
}

export interface CalculatePensionOutput {
  insurer: Insurer;
  direction: Direction;
  productName: string;
  monthlyPremium?: number;
  totalPremium?: number;
  pensionBase?: number;
  yearlyPension?: number;
  monthlyPension?: number;
  premiumBeforeDiscount?: number;
  discountAmount?: number;
  premiumAfterDiscount?: number;
  scenarios?: {
    label: string;
    yearlyPension: number;
    monthlyPension: number;
  }[];
}

export interface ProductConstraints {
  ageMin: number;
  ageMax: number;
  premiumMin?: number;
  premiumMax?: number;
  paymentPeriods: number[];
  pensionStartAgeMin: number;
  pensionStartAgeMax: number;
}

export interface ProductInfo {
  code: string;
  name: string;
  directions: Direction[];
  constraints: ProductConstraints;
}

export interface InsurerProducts {
  insurer: Insurer;
  name: string;
  products: ProductInfo[];
}

/** Used by get_insurance_products tool response */
export interface GetProductsOutput {
  insurers: InsurerProducts[];
}

export interface InsurerAdapter {
  calculateForward(input: CalculatePensionInput): Promise<CalculatePensionOutput>;
  calculateReverse?(input: CalculatePensionInput): Promise<CalculatePensionOutput>;
  getProducts(): InsurerProducts;
}

