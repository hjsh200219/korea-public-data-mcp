/**
 * 보험나이 계산 (6개월 반올림 방식)
 * iM라이프, IBK, KDB 공통 사용
 *
 * @param birthYmd 생년월일 YYYYMMDD
 * @param stdYmd 기준일자 YYYYMMDD
 * @returns 보험나이 (세)
 */
export function calculateInsuranceAge(birthYmd: string, stdYmd: string): number {
  const stdYear = Number(stdYmd.substring(0, 4));
  const stdMonth = Number(stdYmd.substring(4, 6));
  const stdDay = Number(stdYmd.substring(6, 8));

  const birthYear = Number(birthYmd.substring(0, 4));
  const birthMonth = Number(birthYmd.substring(4, 6));
  const birthDay = Number(birthYmd.substring(6, 8));

  let age: number;
  let monthDiff: number;

  if (stdMonth >= birthMonth) {
    age = stdYear - birthYear;
    monthDiff = stdMonth - birthMonth;
  } else {
    age = stdYear - birthYear - 1;
    monthDiff = stdMonth + 12 - birthMonth;
  }

  if (birthDay > stdDay) {
    monthDiff = monthDiff - 1;
  }

  if (monthDiff >= 6) {
    age = age + 1;
  }

  return age;
}
