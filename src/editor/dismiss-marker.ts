import type { Editor } from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { depthBefore, headBase, lineDepth } from './list-depth'
import { encodeMarkerGutter, MAX_INLINE_MARKER_EM } from './marker-gutter'

// The preview's padding includes both the marker column and an optional
// checkbox. Read the used CSS lengths so alignment, zoom and marker replacement
// follow the same layout the user was looking at before pressing the key.
function savedHeadSpace(editor: Editor, level: number, insidePrevious: boolean) {
  if (typeof HTMLElement === 'undefined' || !('nodeDOM' in editor.view)) return
  const { $from } = editor.state.selection
  // Headings draw the suggested label outside their own text and fold gutter.
  if ($from.parent.type.name === 'heading') return
  const line = editor.view.nodeDOM($from.before())
  if (!(line instanceof HTMLElement) || !line.hasAttribute('data-pending-marker')) return
  const style = getComputedStyle(line)
  const step = parseFloat(style.getPropertyValue('--folio-line-step'))
  const font = parseFloat(getComputedStyle(editor.view.dom).fontSize)
  const padding = parseFloat(style.paddingInlineStart)
  if (!(step > 0 && font > 0 && padding > 0)) return
  const ordinary = insidePrevious ? 0 : Math.max(1, $from.parent.attrs.indent) * step
  const extra = padding - ordinary
  if (extra <= 0.05) return
  const cm = 96 / 2.54
  const gapCm = Math.max(0, (extra - MAX_INLINE_MARKER_EM * font) / cm)
  return level + ' ' + encodeMarkerGutter((extra - gapCm * cm) / font, gapCm)
}

export function dismissMarkerAtCursor(editor: Editor, tr: Transaction, level: number, insidePrevious: boolean): void {
  const selection = tr.selection
  if (!(selection instanceof TextSelection)) return
  const { $from } = selection
  const line = $from.parent
  const pos = $from.before()
  const owner = $from.node(-1)
  const grouped = owner.type.name === 'unmarkedItem' && $from.index(-1) === 0
  const target = level + 1
  const delta = target - lineDepth(tr.doc.resolve(pos), line)
  const marks = tr.storedMarks
  const space = savedHeadSpace(editor, target, insidePrevious) ?? null
  if (grouped) {
    // The group's existing gutter also carries its children. Save the additional
    // width on the head alone so none of the following lines have to move.
    if (space !== owner.attrs.headMarkerSpace) tr.setNodeAttribute($from.before(-1), 'headMarkerSpace', space)
    if (delta) tr.setNodeAttribute($from.before(-1), 'lineIndent', target - headBase(owner, depthBefore($from, $from.depth - 1)))
  } else if (space) {
    const head = line.type.create({ ...line.attrs, indent: line.attrs.indent + delta }, line.content, line.marks)
    const wrapper = tr.doc.type.schema.nodes.unmarkedItem.create({ headMarkerSpace: space }, head)
    tr.replaceWith(pos, $from.after(), wrapper)
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + 1, selection.head + 1))
  } else if (delta) {
    tr.setNodeAttribute(pos, 'indent', line.attrs.indent + delta)
  }
  tr.setStoredMarks(marks)
}
