import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { tagParts, type Tag } from '../shared/tags'

export interface TypingTag {
  from: number
  to: number
  text: string
  path: string
  quoted: boolean
  closed: boolean
  complete: boolean
}

export type TypingContext = Pick<EditorState, 'selection' | 'storedMarks' | 'schema' | 'doc'>
export const suggestionLookback = 1230 // Six 200-character levels, separators and delimiters.

export function typingTagQuery(state: TypingContext, afterSpace = false): TypingTag | undefined {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return
  if (afterSpace && !selection.$from.nodeBefore?.text?.endsWith(' ')) return
  const to = selection.from - Number(afterSpace)
  const $from = afterSpace ? state.doc.resolve(to) : selection.$from
  const { parent, parentOffset } = $from
  if (!parent.inlineContent || parent.type.spec.code ||
      [...(state.storedMarks ?? []), ...($from.nodeBefore?.marks ?? [])].some(m => m.type.spec.code || m.type.name === 'link')) return
  const start = Math.max(0, parentOffset - suggestionLookback)
  const before = parent.textBetween(start, parentOffset, '', '\uFFFC')
  if (/\[\[[^\[\]]*$/u.test(before)) return
  // A tag starts a word, never a URL fragment, a Markdown heading or a color in an attribute.
  // Matching quote pairs let a draft such as artigo #"Direito Civil" keep
  // its literal quotes inside a curly-quoted tag.
  const match = /(?:^|[\s(\[{"'“‘\uFFFC])(#(?:"[^"\uFFFC]*"?|“[^”\uFFFC]*”?|[\p{L}\p{M}\p{N}_/-]*))$/u.exec(before)
  if (!match || (start && match[1] === before)) return
  const text = match[1]
  const offset = parentOffset - text.length
  if (before.slice(0, -text.length).endsWith('](') ||
      parent.rangeHasMark(offset, parentOffset, state.schema.marks.code) ||
      parent.rangeHasMark(offset, parentOffset, state.schema.marks.link)) return
  const quoted = text[1] === '"' || text[1] === '“'
  const closed = quoted && text.length > 2 && text.endsWith(text[1] === '"' ? '"' : '”')
  const path = text.slice(quoted ? 2 : 1, closed ? -1 : undefined)
  let complete = (quoted ? closed : /[\p{L}]/u.test(path)) && !!path.trim()
  if (complete) {
    try { tagParts(path) } catch { complete = false }
  }
  return { from: to - text.length, to, text, path, quoted, closed, complete }
}

export function inlinePositions(doc: PMNode, tag: Tag) {
  const ids = new Set([tag.id, ...tag.aliases ?? []])
  const positions: number[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'inlineTag' && ids.has(node.attrs.id)) positions.push(pos)
  })
  return positions
}

export function visitInlineTag(editor: Editor, tag: Tag, backwards = false) {
  if (editor.isDestroyed) return
  const { state, view } = editor
  const positions = inlinePositions(state.doc, tag)
  if (!positions.length) return
  const at = state.selection.from
  const next = backwards ? positions.findLast(pos => pos < at) ?? positions.at(-1)!
    : positions.find(pos => pos > at) ?? positions[0]
  view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, next)).scrollIntoView())
  view.focus()
}

export interface ResolvedTag { id: string; path: string }
export function canInsertTag(state: EditorState) {
  const { $to } = state.selection
  return state.selection instanceof TextSelection && $to.parent.inlineContent && !$to.parent.type.spec.code &&
    !$to.marks().some(m => m.type.spec.code || m.type.name === 'link') &&
    $to.parent.canReplaceWith($to.index(), $to.index(), state.schema.nodes.inlineTag)
}

// A tag added through the dialog goes after a selection, preserving the text.
export function insertTagAtCursor(editor: Editor, tag: ResolvedTag) {
  if (editor.isDestroyed || !editor.isEditable || !canInsertTag(editor.state))
    throw Error(t('Posicione o cursor em um trecho de texto editável para inserir a tag.'))
  const { state, view } = editor
  const { to, $to } = state.selection
  const before = $to.nodeBefore?.text
  const tr = closeHistory(state.tr)
  if (before && /\S$/u.test(before)) tr.insertText(' ', to)
  const at = tr.mapping.map(to)
  tr.insert(at, state.schema.nodes.inlineTag.create(tag)).insertText(' ', at + 1)
  tr.setSelection(TextSelection.create(tr.doc, at + 2))
  view.dispatch(tr.scrollIntoView())
  view.dispatch(closeHistory(editor.state.tr))
}

// The database assigns the ID asynchronously. Keep the editor responsive and
// map only the original token while the user continues typing or undoes it.
export async function finishTypedTag(editor: Editor, query: TypingTag, headerOnly: boolean,
  resolve: () => Promise<ResolvedTag>, hasSpace = false) {
  if (editor.isDestroyed || !editor.isEditable) return
  let { from, to } = query
  if (to > editor.state.doc.content.size || editor.state.doc.textBetween(from, to, '', '\uFFFC') !== query.text) return
  if (!hasSpace) editor.view.dispatch(editor.state.tr.insertText(' ', to).scrollIntoView())
  const original = editor.state.doc.slice(from, to)
  let end = to + 1
  const track = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      from = tr.mapping.map(from, 1)
      to = tr.mapping.map(to, -1)
      end = tr.mapping.map(end, -1)
    }
  }
  editor.on('transaction', track)
  try {
    const tag = await resolve()
    if (editor.isDestroyed || !editor.isEditable) return
    const { state, view } = editor
    if (from >= to || end !== to + 1 || end > state.doc.content.size ||
        !state.doc.resolve(to).nodeAfter?.text?.startsWith(' ') || !original.eq(state.doc.slice(from, to))) return
    const tr = closeHistory(state.tr)
    if (headerOnly) {
      tr.delete(from, end)
    } else {
      const marks = state.doc.resolve(from).nodeAfter?.marks.filter(m => !m.type.spec.code && m.type.name !== 'link')
      tr.replaceWith(from, to, state.schema.nodes.inlineTag.create(tag, null, marks))
    }
    view.dispatch(tr.setMeta('typedTag', true))
    view.dispatch(closeHistory(editor.state.tr))
  } finally { editor.off('transaction', track) }
}
