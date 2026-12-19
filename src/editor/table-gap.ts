import { GapCursor } from '@tiptap/pm/gapcursor'
import { closeHistory } from '@tiptap/pm/history'
import type { ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

type Direction = -1 | 1

// The gap is just a selection. Undo and tab restoration can return to the
// exact cell, even when a card next to a textblock has no native gap stop.
export class TableGap extends GapCursor {
  constructor($pos: ResolvedPos, readonly origin: number, readonly direction: Direction, readonly besideObject: boolean) {
    super($pos)
  }

  getBookmark() {
    return TextSelection.create(this.$head.doc, this.origin).getBookmark()
  }
}

export function startGapParagraph(tr: Transaction) {
  if (!(tr.selection instanceof TableGap)) return false
  const { $head } = tr.selection
  const paragraph = tr.doc.type.schema.nodes.paragraph
  if (!$head.parent.canReplaceWith($head.index(), $head.index(), paragraph)) return false
  closeHistory(tr).insert($head.pos, paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, $head.pos + 1))
  return true
}

export function writeInGap(view: EditorView, text = '') {
  if (!view.editable || !(view.state.selection instanceof TableGap)) return false
  const tr = view.state.tr
  if (!startGapParagraph(tr)) return false
  if (text) tr.insertText(text)
  view.dispatch(tr.scrollIntoView())
  return true
}

export function gapKey(view: EditorView, gap: TableGap, key: string) {
  if (key === 'Enter') return writeInGap(view)
  if (key === 'Delete' || key === 'Backspace') return true
  const toward = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 :
    key === 'ArrowDown' || key === 'ArrowRight' ? 1 : 0
  const { doc, tr } = view.state
  if (key === 'Escape' || toward === -gap.direction) {
    view.dispatch(tr.setSelection(TextSelection.create(doc, gap.origin)).scrollIntoView())
    return true
  }
  if (!toward) return false
  if (gap.besideObject) {
    const edge = toward < 0 ? gap.head : gap.head + gap.$head.nodeAfter!.nodeSize
    const next = Selection.findFrom(doc.resolve(edge), toward)
    if (next) view.dispatch(tr.setSelection(next instanceof NodeSelection
      ? new TableGap(next.$from, gap.origin, toward, true) : next).scrollIntoView())
  }
  return true
}
