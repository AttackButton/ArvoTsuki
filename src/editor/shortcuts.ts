import { Extension, type Editor } from '@tiptap/core'
import { AllSelection, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction, type SelectionBookmark } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { undo, redo } from '@tiptap/pm/history'
import { CellSelection } from '@tiptap/pm/tables'
import type { Mark } from '@tiptap/pm/model'
import { applyMarkerStyle, changeIndent, cycleTaskState, moveLine, toggleCurrentList } from './lists'
import { hasPickedMarkers, pickedLinePositions } from './line-selection'
import { selectionHistoryAction } from './selection-history'
import { deleteMarkerParts } from './delete-marker-parts'
import type { OutlineGesture } from './outline-movement'
import { restoreMoveSelection } from './move-history'
import { currentTable, shiftSelectedTable } from './selected-table'
import { noteEnd } from './table-navigation'
import { cellCopyTarget, emptyCellArea } from './copy-cell'
import { invertTableSelection, selectedCellArea } from './table-ranges'
import { expandSelection } from './expand-selection'
import { jumpToBlock } from './block-navigation'
import { animatedImageURL } from '../shared/animated-image'
import { avKind } from '../shared/av-media'
import { selectedMedia } from './media-actions'
import { precisionAt } from './precision'

import { keyboardAction, shortcutFromEvent, shortcutSource, type Bindings, type EditorAction } from './shortcut-map'
import { runFormatShortcut } from './format-shortcuts'
export { defaultShortcuts, formatShortcut, keyboardAction, shortcutFromEvent, type EditorAction } from './shortcut-map'

export interface ShortcutOptions {
  includeListDescendants?: () => boolean
  onIndentLimit?: () => void
  onPaste?: (plain: boolean) => void
  onSave?: () => void
  onLink?: () => void
  onInsertFootnote?: () => boolean
  onInsertMath?: () => boolean
  onOrganizeLines?: () => void
  onFind?: (scope: 'page' | 'library') => void
  bindings?: Bindings
  getBindings?: () => ShortcutOptions['bindings']
}

// ProseMirror keeps the document history. Crossing a history event normally
// puts a caret near the changed range on the return trip. Keep both original
// bookmarks, including picked lines, when walking back and forth.
type Cursor = { selection: SelectionBookmark; marks: readonly Mark[] | null }
type CursorPair = { before: Cursor; after: Cursor }
type HistoryDirection = 'undo' | 'redo'
type CursorHistory = Record<HistoryDirection, readonly CursorPair[]>
const emptyHistory: CursorHistory = { undo: [], redo: [] }
const historyCursors = new PluginKey<CursorHistory>('folioHistoryCursors')

function bookmark(source: EditorState | Transaction): Cursor {
  return { selection: source.selection.getBookmark(), marks: source.storedMarks }
}

function restoreCursor(tr: Transaction, cursor: Cursor) {
  tr.setSelection(cursor.selection.resolve(tr.doc)).setStoredMarks(cursor.marks)
}

export function runDocumentHistory(editor: Editor, action: HistoryDirection) {
  const { state, view } = editor
  const command = action === 'undo' ? undo : redo
  return command(state, (tr) => {
    const saved = historyCursors.getState(state)?.[action].at(-1)
    if (action === 'undo') {
      if (saved) restoreCursor(tr, saved.before)
      tr.setMeta(historyCursors, { action, pair: { before: bookmark(tr), after: bookmark(state) } })
    } else if (saved) {
      restoreCursor(tr, saved.after)
      tr.setMeta(historyCursors, { action, pair: saved })
    }
    restoreMoveSelection(editor, tr, action)
    view.dispatch(tr.scrollIntoView())
  })
}

