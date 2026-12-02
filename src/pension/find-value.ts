/**
 * KDB생명 데이터 조회 함수
 * 나이/성별 기반으로 데이터 테이블에서 값을 찾는다.
 *
 * 키 형식:
 * - 5자리: "{시작나이2자리}{끝나이2자리}{성별}" (예: "6569m")
 * - 4자리: "{시작나이2자리}{끝나이2자리}" (예: "0020", 성별 무관)
 *
 * @param age 조회할 나이
 * @param sex 성별 ("m" | "w" | "" 성별 무관)
 * @param data 데이터 테이블 (key-value)
 * @returns 매치된 값 (parseFloat). 매치 없으면 0
 */
export function findValue(
  age: number,
  sex: string,
  data: Record<string, string>,
): number {
  for (const key in data) {
    if (key.length === 5) {
      const startAge = parseInt(key.substring(0, 2), 10);
      const endAge = parseInt(key.substring(2, 4), 10);
      if (startAge <= age && endAge >= age && key.includes(sex)) {
        return parseFloat(data[key]);
      }
    }
    if (key.length === 4) {
      const startAge = parseInt(key.substring(0, 2), 10);
      const endAge = parseInt(key.substring(2, 4), 10);
      if (startAge <= age && endAge >= age) {
        return parseFloat(data[key]);
      }
    }
  }
  return 0;
}
