import { TextSelection } from '@tiptap/pm/state'
import type { TypingContext } from './tag-entry'

export interface MathQuery {
  from: number
  to: number
  text: string
  tex: string
  block: boolean
  closing: boolean
}

function dollarBefore(text: string, end: number) {
  while (end > 0) {
    const i = text.lastIndexOf('$', end - 1)
    if (i < 0) break
    let backslashes = 0
    while (text[i - backslashes - 1] === '\\') backslashes++
    if (backslashes % 2 === 0) return i
    end = i - backslashes
  }
  return -1
}

// A single currency amount should not offer to replace the next Enter.
// A deliberate closing $ can still complete a purely numerical expression.
export const isAmount = (q: MathQuery) => !q.block && /^\d[\d.,]*\s*$/.test(q.tex)

/** Only inspect the text immediately before the caret, never cross a mark
 * for code or a link, a line break, a formula or another inline atom. */
export function typingMathQuery(state: TypingContext): MathQuery | undefined {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return
  const { $from, from: to } = selection
  const { parent, parentOffset } = $from
  if (!parent.inlineContent || parent.type.spec.code ||
      state.storedMarks?.some(m => m.type.spec.code || m.type.name === 'link')) return
  const start = Math.max(0, parentOffset - 8004)
  const before = parent.textBetween(start, parentOffset, '', '\uFFFC')
  const last = dollarBefore(before, before.length)
  if (last < 0) return
  const closing = last === before.length - 1 && last > 2 && before.startsWith('$$') && dollarBefore(before, last) === 1
  const marker = closing ? 1 : last
  const block = marker > 0 && before[marker - 1] === '$'
  const index = block ? marker - 1 : marker
  const prefix = before.slice(0, index)
  if (block) {
    // In a list or table keep the enclosing item intact. Use inline math there.
    if (start || index || $from.depth !== 1 || parent.type.name !== 'paragraph' ||
        parentOffset !== parent.content.size) return
  } else if ((!index && start) || (index && !/[\s([{“‘'"=:;,!?\uFFFC]$/u.test(prefix)) ||
             /(?::\/\/|www\.|\]\()\S*$|\[\[[^\[\]]*$|#(?:"[^"]*|“[^”]*)$/iu.test(prefix) ||
             (prefix.includes('`') && (prefix.match(/(?<!\\)`+/g)?.length ?? 0) % 2)) return
  const text = before.slice(index)
  const tex = text.slice(block ? 2 : 1, closing ? -1 : undefined)
  if (tex.length > 8000 || /[\uFFFC\r\n]/.test(tex) || (!block && /^(?:\s|\d[\d.,]*\s+\p{L}{2})/u.test(tex)) ||
      parent.rangeHasMark(start + index, parentOffset, state.schema.marks.code) ||
      parent.rangeHasMark(start + index, parentOffset, state.schema.marks.link)) return
  return { from: to - text.length, to, text, tex, block, closing }
}
