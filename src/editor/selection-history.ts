import { sharedUndo } from './split-editors'
import { headingPrefix } from './heading-prefix'
import type { AnyExtension, ExtensionConfig } from '@tiptap/core'
import { closeHistory, redo, undo } from '@tiptap/pm/history'
import { AllSelection, NodeSelection, Plugin, PluginKey, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection, tableEditingKey } from '@tiptap/pm/tables'
import { pickedLinePositions } from './line-selection'
import { lastMediaPick, MediaRangeSelection } from './media-range-selection'
import { TableGroupSelection } from './table-group-selection'
import { tablePick, tableSelectionGesture, type Picked } from './table-ranges'

type Direction = 'undo' | 'redo'
type Position = Pick<EditorState, 'selection' | 'storedMarks'> & {
  media: number | null
  table: Picked | null
}
type SelectionHistory = Record<Direction, readonly Position[]> & { gesture?: object }

// Selection steps only belong to this immutable document, never to the file
// history. A change to the document releases both stacks immediately.
const pending = new PluginKey<SelectionHistory>('folioSelectionHistory')
const empty: SelectionHistory = { undo: [], redo: [] }
const maxSteps = 100

function position(state: EditorState): Position {
  return {
    selection: state.selection, storedMarks: state.storedMarks,
    media: lastMediaPick.getState(state) ?? null, table: tablePick.getState(state) ?? null,
  }
}

function applyPosition(tr: Transaction, value: Position) {
  return tr.setSelection(value.selection).setStoredMarks(value.storedMarks)
    .setMeta(lastMediaPick, value.media).setMeta(tablePick, value.table)
}

function tableSelection(selection: Selection) {
  return selection instanceof CellSelection || selection instanceof TableGroupSelection ||
    selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table'
}

// Two different sets of rows and columns can have the same anchor cell.
function samePick(a: Picked | null, b: Picked | null) {
  if (a === b) return true
  if (!a || !b || a.tablePos !== b.tablePos || a.axis !== b.axis) return false
  if (a.axis === 'table' || b.axis === 'table') return true
  return a.rectangle?.anchor === b.rectangle?.anchor && a.rectangle?.head === b.rectangle?.head &&
    a.slots?.length === b.slots?.length && (!a.slots || a.slots.every((id, i) => id === b.slots?.[i])) &&
    a.row.length === b.row.length && a.column.length === b.column.length &&
    a.row.every((id, i) => id === b.row[i]) && a.column.every((id, i) => id === b.column[i])
}

function record(history: SelectionHistory, state: EditorState, next: EditorState, gesture?: object): SelectionHistory {
  const before = position(state)
  const pick = tablePick.getState(next) ?? null
  const unchanged = (value: Position) => value.selection.eq(next.selection) && samePick(value.table, pick)
  if (unchanged(before)) return history
  const { undo } = history
  if (gesture && history.gesture === gesture && undo.length) {
    // Reversing a drag or finishing a double click can restore the original pick.
    return unchanged(undo.at(-1)!) ? { undo: undo.slice(0, -1), redo: [] } : history
  }
  return { undo: [...undo.slice(1 - maxSteps), before], redo: [], gesture }
}

// Replacing a tab destroys its editor. Keep only offsets and plain data,
// never a resolved position (which retains the entire document) or schema.
function bookmark({ selection, storedMarks, media, table }: Position) {
  return {
    // With only block cards, Selection.near would select an adjacent card.
    at: selection instanceof MediaRangeSelection && selection.empty ? selection.head : selection.getBookmark(),
    marks: storedMarks?.map(mark => mark.toJSON()), media, table,
  }
}

export function bookmarkPageCursor(state: EditorState) {
  const saved = pending.getState(state) ?? empty
  return {
    size: state.doc.content.size,
    current: bookmark(position(state)),
    undo: saved.undo.map(bookmark),
    redo: saved.redo.map(bookmark),
  }
}

export type PageCursor = ReturnType<typeof bookmarkPageCursor>

