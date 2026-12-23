import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { AllSelection, NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { readHeadingFolds, restoreHeadingFolds, revealBeforeDelete } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { protectedSelection, revealedFoldSelections } from './fold-selection'
import { editorBindings, keyboardAction } from './shortcut-map'

function revealSelected(view: EditorView) {
  const target = protectedSelection(view.state)
  if (!target) return false
  restoreHeadingFolds(view, target.keep)
  if (!target.selection.eq(view.state.selection))
    view.dispatch(view.state.tr.setSelection(target.selection).setMeta('addToHistory', false))
  revealedFoldSelections.add(view.state.selection)
  return true
}

// Redirect the entire input stream to one insertion point. Consuming only
// the first key would let the very next character overwrite the same range.
function startTyping(view: EditorView, text?: string) {
  const { state } = view
  const target = protectedSelection(state)
  if (!target) return false
  const { selection, keep } = target
  const { doc } = state
  const picks = pickedLinePositions(state)
  const start = picks.length ? picks.reduce((a, b) => Math.min(a, b)) + 1 : selection.from
  restoreHeadingFolds(view, keep)
  const tr = closeHistory(view.state.tr)
  const $start = doc.resolve(start)
  if ($start.parent.inlineContent) tr.setSelection(TextSelection.create(doc, start))
  else if ((selection instanceof AllSelection || selection instanceof NodeSelection) &&
      !$start.nodeAfter?.isTextblock && $start.parent.canReplaceWith($start.index(), $start.index(), doc.type.schema.nodes.paragraph)) {
    tr.insert(start, doc.type.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, start + 1))
  } else {
    const at = Selection.findFrom($start, 1, true)
    if (!at) return true
    tr.setSelection(at)
  }
  if (text) tr.insertText(text)
  view.dispatch(tr.scrollIntoView())
  return true
}

export const FoldProtection = Extension.create({
  name: 'foldProtection',
  // Run before table, media, multi-range and ordinary clipboard handlers.
  priority: 1800,
  addProseMirrorPlugins() {
    let blocked = ''
    function protect(view: EditorView, event: Event, cut = false) {
      // Chromium can address a clipboard command to the selected heading
      // itself. Leave independent editing fields inside cards alone.
      const target = event.target
      if (!view.editable || !(target instanceof Element) ||
          target.closest('input, textarea, select, [contenteditable]') !== view.dom) return false
      // Without a writable clipboard, never let the native cut delete just
      // the visible range. Normal cuts are handled by outlineClipboard.
      if (cut ? !protectedSelection(view.state) : !revealSelected(view)) return false
      event.preventDefault()
      return true
    }
    return [new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (!view.editable || event.isComposing || view.composing || event.defaultPrevented ||
              event.target !== view.dom) return false
          if (!event.repeat) blocked = ''
          else if (blocked === event.key) return true
          if (!readHeadingFolds(view.state).length) return false
          const deletion = event.key === 'Backspace' || event.key === 'Delete'
          const action = keyboardAction(event, editorBindings(view.state))
          if (action === 'cut') {
            if (protectedSelection(view.state)) blocked = event.key
            return false
          }
          if (!deletion && event.key !== 'Enter' && action !== 'paste' && action !== 'pastePlain')
            return false
          if (!revealSelected(view) && !(deletion && revealBeforeDelete(view, event.key === 'Backspace'))) return false
          blocked = event.key
          return true
        },
        handleTextInput: (view, _from, _to, text) => view.editable && !view.composing && startTyping(view, text),
        handleDOMEvents: {
          cut: (view, event) => !event.clipboardData && protect(view, event, true),
          paste: protect,
          compositionstart(view, event) {
            if (view.editable && event.target === view.dom) startTyping(view)
            return false
          },
          beforeinput(view, event) {
            if (!view.editable || event.target !== view.dom || event.defaultPrevented || event.isComposing || !event.inputType) return false
            if (event.inputType === 'insertText' && event.data && event.cancelable) {
              if (!startTyping(view, event.data)) return false
              event.preventDefault()
              return true
            }
            if (event.inputType === 'deleteByCut') return protect(view, event, true)
            return (event.inputType.startsWith('delete') || event.inputType.startsWith('insert')) && protect(view, event)
          },
        },
      },
    })]
  },
})
