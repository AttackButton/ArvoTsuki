import type { NumberStyle } from '../shared/list-format'
import extenso from 'extenso'
import { parseRomanOrdinal, roman } from '../shared/roman-ordinal'

export { parseRomanOrdinal }
export const MAX_ORDINAL_INPUT = 999_999_999

export function parseOrdinalInput(input: string, preferredStyle?: NumberStyle, explicitFormat = false): {
  value: number; style?: NumberStyle
} | null {
  const text = input.trim()
  const numeric = /^(\d+)([.º]?)$/.exec(text)
  if (numeric) {
    const [, digits, suffix] = numeric
    const value = Number(digits)
    if (value < 1 || value > MAX_ORDINAL_INPUT) return null
    if (!suffix) return { value }
    if (suffix === 'º') return { value, style: 'ordinal' }
    return { value, style: digits.startsWith('0') ? 'decimal-leading-zero' : 'decimal' }
  }
  const marker = /^([a-z]+|[A-Z]+)([.)]|\s*[-–—])?$/.exec(text)
  if (!marker) return null
  const [, label, suffix] = marker
  const romanOrdinal = parseRomanOrdinal(label)
  if (suffix && suffix !== '.' && suffix !== ')')
    return romanOrdinal && { value: romanOrdinal.value, style: 'roman-dash' }
  const alphabetic = preferredStyle === 'lower-alpha' || preferredStyle === 'upper-alpha' || preferredStyle === 'alpha-paren'
  // A single C can continue a lettered list. A recognizable VII still changes
  // it to Roman, unless the user explicitly requested alphabetic notation.
  if (suffix !== ')' && /^[ivxlcdm]+$/i.test(label) && !(alphabetic && (explicitFormat || label.length === 1)))
    return romanOrdinal
  if (!suffix && !alphabetic && label.length > 2) return null
  const upper = label.toUpperCase()
  let value = 0
  for (const letter of upper) {
    value = value * 26 + letter.charCodeAt(0) - 64
    if (value > MAX_ORDINAL_INPUT) return null
  }
  return { value, style: suffix === ')' ? 'alpha-paren' : label === upper ? 'upper-alpha' : 'lower-alpha' }
}

function letters(value: number) {
  if (value <= 0) return String(value)
  let label = ''
  for (let n = value; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label
  }
  return label
}

export function numberMarker(style: NumberStyle, value: number): string {
  switch (style) {
    case 'upper-roman': return roman(value) + '.'
    case 'lower-roman': return roman(value).toLowerCase() + '.'
    case 'roman-dash': return roman(value) + ' -'
    case 'upper-alpha': return letters(value) + '.'
    case 'lower-alpha': return letters(value).toLowerCase() + '.'
    case 'alpha-paren': return letters(value).toLowerCase() + ')'
    case 'ordinal': return value + 'º'
    case 'decimal-leading-zero': return String(value).padStart(2, '0') + '.'
    case 'cardinal-words':
    case 'ordinal-words': {
      const words = extenso(value, { locale: 'br', number: { ordinal: style === 'ordinal-words' } })
      return words.charAt(0).toUpperCase() + words.slice(1) + '.'
    }
    case 'decimal': return value + '.'
  }
}
