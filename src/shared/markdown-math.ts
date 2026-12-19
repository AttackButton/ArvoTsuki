// TeX is always inert source, including when rendering is disabled or fails.
export function validTex(value: unknown, block: boolean): value is string {
  return typeof value === 'string' && value.length <= 32768 && !!value.trim() &&
    !value.includes('\0') && (block || !/[\r\n]/.test(value))
}

export function validMathGraph(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 16384) return false
  try {
    const data = JSON.parse(value)
    return !!data && typeof data === 'object' && !Array.isArray(data)
  } catch { return false }
}

export function validMathSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 50 && value <= 400
}

// Center is the default and needs no attribute or Markdown comment.
export type MathAlign = 'left' | 'center-left' | 'center-right' | 'right'

export function validMathAlign(value: unknown): value is MathAlign {
  return value === 'left' || value === 'center-left' || value === 'center-right' || value === 'right'
}

export function validMathBackground(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

export function validMathOptions({ graph, size, align, background }: {
  graph?: unknown; size?: unknown; align?: unknown; background?: unknown
}) {
  return (graph == null || validMathGraph(graph)) && (size == null || validMathSize(size)) &&
    (align == null || validMathAlign(align)) && (background == null || validMathBackground(background))
}

export function parseMathSize(raw: string) {
  if (!/^[1-9]\d{1,2}$/.test(raw)) return
  const size = Number(raw)
  if (validMathSize(size)) return size
}

export const mathAttributeNames = [
  'data-notarium-math', 'data-tex', 'data-graph', 'data-math-size', 'data-math-align', 'data-math-background',
]

export function readMathElement(el: Element) {
  const kind = el.getAttribute('data-notarium-math')
  const block = kind === 'block'
  if (block ? el.tagName !== 'DIV' : kind !== 'inline' || el.tagName !== 'SPAN') return
  const tex = el.getAttribute('data-tex')
  const graph = el.getAttribute('data-graph')
  const align = el.getAttribute('data-math-align')
  const background = el.getAttribute('data-math-background')
  const rawSize = el.getAttribute('data-math-size')
  const size = rawSize === null ? null : parseMathSize(rawSize)
  // An inline formula may carry dormant settings from a previous block.
  if (!validTex(tex, block) || el.childNodes.length !== 1 || el.firstChild?.nodeType !== 3 || el.textContent !== tex ||
    size === undefined || !validMathOptions({ graph, size, align, background })) return
  return { tex, graph, size, align, background }
}

export function delimitedTex(tex: string, block: boolean) {
  return block ? '$$\n' + tex + '\n$$' : '$' + tex + '$'
}
