import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { pickedLinePositions } from './line-selection'
import { finishHighlight } from './highlight-selection'
import { HIGHLIGHTS } from '../shared/highlights'
import { hexColor } from './schema'
import { logicalLineAt } from './text-lines'

type Scope = 'selection' | 'line' | 'typing'
type ColorMark = 'textStyle' | 'highlight'
export type TextColorTarget = { scope: Scope; color: string | null }

function visitTextColor(state: EditorState, contextLine: boolean, kind: ColorMark,
  visit: (current: Mark | undefined, from: number, to: number) => void): Scope | null {
  const { doc, selection } = state
  const style = state.schema.marks[kind]
  const picked = pickedLinePositions(state)
  let scope: Scope = 'selection'
  let supported = false

  function visitRun(parent: PMNode, marks: readonly Mark[], from: number, to: number) {
    if (!parent.type.allowsMarkType(style) || marks.some(({ type }) =>
      type !== style && (type.excludes(style) || style.excludes(type)))) return
    supported = true
    visit(style.isInSet(marks), from, to)
  }

  function visitRange(from: number, to: number) {
    if (from === to) return
    doc.nodesBetween(from, to, (node, pos, parent) => {
      if (node.isText && parent) visitRun(parent, node.marks, Math.max(pos, from), Math.min(pos + node.nodeSize, to))
    })
  }

  if (picked.length) {
    for (const pos of picked) visitRange(pos + 1, pos + 1 + doc.nodeAt(pos)!.content.size)
  } else if (selection.empty) {
    const { $from } = selection
    if (!$from.parent.isTextblock) return null
    const { from, to } = contextLine ? logicalLineAt($from) : selection
    scope = from === to ? 'typing' : 'line'
    if (from === to) visitRun($from.parent, state.storedMarks ?? $from.marks(), from, to)
    else visitRange(from, to)
  } else {
    for (const { $from, $to } of selection.ranges) visitRange($from.pos, $to.pos)
  }
  return supported ? scope : null
}

/** A null color means no explicit color. A null target has no editable text. */
export function textColorTarget(editor: Editor, contextLine = false, kind: ColorMark = 'textStyle'): TextColorTarget | null {
  if (editor.isDestroyed || !editor.isEditable) return null
  let color: string | null | undefined
  const scope = visitTextColor(editor.state, contextLine, kind, mark => {
    if (color === 'mixed') return
    const current = hexColor(mark?.attrs.color ?? '') || null
    color = color === undefined || color === current ? current : 'mixed'
  })
  return scope ? { scope, color: color ?? null } : null
}

export function applyTextColor(editor: Editor, color: string | null, contextLine = false): boolean {
  if (color !== null) {
    color = hexColor(color)
    if (!color) return false
  }
  return applyColor(editor, color, contextLine, 'textStyle')
}

export function applyContextHighlight(editor: Editor, color: string | null): boolean {
  if (color !== null && !HIGHLIGHTS.some(entry => entry.color === color)) return false
  const target = textColorTarget(editor, true, 'highlight')
  if (!target) return false
  // As in the toolbar, only toggle off if every eligible run has this color.
  return applyColor(editor, target.color === color ? null : color, true, 'highlight')
}

function applyColor(editor: Editor, color: string | null, contextLine: boolean, kind: ColorMark) {
  if (editor.isDestroyed || !editor.isEditable) return false
  const { state } = editor
  const { tr, selection } = state
  const style = state.schema.marks[kind]
  // Color shares a mark with font family and size. Merge each text run separately.
  const scope = visitTextColor(state, contextLine, kind, (current, from, to) => {
    const attrs = { ...current?.attrs, color }
    const mark = Object.values(attrs).some(Boolean) ? style.create(attrs) : null
    if (from === to) {
      if (mark) tr.addStoredMark(mark)
      else tr.removeStoredMark(style)
    } else if (mark) tr.addMark(from, to, mark)
    else tr.removeMark(from, to, style)
  })
  if (tr.docChanged && pickedLinePositions(state).length) tr.setSelection(selection.getBookmark().resolve(tr.doc))
  if (kind === 'highlight') finishHighlight(tr, selection)
  if (tr.docChanged || tr.storedMarksSet) editor.view.dispatch(closeHistory(tr))
  return scope !== null
}
