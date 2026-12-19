import type { Editor } from '@tiptap/core'
import { closeHistory, isHistoryTransaction, undo, undoDepth } from '@tiptap/pm/history'
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { replaceChangedBlocks } from './lists'

// Each selection points to its immutable document. Keep the original position
// of this run and at most the last 100 steps, matching the editor's undo depth.
interface Moves {
  origin: Selection
  positions: Selection[]
  index: number
  depth: number
  restored: boolean
}

const moves = new WeakMap<Editor, Moves | null>()

function tablePosition(selection: Selection) {
  if (selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table') return selection.from
  if (selection instanceof CellSelection && selection.isRowSelection() && selection.isColSelection())
    return selection.$anchorCell.start(-1) - 1
}

function current(editor: Editor, target: Selection) {
  const run = moves.get(editor)
  if (!run || !run.index || editor.isDestroyed || !editor.isEditable ||
    run.restored && run.index === run.positions.length - 1) return
  const item = run.positions[run.index]
  if (target.$from.doc !== editor.state.doc || item.$from.doc !== editor.state.doc) return
  const table = tablePosition(item)
  if (table !== undefined ? table !== tablePosition(target) : !item.eq(target)) return
  if (table === undefined && !(target instanceof NodeSelection) && !target.eq(editor.state.selection)) return
  return run
}

// Selection-only changes (including Escape and recovering a selection) leave
// the run intact. Ordinary edits end it. Native undo/redo can revisit only a
// neighboring document we actually recorded, even with repeated content.
function followHistory({ editor, transaction }: { editor: Editor; transaction: Transaction }) {
  const run = moves.get(editor)
  if (!run || run.positions[run.index].$from.doc === editor.state.doc) return
  moves.set(editor, null)
  if (!isHistoryTransaction(transaction) || transaction.before !== run.positions[run.index].$from.doc) return
  const depth = undoDepth(editor.state)
  if (Math.abs(depth - run.depth) !== 1) return
  const index = run.index + depth - run.depth
  const item = run.positions[index]
  if (!item || !editor.state.doc.eq(item.$from.doc)) return
  run.positions[index] = item.getBookmark().resolve(editor.state.doc)
  moves.set(editor, { ...run, index, depth })
}

function commit(editor: Editor, source: Selection, tr: Transaction, run?: Moves, restored = false) {
  if (editor.isDestroyed || !editor.isEditable || !tr.docChanged ||
    source.$from.doc !== editor.state.doc || tr.before !== editor.state.doc) return
  if (!moves.has(editor)) {
    moves.set(editor, null)
    editor.on('transaction', followHistory)
  }
  const positions = run ? run.positions.slice(Math.max(0, run.index - 99), run.index + 1) : [source]
  editor.view.dispatch(closeHistory(tr))
  if (editor.isDestroyed || editor.state.doc !== tr.doc) return
  positions.push(tr.selection)
  moves.set(editor, { origin: run?.origin ?? source, positions, index: positions.length - 1,
    depth: undoDepth(editor.state), restored })
  // Subsequent typing must never become part of the move.
  editor.view.dispatch(closeHistory(editor.state.tr))
}

export function recordMove(editor: Editor, source: Selection, transaction: Transaction) {
  commit(editor, source, transaction, current(editor, source))
}

// A user can drag without selecting the object first. After redo the native
// bookmark may also refer to a neighboring caret. Prefer the recorded range
// for a confirmed move event, leaving every other history command untouched.
export function restoreMoveSelection(editor: Editor, tr: Transaction, action: 'undo' | 'redo') {
  const run = moves.get(editor)
  if (!run || tr.before !== run.positions[run.index].$from.doc) return false
  const item = run.positions[run.index + (action === 'undo' ? -1 : 1)]
  if (!item || !tr.doc.eq(item.$from.doc)) return false
  tr.setSelection(item.getBookmark().resolve(tr.doc))
  return true
}

export function moveHistory(editor: Editor, target: Selection) {
  const run = current(editor, target)
  if (!run) return
  return {
    count: run.index,
    undo() {
      if (current(editor, target) !== run) return
      undo(editor.state, tr => {
        if (restoreMoveSelection(editor, tr, 'undo')) editor.view.dispatch(tr)
      })
    },
    restore() {
      if (current(editor, target) !== run) return
      const tr = editor.state.tr
      replaceChangedBlocks(tr, run.origin.$from.doc)
      tr.setSelection(run.origin.getBookmark().resolve(tr.doc))
      commit(editor, target, tr.scrollIntoView(), run, true)
    },
  }
}
