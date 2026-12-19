export function roman(value: number) {
  if (value < 1 || value > 3999) return String(value)
  const digits = [
    ['', 'M', 'MM', 'MMM'],
    ['', 'C', 'CC', 'CCC', 'CD', 'D', 'DC', 'DCC', 'DCCC', 'CM'],
    ['', 'X', 'XX', 'XXX', 'XL', 'L', 'LX', 'LXX', 'LXXX', 'XC'],
    ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'],
  ]
  return [...String(value).padStart(4, '0')].map((digit, i) => digits[i][Number(digit)]).join('')
}

const romanDigits: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

export function parseRomanOrdinal(text: string): { value: number; style: 'upper-roman' | 'lower-roman' } | null {
  const upper = text.toUpperCase()
  if (!/^[IVXLCDM]{1,15}$/.test(upper) || (text !== upper && text !== upper.toLowerCase())) return null
  let value = 0
  for (let index = 0; index < upper.length; index++) {
    const digit = romanDigits[upper[index]]
    value += digit < romanDigits[upper[index + 1]] ? -digit : digit
  }
  if (roman(value) !== upper) return null
  return { value, style: text === upper ? 'upper-roman' : 'lower-roman' }
}
