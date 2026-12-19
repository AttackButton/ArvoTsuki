import type { BulletStyle, NumberStyle } from './list-format'
import { parseRomanOrdinal } from './roman-ordinal'

export type OcrListMarker = { prefix: string; checked?: boolean } & (
  | { kind: 'orderedList'; start: number; style: NumberStyle }
  | { kind: 'bulletList'; style: BulletStyle }
  | { kind: 'taskList'; checked: boolean }
)

const bullets: Record<string, BulletStyle> = {
  '•': 'disc', '●': 'disc', '∙': 'disc', '*': 'disc', '+': 'disc', '◦': 'circle', '○': 'circle',
  '▪': 'square', '■': 'square', '▫': 'hollow-square', '‣': 'triangle-right', '▶': 'triangle-right', '▷': 'hollow-triangle-right',
  '-': 'dash', '–': 'dash', '—': 'dash',
}

function checkbox(value: string) {
  const mark = /^(?:\[\s?([xX✓✔×]?)\s?\]|([☑☒✅✓✔])|[☐□▢◻⬜])\uFE0F?\s+(?=\S)/u.exec(value)
  if (mark) return { prefix: mark[0], checked: !!(mark[1] || mark[2]) }
}

function ordinal(value: string): { prefix: string; start: number; style: NumberStyle } | undefined {
  const decimal = /^(?:(\d{1,3})([.)º])|\((\d{1,3})\))\s+(?=\S)/.exec(value)
  if (decimal) {
    const digits = decimal[1] ?? decimal[3]
    if (+digits < 1 || digits.startsWith('0') && digits.length > 2) return
    const style = decimal[2] === 'º' ? 'ordinal' : digits.startsWith('0') ? 'decimal-leading-zero' : 'decimal'
    return { prefix: decimal[0], start: +digits, style }
  }
  // A single letter can be an alphabetic item even when it is a Roman digit.
  const letter = /^(?:([a-z])[.)]|\(([a-z])\))\s+(?=\S)/i.exec(value)
  if (letter) {
    const label = letter[1] ?? letter[2]
    const start = label.toUpperCase().charCodeAt(0) - 64
    const style = label === label.toUpperCase() ? 'upper-alpha' : letter[0].includes(')') ? 'alpha-paren' : 'lower-alpha'
    return { prefix: letter[0], start, style }
  }
  const roman = /^([ivxlcdm]{1,15})(\.|\s*[-–—])\s+(?=\S)/i.exec(value)
  if (roman) {
    const parsed = parseRomanOrdinal(roman[1])
    if (parsed) return { prefix: roman[0], start: parsed.value, style: roman[2] === '.' ? parsed.style : 'roman-dash' }
  }
}

// Shared by layout and review. Do not guess that a lone O, X or 0 is a
// checkbox. Require a separate prefix and content to avoid dates and URLs.
export function ocrListMarker(line: string): OcrListMarker | undefined {
  const value = line.trimStart()
  const indent = line.slice(0, line.length - value.length)
  const ordered = ordinal(value)
  if (ordered) {
    const task = checkbox(value.slice(ordered.prefix.length))
    return { kind: 'orderedList', ...ordered, prefix: indent + ordered.prefix + (task?.prefix ?? ''), checked: task?.checked }
  }
  const bullet = Object.hasOwn(bullets, value[0]) && /^.\s+(?=\S)/.exec(value)
  const task = checkbox(bullet ? value.slice(bullet[0].length) : value)
  if (task) return { kind: 'taskList', prefix: indent + (bullet ? bullet[0] : '') + task.prefix, checked: task.checked }
  if (bullet) return { kind: 'bulletList', prefix: indent + bullet[0], style: bullets[value[0]] }
}

export function hasOcrList(text: string) {
  return text.split(/\r\n?|\n/).some(ocrListMarker)
}
