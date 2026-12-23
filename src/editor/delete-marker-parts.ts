import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { depthBefore, hasUnmarkedIndent, headBase } from './list-depth'
import { taskReplacesMarker } from './list-task-checkbox'
import { listKindAt, removedMarkerGutters, toggleSingleMarker } from './lists'
import { MarkerTextSelection, selectedMarkerParts } from './marker-text-selection'

// The selected indent is the whole space before the text. A parent still
// supplies its children's margin, so move only its first line to the left.
function clearLineIndent(tr: Transaction) {
  const { $from } = tr.selection
  const owner = $from.node(-1)
  const grouped = owner.type.name === 'unmarkedItem' && $from.index(-1) === 0
  const depth = $from.depth - Number(grouped)
  const inherited = depthBefore($from, depth)
  const pos = $from.before(depth)
  if (!grouped && !inherited) {
    if ($from.parent.attrs.indent) tr.setNodeAttribute(pos, 'indent', 0)
    return
  }
  if (grouped && owner.childCount > 1) {
    if (owner.attrs.headMarkerSpace) tr.setNodeAttribute(pos, 'headMarkerSpace', null)
    tr.setNodeAttribute(pos, 'lineIndent', -headBase(owner, inherited))
    return
  }
  const block = $from.parent
  const plain = block.type.create({ ...block.attrs, indent: 0 }, block.content, block.marks)
  // A continuation can borrow several levels from its enclosing list.
  const row = inherited ? tr.doc.type.schema.nodes.unmarkedItem.create({ itemIndent: -inherited }, plain) : plain
  tr.replaceWith(pos, $from.after(depth), row)
  tr.setSelection(TextSelection.create(tr.doc, pos + 1 + Number(!!inherited)))
}

/** Delete a single selected prefix and any highlighted characters together.
 * Plain text ranges and selections spanning blocks keep their usual commands. */
export function deleteMarkerParts(view: EditorView): boolean {
  const { state } = view
  const { selection } = state
  if (!view.editable || !(selection instanceof MarkerTextSelection)) return false
  const { $from, $to } = selection
  if ($from.parentOffset || !$from.sameParent($to)) return false
  const parts = selectedMarkerParts(selection, $from.before())
  if (!parts || !(parts.marker || parts.task || parts.indent)) return false

  const tr = state.tr.setSelection(TextSelection.create(state.doc, selection.from, selection.to))
  const kind = listKindAt($from)
  if (kind) {
    const removeBox = parts.task && $from.node(-1).attrs.taskChecked != null
    const removeMarker = kind === 'taskList' ? parts.task :
      parts.marker || (removeBox && kind === 'bulletList' && taskReplacesMarker(view.dom, true))
    if (!removeBox && !removeMarker) return false
    if (removeBox) tr.setNodeAttribute($from.before(-1), 'taskChecked', null)
    if (removeMarker && !toggleSingleMarker(state, tr, kind, removedMarkerGutters({ state, view }, { keepTaskGutter: true }))) return false
  } else if (!parts.indent || !hasUnmarkedIndent(state.doc.resolve($from.before()))) return false

  if (!tr.selection.empty) tr.deleteSelection()
  // Removing one half of a combined prefix keeps the other in its column.
  if (!listKindAt(tr.selection.$from)) clearLineIndent(tr)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}
