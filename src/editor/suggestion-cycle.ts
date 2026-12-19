import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { typingLinkQuery, type LinkQuery } from './link-entry'
import { typingMathQuery, type MathQuery } from './math-entry'
import { typingTagQuery, type TypingTag } from './tag-entry'

export type SuggestionMode = 'link' | 'tag' | 'math'
export type SuggestionQuery = TypingTag | LinkQuery | MathQuery
interface Delimiters { open: string; close: string }
// Only the live suggestion remembers the delimiters of each mode. Typing a
// new character starts a new query and discards obsolete delimiters.
type Draft<T> = T & { delimiters?: Partial<Record<SuggestionMode, Delimiters>> }
type Cycle =
  | { tag: Draft<TypingTag>; link?: never; math?: never; returning: boolean }
  | { link: Draft<LinkQuery>; tag?: never; math?: never }
  | { math: Draft<MathQuery>; tag?: never; link?: never }
export function suggestionCycle(tr: Transaction): Cycle | undefined {
  return tr.getMeta('cycleSuggestion')
}

export function suggestionMode(query: SuggestionQuery): SuggestionMode {
  return 'explicit' in query ? 'link' : 'tex' in query ? 'math' : 'tag'
}

function tagDelimiters(term: string): Delimiters {
  if (term.includes('"')) return { open: '#“', close: '”' }
  return /^[\p{L}\p{M}\p{N}_/-]*$/u.test(term) && (!term || /\p{L}/u.test(term))
    ? { open: '#', close: '' } : { open: '#"', close: '"' }
}

/** Replace only the delimiters, keeping marked content and the caret in
 * place. Validate the destination before dispatching any changes. */
export function cycleSuggestion(state: EditorState, query: Draft<SuggestionQuery>,
  target: SuggestionMode = 'explicit' in query ? 'tag' : 'link') {
  const { from, to } = query
  const current = suggestionMode(query)
  if (target === current || !(state.selection instanceof TextSelection) || !state.selection.empty || state.selection.from !== to ||
      from < state.selection.$from.start() || from >= to) return
  const source = state.doc.textBetween(from, to, '', '\uFFFC')
  const term = 'explicit' in query ? query.term : 'tex' in query ? query.tex : query.path
  if ('explicit' in query) {
    if (!query.explicit || query.closed || (source !== '[[' + term && source !== '[[' + term + ']')) return
  } else if (source !== query.text) return
  const open = source.slice(0, 'explicit' in query || ('tex' in query ? query.block : query.quoted) ? 2 : 1)
  const close = source.slice(open.length + term.length)
  const delimiters = { ...query.delimiters, [current]: { open, close } }
  const next = delimiters[target] ?? (target === 'tag' ? tagDelimiters(term) : { open: target === 'link' ? '[[' : '$', close: '' })
  const marks = state.doc.nodeAt(from)?.marks
  const tr = closeHistory(state.tr)
  if (next.close) tr.replaceWith(to - close.length, to, state.schema.text(next.close, marks))
  else if (close) tr.delete(to - close.length, to)
  tr.replaceWith(from, from + open.length, state.schema.text(next.open, marks))
  const end = from + next.open.length + term.length + next.close.length
  tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks(state.storedMarks)
  const context = { doc: tr.doc, selection: tr.selection, storedMarks: tr.storedMarks, schema: state.schema }
  let cycle: Cycle
  if (target === 'tag') {
    const tag = typingTagQuery(context)
    if (tag?.from !== from || tag.path !== term) return
    cycle = { tag: { ...tag, delimiters }, returning: !!delimiters.tag }
  } else if (target === 'math') {
    const math = typingMathQuery(context)
    if (math?.from !== from || math.tex !== term) return
    cycle = { math: { ...math, delimiters } }
  } else {
    const link = typingLinkQuery(context, true, false, () => false)
    if (link?.from !== from || link.term !== term || link.closed) return
    cycle = { link: { ...link, delimiters } }
  }
  return tr.setMeta('cycleSuggestion', cycle).scrollIntoView()
}