/** The session owner has already checked the page ID and saved revision. */
export function restorePageCursor(tr: Transaction, cursor: PageCursor) {
  const { doc } = tr
  if (cursor.size !== doc.content.size) return tr
  function resolve({ at, marks, media, table }: ReturnType<typeof bookmark>): Position {
    return {
      selection: typeof at === 'number' ? MediaRangeSelection.create(doc, at, at) : at.resolve(doc),
      storedMarks: marks?.map(mark => doc.type.schema.markFromJSON(mark)) ?? null,
      media, table,
    }
  }
  applyPosition(tr, resolve(cursor.current)).setMeta('addToHistory', false)
  tr.setMeta(pending, { undo: cursor.undo.map(resolve), redo: cursor.redo.map(resolve) } satisfies SelectionHistory)
  return tr
}

function remember(tr: Transaction, next: SelectionHistory | 'clear') {
  return tr.setMeta(pending, next).setMeta('addToHistory', false).setMeta('preserveReadingPosition', true)
}

export function rememberSelectionClear(tr: Transaction) {
  // New typing after Escape must undo separately from typing before Escape.
  return remember(closeHistory(tr), 'clear')
}

export function selectionHistoryAction(
  state: EditorState, action: Direction, dispatch?: (tr: Transaction) => void,
) {
  if (action === 'undo' && headingPrefix.getState(state)) {
    dispatch?.(state.tr.setMeta(headingPrefix, 0))
    return true
  }
  const history = pending.getState(state) ?? empty
  const saved = history[action].at(-1)
  if (!saved || saved.selection.$anchor.doc !== state.doc) return false
  if (dispatch) {
    const tr = applyPosition(state.tr, saved)
    const opposite = action === 'undo' ? 'redo' : 'undo'
    dispatch(remember(tr, {
      ...empty, [action]: history[action].slice(0, -1), [opposite]: [...history[opposite], position(state)],
    }))
  }
  return true
}

const selectionHistory = new Plugin<SelectionHistory>({
  key: pending,
  state: {
    init: () => empty,
    apply(tr, previous, state, next) {
      if (tr.docChanged) return empty
      const saved = tr.getMeta(pending) as SelectionHistory | 'clear' | undefined
      if (saved === 'clear') {
        // Picked markers can have the same native caret before and after Esc.
        const past = tableSelection(state.selection) ? previous.undo.slice(1 - maxSteps) : []
        return { undo: [...past, position(state)], redo: [] }
      }
      if (saved) return saved
      if (tr.storedMarksSet) return empty
      if (!tr.selectionSet) return previous
      const gesture = tr.getMeta(tableSelectionGesture)
      if (gesture || tableSelection(tr.selection) || tableSelection(state.selection) && tr.selection instanceof AllSelection) {
        // Native Shift+drag starts with an anchor and updates its rectangle
        // until mouseup. Each new anchor starts a separate gesture.
        const drag = tr.getMeta(tableEditingKey) != null ? {} :
          tableEditingKey.getState(state) != null ? previous.gesture : undefined
        return record(previous, state, next, gesture ?? drag)
      }
      // While clear, any new caret becomes the return point for Redo. Marker
      // picks can have an empty native range but are real selections.
      if (previous.redo.length || tableSelection(state.selection) || !tr.selection.empty || pickedLinePositions(tr).length) return empty
      return previous
    },
  },
  props: {
    handleDOMEvents: {
      beforeinput(view, event) {
        if (!view.editable || view.composing || event.isComposing || event.target !== view.dom) return false
        const action = event.inputType === 'historyUndo' ? 'undo' : event.inputType === 'historyRedo' ? 'redo' : null
        if (!action || !selectionHistoryAction(view.state, action, view.dispatch)) return false
        event.preventDefault()
        return true
      },
    },
  },
})

// Keep StarterKit's keymap and history options. Its commands also power
// editor.can(), used by the toolbar and the Edit menu on an untouched note.
export function withSelectionHistory(extension: AnyExtension) {
  return extension.extend<unknown, unknown, ExtensionConfig>({
    addCommands() {
      return {
        undo: () => ({ state, dispatch }) => selectionHistoryAction(state, 'undo', dispatch) || undo(state, dispatch),
        redo: () => ({ state, dispatch }) => selectionHistoryAction(state, 'redo', dispatch) || redo(state, dispatch),
      }
    },
    addProseMirrorPlugins() {
      return [selectionHistory, ...(this.parent?.() ?? []).map(sharedUndo)]
    },
  })
}
