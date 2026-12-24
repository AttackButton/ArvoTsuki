import type { Node as PMNode, Slice } from '@tiptap/pm/model'
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state'
import type { HeadingEnds } from './heading-boundary'
import { headingSectionEnd, readHeadingFolds, recordFoldTransfer } from './heading-fold'
import { isMovableHead } from './list-depth'

// The clipboard may split a list or change its indentation. Count the
// actual blocks, independent of wrappers, marker widths and text lengths.
function blocks(doc: PMNode, from: number, to: number) {
  const rows: { pos: number; end: number; kind: string }[] = []
  doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!node.isTextblock && !node.isLeaf) return
    if (!index && parent?.type.name === 'unmarkedItem' && isMovableHead(parent, 1)) return false
    const heading = node.type.name === 'heading'
    const item = !heading && !index && parent?.type.name === 'listItem'
    rows.push({ pos: item ? pos - 1 : pos, end: pos + node.nodeSize,
      kind: heading ? 'h' : item ? 'l' : node.attrs.foldGroup ? 'p' : '' })
    return false
  })
  return rows
}

function selected(selection: Selection, pos: number) {
  const start = pos + 1
  return selection.ranges.some(({ $from, $to }) => $from.pos <= start && $to.pos > start)
}

export function includesFold(state: EditorState, selection: Selection) {
  return readHeadingFolds(state).some(pos => selected(selection, pos))
}

// Store the end of every closed heading, even when it is the natural end
// in the source. At the destination more paragraphs may follow that title.
export function writeClipboardFolds(state: EditorState, selection: Selection, dom: HTMLElement, serialized: Slice) {
  if (!readHeadingFolds(state).length) return
  const slice = dom.querySelector('[data-pm-slice]')
  if (!slice || !includesFold(state, selection)) return
  const closed = new Set(readHeadingFolds(state))
  const entries: string[] = []
  let count = 0
  for (const { $from, $to } of selection.ranges.toSorted((a, b) => a.$from.pos - b.$from.pos)) {
    const rows = blocks(state.doc, $from.pos, $to.pos)
    // A closed outline omits the two unselected edges of an open text
    // range, even when the last position is the start of an empty line.
    if (!serialized.openStart && $from.parent.isTextblock && $from.parentOffset &&
        $from.parentOffset === $from.parent.content.size) rows.shift()
    if (!serialized.openEnd && $to.parent.isTextblock && !$to.parentOffset) rows.pop()
    for (const [i, row] of rows.entries()) {
      if (row.kind !== 'h' || !closed.has(row.pos) || !selected(selection, row.pos)) continue
      const end = headingSectionEnd(state, row.pos)!
      let after = i + 1
      while (after < rows.length && rows[after].pos < end) after++
      if (after > i + 1) entries.push(row.kind + (count + i) + '-' + (count + after))
    }
    count += rows.length
  }
  if (entries.length) slice.setAttribute('data-outline-folds', [count, ...entries].join('.'))
}

export function recordCutFolds(state: EditorState, selection: Selection, tr: Transaction) {
  const ends: HeadingEnds = {}
  for (const pos of readHeadingFolds(state)) {
    if (selected(selection, pos)) ends[pos] = headingSectionEnd(state, pos)!
  }
  recordFoldTransfer(tr, ends, false)
}

// Read only block indices from the hint. Resolve them inside the actual
// sanitized insertion, after adapting markers, never in the rest of the note.
export function pasteClipboardFolds(tr: Transaction, from: number, to: number, hint: string) {
  const rows = blocks(tr.doc, from, to)
  if (hint.length > 32 * rows.length) return
  const [count, ...entries] = hint.split('.')
  if (count !== String(rows.length) || entries.length > rows.length) return
  const ends: HeadingEnds = {}
  for (const entry of entries) {
    const match = /^([hlp])(\d+)-(\d+)$/.exec(entry)
    if (!match) return
    const index = Number(match[2]), after = Number(match[3])
    const row = rows[index]
    if (row?.kind !== match[1] || after <= index + 1 || after > rows.length) return
    // Older copies can mix heading, list and passage entries.
    if (row.kind !== 'h') continue
    // Include closing tokens of a last list, quote or table. Stop before
    // any existing children attached to the last inserted item.
    let end = rows[after - 1].end
    const at = tr.doc.resolve(end)
    for (let depth = at.depth; depth && end === at.end(depth) && end < to; depth--)
      end = at.after(depth)
    if (row.pos < from || end > to) return
    ends[row.pos] = end
  }
  recordFoldTransfer(tr, ends, true)
}