export function runEditorAction(
  editor: Editor,
  action: EditorAction,
  callbacks: ShortcutOptions = {},
  gesture?: OutlineGesture,
): boolean {
  switch (action) {
    case 'bulletList':
    case 'orderedList':
      if (hasPickedMarkers(editor.state) || editor.state.selection instanceof AllSelection)
        return applyMarkerStyle(editor, action)
      return toggleCurrentList(editor, action)
    case 'taskList':
    case 'cycleTaskState':
      return cycleTaskState(editor)
    case 'indent':
      if (shiftSelectedTable(editor.view, 1, callbacks.onIndentLimit)) return true
      return changeIndent(editor, 1, callbacks.includeListDescendants?.() ?? true, callbacks.onIndentLimit, gesture)
    case 'outdent':
      if (shiftSelectedTable(editor.view, -1)) return true
      return changeIndent(editor, -1, callbacks.includeListDescendants?.() ?? true, undefined, gesture)
    case 'bold':
      return editor.commands.toggleBold()
    case 'italic':
      return editor.commands.toggleItalic()
    case 'underline':
      return editor.commands.toggleUnderline()
    case 'strike':
      return editor.commands.toggleStrike()
    case 'moveLineUp':
      return moveLine(editor, -1, gesture)
    case 'moveLineDown':
      return moveLine(editor, 1, gesture)
    case 'previousBlock':
    case 'nextBlock':
      return jumpToBlock(editor.view, action === 'previousBlock' ? -1 : 1)
    case 'expandSelection':
      return expandSelection(editor.view)
    case 'selectAll':
      editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)))
      return true
    case 'copy':
    case 'cut':
      editor.view.dom.ownerDocument.execCommand(action)
      return true
    case 'paste':
    case 'pastePlain':
      callbacks.onPaste?.(action === 'pastePlain')
      return !!callbacks.onPaste
    case 'hardBreak':
      return editor.commands.setHardBreak()
    case 'confirmMarker':
      // The pending-list plugin handles the confirmation before a hard break.
      return false
    case 'organizeLines':
      callbacks.onOrganizeLines?.()
      return !!callbacks.onOrganizeLines
    case 'undo':
    case 'redo':
      return selectionHistoryAction(editor.state, action, editor.view.dispatch) || runDocumentHistory(editor, action)
    case 'save':
      callbacks.onSave?.()
      return !!callbacks.onSave
    case 'link':
      callbacks.onLink?.()
      return !!callbacks.onLink
    case 'cycleSuggestion':
      // Only an open, explicit suggestion handles this shortcut.
      return false
    case 'insertFootnote':
      return callbacks.onInsertFootnote?.() ?? false
    case 'insertMath':
      return callbacks.onInsertMath?.() ?? false
    case 'find':
    case 'findLibrary':
      callbacks.onFind?.(action === 'find' ? 'page' : 'library')
      return !!callbacks.onFind
    case 'findApply':
    case 'commandPalette':
    case 'toggleReadOnly':
    case 'toggleNightMode':
    case 'pluginCommands':
    case 'addTag':
    case 'navigateBack':
    case 'navigateForward':
    case 'toggleRecentTab':
    case 'closeTab':
    case 'reopenTab':
      // The workspace handles these commands even with focus outside the editor.
      return false
    default:
      return runFormatShortcut(editor, action) ?? false
  }
}

// Ctrl+click and the caption leave focus in the editor. Typing would replace
// the selection, even when no player is available to handle the bracket.
function selectedFrameKey(view: EditorView, text: string | null) {
  if ((text !== '[' && text !== ']') || view.composing || view.state.selection.empty) return false
  const items = selectedMedia(view.state)
  if (!items.some(({ node }) => {
    const src = node.attrs.src
    return node.type.name === 'youtubeCard' ||
      node.type.name === 'mediaFile' && avKind(src) === 'video' ||
      node.type.name === 'image' && (/\.(gif|webp)$/i.test(src) || animatedImageURL(src))
  })) return false
  if (items.length === 1 && view.state.selection instanceof NodeSelection) {
    const dom = view.nodeDOM(items[0].pos)
    if (dom instanceof HTMLElement) precisionAt(dom)?.stepFromSelection(text)
  }
  return true
}

// A native jump updates the DOM before ProseMirror sees selectionchange.
// Commit the caret on keydown so refocusing or typing cannot use the old one.
function moveToNoteEdge(view: EditorView, end: boolean) {
  const { doc, selection } = view.state
  if (!(selection instanceof TextSelection || selection instanceof AllSelection) ||
      pickedLinePositions(view.state).length) return false
  const target = end ? noteEnd(view.state) : Selection.atStart(doc)
  // Selecting an attachment would let the next keystroke replace it.
  if (!(target instanceof TextSelection)) return false
  const tr = view.state.tr
  if (!selection.eq(target)) tr.setSelection(target)
  view.dispatch(tr.scrollIntoView())
  return true
}

