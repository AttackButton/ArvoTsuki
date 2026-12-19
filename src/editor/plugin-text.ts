import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { DisjointTextSelection } from './disjoint-text-selection'
import { pickedLinePositions } from './line-selection'
import { spanForTextSelection } from './marker-text-selection'

interface PluginTextContext {
  selection?: string
  canInsert: boolean
  canReplace: boolean
}

export function pluginTextContext(editor: Editor): PluginTextContext {
  const blocked = { canInsert: false, canReplace: false }
  if (editor.isDestroyed) return blocked
  const { doc, selection } = editor.state
  if (selection.ranges.length !== 1 || pickedLinePositions(editor.state).length) return blocked
  const span = selection instanceof TextSelection ? spanForTextSelection(selection)
    : selection instanceof DisjointTextSelection ? selection.spans[0] : undefined
  if (!span || span.wholeBlock || [span.fromParts, span.toParts].some(p => p?.marker || p?.task || p?.indent))
    return blocked
  const { $from, $to, from, to } = selection
  if (!$from.parent.isTextblock || !$to.parent.isTextblock) return blocked
  if (selection.empty) return { canInsert: editor.isEditable, canReplace: false }
  let hasObject = false
  const text = doc.textBetween(from, to, '\n', node => {
    if (node.type.name === 'hardBreak') return '\n'
    hasObject = true
    return ''
  })
  if (hasObject || !text) return blocked

  // A plain-text result has no way to map mixed formatting or link targets
  // onto the new text. Only replace within a single run of identical marks.
  const first = $from.nodeAfter
  return { selection: text, canInsert: false, canReplace: editor.isEditable &&
    $from.sameParent($to) && !!first?.isText && first.nodeSize >= to - from }
}

export function applyPluginText(editor: Editor, type: 'insertText' | 'replaceSelection', text: string): boolean {
  const context = pluginTextContext(editor)
  if (type === 'insertText' ? !context.canInsert : !context.canReplace) return false
  if (!text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(text)) return false
  const { schema, selection, storedMarks, tr } = editor.state
  const { $from, from, to } = selection
  const marks = selection.empty ? storedMarks ?? $from.marks() : $from.nodeAfter!.marks
  const value = text.replace(/\r\n?/g, '\n')
  if (context.selection === value) return true
  const nodes: PMNode[] = []
  if ($from.parent.type.spec.code) nodes.push(schema.text(value))
  else {
    if (value.includes('\n') && marks.some(mark => mark.type.spec.code)) return false
    for (const [index, line] of value.split('\n').entries()) {
      if (index) nodes.push(schema.nodes.hardBreak.create(null, null, marks))
      if (line) nodes.push(schema.text(line, marks))
    }
  }
  closeHistory(tr).replaceWith(from, to, nodes)
  tr.setSelection(TextSelection.create(tr.doc, from + value.length))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}
