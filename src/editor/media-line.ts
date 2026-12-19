import { closeHistory } from '@tiptap/pm/history'
import { EditorState, NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { indentExceedsLimit, isMediaHead } from './list-depth'
import type { IndentTarget } from './pending-list'

/** Paragraph commands work on the object's logical line. Compose the changes
 * into one undo step and restore the object selection for repeated shortcuts. */
export function editObjectLine(editor: IndentTarget, command: (target: IndentTarget) => boolean, checkMarkerDepth = false): boolean {
  const selection = editor.state.selection
  if (!(selection instanceof NodeSelection) || !selection.node.isAtom) return command(editor)
  const { $from, node } = selection
  const tr = editor.state.tr
  let caret = selection.from
  if (node.isBlock) {
    if (isMediaHead($from.parent, $from.index())) {
      caret = $from.start() + 1
    } else {
      const { paragraph, unmarkedItem } = editor.state.schema.nodes
      const wrapper = unmarkedItem.create(null, [paragraph.create(), node])
      if (!$from.parent.canReplaceWith($from.index(), $from.index() + 1, wrapper.type)) return false
      tr.replaceWith(selection.from, selection.to, wrapper)
      caret += 2
    }
  } else if (!$from.parent.isTextblock) return false
  const state = EditorState.create({ doc: tr.doc, selection: TextSelection.create(tr.doc, caret) })
  let blocked = false
  function dispatch(edit: Transaction) {
    if (checkMarkerDepth && indentExceedsLimit(edit.before, edit.doc)) {
      blocked = true
      return
    }
    for (const step of edit.steps) tr.step(step)
    const $head = tr.doc.resolve(edit.selection.from)
    let pos = node.isBlock ? $head.after() : $head.pos
    // A card returning to the left margin needs no HTML wrapper. An original
    // heading, formatted head or additional child still carries information.
    if (node.isBlock && $head.depth > 1) {
      const owner = $head.node(-1)
      if (owner.type.name === 'unmarkedItem' && owner.childCount === 2 &&
          !owner.attrs.itemIndent && !owner.attrs.lineIndent && !owner.attrs.markerGutter &&
          owner.firstChild!.eq(editor.state.schema.nodes.paragraph.create())) {
        pos = $head.before(-1)
        tr.replaceWith(pos, pos + owner.nodeSize, node)
      }
    }
    tr.setSelection(NodeSelection.create(tr.doc, pos))
    editor.view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return command({ state, view: { dispatch } }) && !blocked
}