export const EditorShortcuts = Extension.create<ShortcutOptions>({
  name: 'folioShortcuts',
  priority: 1200,
  addOptions() {
    return {}
  },
  addProseMirrorPlugins() {
    let gesture: OutlineGesture | undefined
    let afterMove: EditorState | undefined
    const finish = () => {
      gesture = undefined
      afterMove = undefined
    }
    const release = (event: KeyboardEvent) => {
      if (!event.altKey) finish()
    }
    return [
      new Plugin({
        key: shortcutSource,
        state: {
          init: () => () => this.options.getBindings?.() ?? this.options.bindings,
          apply: (_tr, read) => read,
        },
      }),
      new Plugin<CursorHistory>({
        key: historyCursors,
        state: {
          init: () => emptyHistory,
          apply(tr, previous) {
            const change = tr.getMeta(historyCursors) as { action: HistoryDirection; pair: CursorPair } | undefined
            if (!change) return tr.docChanged ? emptyHistory : previous
            const { action, pair } = change
            const opposite = action === 'undo' ? 'redo' : 'undo'
            return {
              ...previous,
              [action]: previous[action].slice(0, -1),
              [opposite]: [...previous[opposite], pair],
            }
          },
        },
        view(view) {
          const win = view.dom.ownerDocument.defaultView
          // Alt can be released outside the contenteditable, including after
          // switching tabs or returning from another application.
          win?.addEventListener('keyup', release, true)
          win?.addEventListener('blur', finish)
          win?.addEventListener('pointerdown', finish, true)
          view.dom.addEventListener('blur', finish)
          return {
            destroy() {
              win?.removeEventListener('keyup', release, true)
              win?.removeEventListener('blur', finish)
              win?.removeEventListener('pointerdown', finish, true)
              view.dom.removeEventListener('blur', finish)
              finish()
            },
          }
        },
        props: {
          // Some keyboard layouts deliver the printable bracket only on
          // keypress (ProseMirror text input) or Chromium's beforeinput.
          handleTextInput: (view, _from, _to, text) => selectedFrameKey(view, text),
          handleDOMEvents: {
            beforeinput(view, event) {
              if (event.target !== view.dom || event.inputType !== 'insertText' || event.isComposing ||
                  !event.cancelable || event.defaultPrevented || !selectedFrameKey(view, event.data)) return false
              event.preventDefault()
              return true
            },
          },
          handleKeyDown: (view, event) => {
            if (event.target === view.dom && !event.defaultPrevented && !event.isComposing &&
                !event.ctrlKey && !event.altKey && !event.metaKey && selectedFrameKey(view, event.key)) return true
            const bindings = this.options.getBindings?.() ?? this.options.bindings
            const action = keyboardAction(event, bindings)
            // A selected animation holds focus for frame controls. Move it
            // back before indenting can detach and reinsert the image.
            if ((action === 'indent' || action === 'outdent') && event.target instanceof HTMLImageElement)
              view.focus()
            const table = currentTable(view.state)
            if (table) {
              const tableAction = keyboardAction(event, bindings, 'table')
              if (tableAction === 'tableExpandRow' || tableAction === 'tableExpandColumn')
                return event.repeat || expandSelection(view, tableAction === 'tableExpandRow' ? 'row' : 'column')
              if (tableAction === 'tableInvertSelection') {
                // Inverting a full table leaves a caret. Holding the key must
                // neither invert twice nor turn on italics at that caret.
                if (event.repeat) return true
                if (view.state.selection instanceof CellSelection) return invertTableSelection(view)
              }
              if (action === 'copy') {
                const area = selectedCellArea(view.state)
                if (area ? emptyCellArea(area) : cellCopyTarget(view.state.selection)?.empty) return true
              }
              if (action === 'expandSelection' || action === 'reopenTab') return true
            }
            if (event.repeat && action === 'expandSelection') return true
            // Preserve Chromium's trusted clipboard events on native bindings.
            if ((action === 'copy' || action === 'cut' || action === 'paste' || action === 'pastePlain') &&
                keyboardAction(event) === action) return false
            const movement = action === 'indent' || action === 'outdent' ||
              action === 'moveLineUp' || action === 'moveLineDown'
            if (movement && event.altKey && event.key.startsWith('Arrow') && hasPickedMarkers(view.state)) {
              finish()
              return true
            }
            if (!event.altKey || (event.key === 'Alt' && !event.repeat)) finish()
            if (!action) {
              if ((event.key === 'Home' || event.key === 'End') && !event.metaKey &&
                  shortcutFromEvent(event) === 'Ctrl+' + event.key &&
                  !table && !event.defaultPrevented && !view.composing && event.target === view.dom &&
                  view.editable && view.hasFocus()) return moveToNoteEdge(view, event.key === 'End')
              if (!event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey &&
                  (event.key === 'Delete' || event.key === 'Backspace') && deleteMarkerParts(view)) return true
              // Suppress a reassigned default before StarterKit's fallback keymap.
              return !!keyboardAction(event)
            }
            if (action === 'cycleTaskState' && event.target instanceof HTMLInputElement && event.target.type === 'checkbox') {
              // A checkbox can receive keyboard focus while the text caret stays on a different line.
              const item = event.target.closest('li[data-task-checked], li[data-checked]')
              if (item) {
                const head = view.state.doc.resolve(view.posAtDOM(item, 0))
                view.dispatch(view.state.tr.setSelection(Selection.near(head)))
                view.focus()
              }
            }
            if (event.altKey && movement &&
                (!afterMove || afterMove.doc !== view.state.doc || !afterMove.selection.eq(view.state.selection))) {
              gesture = {}
            }
            const handled = runEditorAction(this.editor, action, this.options, movement ? gesture : undefined)
            if (movement && gesture) afterMove = view.state
            // A stand-alone code block owns Tab and Shift+Tab once list and
            // table commands have declined the gesture.
            if (!handled && event.key === 'Tab' && (action === 'indent' || action === 'outdent') &&
                action === keyboardAction(event) && view.state.selection.$from.parent.type.name === 'codeBlock' &&
                view.state.selection.$from.sameParent(view.state.selection.$to)) return false
            // An unavailable command must not trigger the previous owner
            // through StarterKit. Marker confirmation runs in the next plugin.
            if (handled || movement) return true
            const original = keyboardAction(event)
            return action !== 'confirmMarker' && !!original && action !== original
          },
        },
      }),
    ]
  },
})
