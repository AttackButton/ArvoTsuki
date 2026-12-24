import type { Command, Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { pickedLinePositions } from './line-selection'
import { finishHighlight } from './highlight-selection'
import { HIGHLIGHTS } from '../shared/highlights'
import { normalizeTextColor as hexColor } from '../shared/text-colors'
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
  return selectionColorTarget(editor.state, contextLine, kind)
}

/** Read the selection without treating a temporary write lock as a change of formatting. */
export function selectionColorTarget(state: EditorState, contextLine = false, kind: ColorMark = 'textStyle'): TextColorTarget | null {
  let color: string | null | undefined
  const scope = visitTextColor(state, contextLine, kind, mark => {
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
  if (editor.isDestroyed || !editor.isEditable) return false
  const { state } = editor
  const tr = state.tr
  const supported = applyColor(state, tr, color, contextLine, 'textStyle')
  if (tr.docChanged || tr.storedMarksSet) editor.view.dispatch(closeHistory(tr))
  return supported
}

export function applyContextHighlight(editor: Editor, color: string | null): boolean {
  return applyHighlight(editor, color, true)
}

export function applyHighlight(editor: Editor, color: string | null, contextLine = false): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false
  return editor.commands.command(highlightCommand(color, contextLine))
}

// The toolbar and keyboard must skip inline objects even in a mixed selection.
export function highlightCommand(color: string | null, contextLine = false): Command {
  return ({ state, tr, dispatch }) => {
    if (color !== null && !HIGHLIGHTS.some(entry => entry.color === color)) return false
    const target = selectionColorTarget(state, contextLine, 'highlight')
    if (!target || !dispatch) return !!target
    const firstStep = tr.steps.length
    applyColor(state, tr, target.color === color ? null : color, contextLine, 'highlight')
    finishHighlight(tr, state.selection, firstStep)
    if (contextLine) closeHistory(tr)
    return true
  }
}

function applyColor(state: EditorState, tr: Transaction, color: string | null, contextLine: boolean, kind: ColorMark) {
  const { selection } = state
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
  return scope !== null
}
