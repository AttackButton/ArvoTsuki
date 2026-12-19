import { getMarkRange, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { plainLinkAt } from './plain-web-links'
import { safeLink } from './schema'
import { suggestionLookback, typingTagQuery, type TypingContext } from './tag-entry'

export interface EntryRange { from: number; to: number }
export interface LinkQuery extends EntryRange { explicit: boolean; term: string; closed?: boolean }
export interface LabeledLink { href: string; label: string }

export function typingLinkQuery(state: TypingContext, explicit: boolean, prose: boolean,
  hasMatches: (text: string) => boolean): LinkQuery | undefined {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return
  const { $from, from: to } = selection
  if (!$from.parent.isTextblock || $from.parent.type.spec.code ||
    [...(state.storedMarks ?? []), ...($from.nodeBefore?.marks ?? [])].some(mark => mark.type.spec.code || mark.type.name === 'link')) return
  let before = ''
  const start = Math.max(0, $from.parentOffset - suggestionLookback)
  $from.parent.nodesBetween(start, $from.parentOffset, (node, offset) => {
    if (node.isText && !node.marks.some(m => m.type.name === 'link' || m.type.spec.code))
      before += node.text!.slice(Math.max(0, start - offset), $from.parentOffset - offset)
    else before = ''
    return false
  })
  const marker = before.lastIndexOf('[[')
  const bracketed = marker >= 0 && /^([^\[\]]*)(\]{0,2})$/.exec(before.slice(marker + 2))
  if (bracketed) {
    if (!explicit || /(?:\w+:\/\/|www\.)\S*$/i.test(before.slice(0, marker))) return
    // Keep the same query through the first closing bracket so Esc stays in effect.
    const query = { from: to - before.length + marker, to, explicit: true, term: bracketed[1] }
    return bracketed[2] === ']]' ? { ...query, closed: true } : query
  }
  if (!prose || !/[\p{L}\p{M}\p{N}]$/u.test(before) ||
      /(?:\w+:\/\/|www\.|\S+@)\S*$/i.test(before) || typingTagQuery(state)) return
  // Try the longest matching suffix first so typing a multi-word title replaces it as a whole.
  const phrase = before.slice(-360).match(/[\p{L}\p{M}\p{N}_'’ -]+$/u)?.[0] ?? ''
  for (const word of [...phrase.matchAll(/[\p{L}\p{M}\p{N}_'’-]+/gu)].slice(-12)) {
    const term = phrase.slice(word.index)
    if ([...term].length >= 3 && hasMatches(term))
      return { from: to - term.length, to, term, explicit: false }
  }
}

/** The reservation may finish after more text has been entered. Map only the
 * original brackets and leave the live selection and focus where they are. */
export async function finishBracketLink(editor: Editor, query: LinkQuery, resolve: () => Promise<string | null>) {
  const title = query.term.trim()
  if (!query.closed || !title || editor.isDestroyed || !editor.isEditable) return false
  let { from, to } = query
  const before = editor.state.doc.slice(from, to)
  const track = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      from = tr.mapping.map(from, 1)
      to = tr.mapping.map(to, -1)
    }
  }
  editor.on('transaction', track)
  try {
    const href = await resolve()
    if (!href || !safeLink(href) || editor.isDestroyed || !editor.isEditable) return false
    const { state } = editor
    if (to <= from || to > state.doc.content.size || !before.eq(state.doc.slice(from, to)) ||
        state.doc.textBetween(from, to, '\n', '\uFFFC') !== '[[' + query.term + ']]') return false
    const link = state.schema.marks.link
    if (!state.doc.resolve(from).parent.type.allowsMarkType(link)) return false
    const start = from + 2 + query.term.indexOf(title)
    const tr = closeHistory(state.tr)
      .delete(start + title.length, to)
      .delete(from, start)
      .addMark(from, from + title.length, link.create({ href }))
    if (state.selection.empty && state.selection.from === to)
      tr.setStoredMarks((state.storedMarks ?? state.selection.$from.marks()).filter(mark => mark.type !== link))
    else if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    editor.view.dispatch(tr)
    editor.view.dispatch(closeHistory(editor.state.tr))
    return true
  } finally { editor.off('transaction', track) }
}

export function editingLinkRange(state: EditorState, at?: number): EntryRange & { href?: string } {
  const { from, to } = state.selection
  const pos = at ?? from
  const $pos = state.doc.resolve(pos)
  const mark = state.schema.marks.link
  const range = getMarkRange($pos, mark) ?? (pos > $pos.start() ? getMarkRange(state.doc.resolve(pos - 1), mark) : undefined)
  if (range && (at !== undefined || (from >= range.from && to <= range.to))) {
    const href = mark.isInSet(state.doc.nodeAt(range.from)!.marks)?.attrs.href
    if (href) return { ...range, href }
  }
  return plainLinkAt(state, pos, at ?? to) ?? { from, to }
}

export function insertLabeledLinks(editor: Editor, range: EntryRange, links: LabeledLink[], keepCursor = false) {
  if (!editor.isEditable || editor.isDestroyed || !links.length || links.some(link => !safeLink(link.href) || !link.label)) return false
  const { state } = editor
  const { doc, schema } = state
  const { from, to } = range
  if (from < 0 || to > doc.content.size || from > to) return false
  const $from = doc.resolve(from)
  if (!$from.parent.inlineContent || !$from.parent.type.allowsMarkType(schema.marks.link)) return false
  const tr = closeHistory(state.tr)
  const surrounding = (state.storedMarks ?? $from.marks()).filter(mark => mark.type.name !== 'link')
  let end = to
  const image = to === from + 1 && doc.nodeAt(from)?.type.name === 'image'
  const keepContent = image || (links.length === 1 && from < to &&
    doc.textBetween(from, to, '\n', '\uFFFC') === links[0].label)
  if (keepContent) tr.removeMark(from, to, schema.marks.link).addMark(from, to, schema.marks.link.create({ href: links[0].href }))
  const nodes = links.flatMap(({ href, label }, i) => {
    if (i === 0 && keepContent) return []
    const linked = schema.text(label, [...surrounding, schema.marks.link.create({ href })])
    return i ? [schema.text(', ', surrounding), linked] : [linked]
  })
  if (nodes.length) {
    tr.replaceWith(keepContent ? to : from, to, Fragment.fromArray(nodes))
    end = tr.mapping.map(to)
  }
  if (keepCursor) tr.setStoredMarks(state.storedMarks)
  else tr.setSelection(TextSelection.near(tr.doc.resolve(end))).setStoredMarks(surrounding)
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.dispatch(closeHistory(editor.state.tr))
  if (!keepCursor) editor.view.focus()
  return true
}
