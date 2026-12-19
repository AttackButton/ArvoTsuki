import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, type EditorState } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import { pickedLinePositions, selectedLines } from './line-selection'
import { isList } from './list-depth'
import { TableGroupSelection } from './table-group-selection'
import { pickedTableArea } from './table-ranges'

type Alignment = 'left' | 'center' | 'right' | 'justify'
type Visit = (node: PMNode, pos: number) => void

function visitTargets(state: EditorState, cell: Visit, paragraph: Visit, groupLists = true) {
  const { doc, selection } = state
  if (selection instanceof CellSelection) {
    // A Ctrl selection is represented by a single anchor and an exact union
    // of tracks. Its bounding rectangle would include unselected cells.
    const area = pickedTableArea(state)
    if (area) {
      for (const offset of area.cells) cell(area.table.nodeAt(offset)!, area.tablePos + 1 + offset)
    } else selection.forEachCell(cell)
    return 'cells'
  }
  if (selection instanceof TableGroupSelection ||
      selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table') {
    for (const { $from } of selection.ranges) {
      $from.nodeAfter!.descendants((node, offset) => {
        if (node.type.spec.tableRole === 'row') return true
        cell(node, $from.pos + 1 + offset)
        return false
      })
    }
    return 'cells'
  }
  const here = cellAround(selection.$from)
  if (!here || here.pos !== cellAround(selection.$to)?.pos) return
  if (selection.empty && !pickedLinePositions(state).length) {
    cell(here.nodeAfter!, here.pos)
    return 'cell'
  }
  const lines = selectedLines(state)
  if (!lines.length) return
  // Horizontal alignment belongs to the outer list, including its subitems.
  // Justification remains a paragraph command even inside a list.
  const lists = new Set<number>()
  let prose = false
  for (const pos of lines) {
    const $line = doc.resolve(pos)
    let depth = here.depth + 2
    while (depth <= $line.depth && !isList($line.node(depth).type.name)) depth++
    if (!groupLists || depth > $line.depth || cellAround($line)?.pos !== here.pos) {
      paragraph($line.nodeAfter!, pos)
      prose = true
    } else {
      const start = $line.before(depth)
      if (!lists.has(start)) visitParagraphs($line.node(depth), start, paragraph)
      lists.add(start)
    }
  }
  return !prose && lists.size === 1 ? 'list' : 'text'
}

function visitParagraphs(container: PMNode, pos: number, visit: Visit) {
  container.descendants((node, offset) => {
    if (node.type.spec.tableRole === 'table') return false
    if (node.type.name === 'paragraph' || node.type.name === 'heading') visit(node, pos + 1 + offset)
    return !node.isTextblock
  })
}

export function tableAlignment(state: EditorState): {
  scope: 'cell' | 'cells' | 'text' | 'list'
  value: Alignment | 'mixed' | null
} | undefined {
  let value: Alignment | 'mixed' | null | undefined
  function read(current: Alignment | null) {
    value = value === undefined || value === current ? current : 'mixed'
  }
  const scope = visitTargets(state, (cell, pos) => {
    if (value === 'mixed') return
    let hasText = false
    visitParagraphs(cell, pos, block => {
      hasText = true
      read(block.attrs.textAlign ?? cell.attrs.align)
    })
    if (!hasText) read(cell.attrs.align)
  }, (block, pos) => {
    read(block.attrs.textAlign ?? cellAround(state.doc.resolve(pos))?.nodeAfter?.attrs.align ?? null)
  })
  if (scope) return { scope, value: value ?? null }
}

function applyAlignment(editor: Editor, value: Alignment | null) {
  if (editor.isDestroyed || !editor.isEditable) return false
  const { state } = editor
  const { tr } = state
  const scope = visitTargets(state, (cell, pos) => {
    if (value === 'justify') return
    if (cell.attrs.align !== value) tr.setNodeAttribute(pos, 'align', value)
    // A local override would otherwise hide a subsequent whole-cell command.
    visitParagraphs(cell, pos, (block, at) => {
      if (block.attrs.textAlign != null) tr.setNodeAttribute(at, 'textAlign', null)
    })
  }, (block, pos) => {
    if (block.attrs.textAlign !== value) tr.setNodeAttribute(pos, 'textAlign', value)
  }, value !== 'justify')
  if (!scope || scope === 'cell' && value === 'justify')
    return value !== null && editor.commands.setTextAlign(value)
  if (tr.docChanged) {
    if (pickedLinePositions(state).length) tr.setSelection(state.selection.getBookmark().resolve(tr.doc))
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    editor.view.dispatch(closeHistory(tr))
  }
  return true
}

export function setEditorAlignment(editor: Editor, value: Alignment) {
  return applyAlignment(editor, value)
}

export function resetTableAlignment(editor: Editor) {
  return applyAlignment(editor, null)
}
