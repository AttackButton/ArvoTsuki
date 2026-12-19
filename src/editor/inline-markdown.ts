import { Extension, InputRule } from '@tiptap/core'
import { Slice, type MarkType, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { Step } from '@tiptap/pm/transform'
import { preferredHighlight } from '../shared/highlights'
import { defaultMarkdownTrimSpaces, type MarkdownInlineMark } from '../shared/markdown-typing'
import type { TypingPreferences } from './markdown-typing'

const delimiters: Record<MarkdownInlineMark, readonly string[]> = {
  bold: ['**', '__'], italic: ['*', '_'], underline: ['++'], strike: ['~~'], highlight: ['=='], code: ['`'],
}

function escaped(text: string, pos: number) {
  let start = pos
  while (start > 0 && text[start - 1] === '\\') start--
  return (pos - start) % 2 !== 0
}

/** Each delimiter must be a complete run. In particular the first closing
 * asterisk of **bold** must never consume half its opening delimiter. */
function openingDelimiter(text: string, delimiter: string) {
  const char = delimiter[0]
  const close = text.length - delimiter.length
  if (!text.endsWith(delimiter) || text[close - 1] === char || escaped(text, close)) return -1
  let open = text.slice(0, close).lastIndexOf(delimiter)
  while (open >= 0 && escaped(text, open))
    open = open ? text.lastIndexOf(delimiter, open - 1) : -1
  if (open < 0 || text[open - 1] === char || text[open + delimiter.length] === char) return -1
  if (open && char !== '`' && /[\p{L}\p{N}_]/u.test(text[open - 1])) return -1
  const inside = text.slice(open + delimiter.length, close)
  return inside.trim() && !/[\r\n]/.test(inside) ? open : -1
}

function formatDelimited(tr: Transaction, from: number, to: number, delimiter: string, mark: MarkType,
  trim: boolean, attributes?: { color: string }) {
  const contentFrom = from + delimiter.length
  const contentTo = to - delimiter.length
  const content = tr.doc.textBetween(contentFrom, contentTo)
  let excluded = false
  tr.doc.nodesBetween(contentFrom, contentTo, node => {
    if (node.marks.some(other => other.type !== mark && other.type.excludes(mark))) excluded = true
  })
  if (excluded) return null
  tr.delete(contentTo, to).delete(from, contentFrom)
  // Whitespace is user content. Only the marked range changes.
  const leading = trim ? content.length - content.trimStart().length : 0
  const end = trim ? content.trimEnd().length : content.length
  tr.addMark(from + leading, from + end, mark.create(attributes))
  tr.removeStoredMark(mark)
}

interface StarPrefix {
  kind: 'bullet' | 'italic'
  doc: Node
  start: number
  literalEnd: number
  undo: Step[]
}

const starBullet = new PluginKey<StarPrefix | null>('folioStarBullet')

function rememberStar(tr: Transaction, literalEnd: number, kind: StarPrefix['kind']) {
  const undo = tr.steps.map((step, index) => step.invert(tr.docs[index])).reverse()
  tr.setMeta(starBullet, { kind, doc: tr.doc, start: tr.selection.from, literalEnd, undo } satisfies StarPrefix)
}

/** At line start "* " immediately creates a bullet. Keep its conversion
 * reversible while typing in this line in case the user closes an italic span. */
export function rememberStarBullet(tr: Transaction, literalEnd: number) {
  rememberStar(tr, literalEnd, 'bullet')
}

export const TypedStarBullet = Extension.create({
  name: 'typedStarBullet',
  addProseMirrorPlugins() {
    return [new Plugin<StarPrefix | null>({ key: starBullet, state: {
      init: () => null,
      apply(tr, previous, state) {
        const next = tr.getMeta(starBullet)
        if (next !== undefined) return next
        if (!previous || tr.getMeta('blur') || !tr.selection.empty) return null
        if (!tr.docChanged) return tr.selection.eq(state.selection) ? previous : null
        const { $from } = tr.selection
        if (previous.start > $from.pos || !$from.sameParent(tr.doc.resolve(previous.start))) return null
        // A space after a closing asterisk leaves the interpreted paragraph
        // settled. A word immediately after it may still be emphasis in a bullet.
        if (previous.kind === 'italic' && previous.start < $from.pos &&
            /^\s/.test(tr.doc.textBetween(previous.start, previous.start + 1))) return null
        return previous
      },
    } })]
  },
})

/** Restore the original marker, neighboring items and paragraph attributes.
 * Only do this when removing the typed span reproduces the exact bullet
 * document. An edit elsewhere must never be undone by closing an asterisk. */
function restoreStarPrefix(tr: Transaction, prefix: StarPrefix, end: number) {
  if (end <= prefix.start || !tr.doc.resolve(prefix.start).sameParent(tr.doc.resolve(end))) return null
  const typed = tr.doc.slice(prefix.start, end)
  const text = typed.content.textBetween(0, typed.size, '\n', '\n')
  const bullet = prefix.kind === 'bullet'
  // A second asterisk opens bold in the real bullet. A word touching the
  // first asterisk and followed by its own closing asterisk opens italic.
  const double = !bullet && text === '*'
  if (!double) {
    if (!bullet && (!/^\S/.test(text) || !/\s$/.test(prefix.doc.textBetween(prefix.start - 1, prefix.start)))) return null
    if (openingDelimiter((bullet ? '* ' : '*') + text, '*') !== 0) return null
  }
  if (!tr.doc.replace(prefix.start, end, Slice.empty).eq(prefix.doc)) return null
  tr.delete(prefix.start, end)
  for (const step of prefix.undo) tr.step(step)
  tr.replace(prefix.literalEnd, prefix.literalEnd, typed)
  const to = prefix.literalEnd + typed.size
  tr.setSelection(TextSelection.create(tr.doc, to)).setMeta(starBullet, null)
  return double ? 'bold' : { from: prefix.literalEnd - (bullet ? 2 : 1), to }
}

export function inlineTypingRules(key: MarkdownInlineMark, mark: MarkType, preferences?: TypingPreferences,
  getHighlightColor?: () => string | undefined) {
  return delimiters[key].map(delimiter => new InputRule({
    find: text => text.endsWith(delimiter) ? { index: text.length - delimiter.length, text: delimiter } : null,
    handler({ state, range }) {
      const tr = state.tr
      const $end = tr.doc.resolve(range.to)
      const text = $end.parent.textBetween(0, $end.parentOffset, '\n', '\n')
      const open = openingDelimiter(text, delimiter)
      const prefix = key === 'italic' && delimiter === '*' && starBullet.getState(state)
      const span = open >= 0 ? { from: range.to - text.length + open, to: range.to }
        : prefix ? restoreStarPrefix(tr, prefix, range.to) : null
      if (!span) return null
      if (span === 'bold') return
      const trim = preferences?.()?.trimSpaces?.[key] ?? defaultMarkdownTrimSpaces[key]
      const result = formatDelimited(tr, span.from, span.to, delimiter, mark, trim,
        key === 'highlight' ? { color: preferredHighlight(getHighlightColor?.()) } : undefined)
      if (result !== null && open < 0 && prefix && prefix.kind === 'bullet') rememberStar(tr, range.to, 'italic')
      return result
    },
  }))
}
