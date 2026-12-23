import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { applyBlockLevel, blockLevels } from './headings'
import { pickedLinePositions } from './line-selection'

// A draft belongs to this view and its current caret. The original heading,
// including its anchor and fold, remains intact until the level is committed.
export const headingPrefix = new PluginKey<number>('folioHeadingPrefix')

export const HeadingPrefix = Extension.create({
  name: 'headingPrefix',
  // Reveal hidden content and handle pending list suggestions first. After
  // the list marker, edit the heading before outdenting or joining lines.
  priority: 1125,
  addProseMirrorPlugins() {
    const show = (view: EditorView, level: number) => {
      view.dispatch(view.state.tr.setMeta(headingPrefix, level))
      return true
    }
    const commit = (view: EditorView, level: number) => {
      if (level === view.state.selection.$from.parent.attrs.level) return show(view, 0)
      applyBlockLevel(this.editor, blockLevels[level])
      // Keep typing immediately after confirmation in a separate undo step.
      view.dispatch(closeHistory(view.state.tr))
      return true
    }
    const type = (view: EditorView, text: string | null) => {
      const { state } = view
      const level = headingPrefix.getState(state)
      if (!level || !view.editable || view.composing) return false
      if (text === '#') return level === blockLevels.length - 1 || show(view, level + 1)
      return (text === ' ' || text === '\u00a0') && commit(view, level)
    }
    return [new Plugin<number>({
      key: headingPrefix,
      state: {
        init: () => 0,
        apply(tr, level) {
          if (tr.docChanged || tr.selectionSet || tr.getMeta('blur') || tr.getMeta('pointer')) return 0
          return tr.getMeta(headingPrefix) ?? level
        },
      },
      props: {
        decorations(state) {
          const level = headingPrefix.getState(state)
          if (!level) return null
          const { $from } = state.selection
          return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), {
            'data-heading-prefix': '#'.repeat(level),
          })])
        },
        handleKeyDown(view, event) {
          if (event.target !== view.dom || !view.editable || view.composing || event.isComposing ||
              event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return false
          if (event.key === '#' || event.key === ' ') return type(view, event.key)
          if (event.shiftKey) return false
          const level = headingPrefix.getState(view.state)
          if (event.key === 'Escape' && level) {
            event.stopPropagation()
            return show(view, 0)
          }
          if (event.key !== 'Backspace') return false
          const { selection } = view.state
          const at = selection instanceof TextSelection && selection.$cursor
          if (!at || at.parentOffset || at.parent.type.name !== 'heading' || pickedLinePositions(view.state).length)
            return false
          // Holding Backspace to erase text must not also erase its structure.
          if (event.repeat) return true
          // Only the leading block of a list item owns the bullet or number.
          // Leave its removal, including renumbering, to the list command.
          if (at.index(-1) === 0 && at.node(-1).type.name === 'listItem') return false
          if (!level) return show(view, at.parent.attrs.level)
          return level === 1 ? commit(view, 0) : show(view, level - 1)
        },
        // Some keyboard layouts deliver # only as text input.
        handleTextInput: (view, from, to, text) => from === to && from === view.state.selection.from && type(view, text),
        handleDOMEvents: {
          beforeinput(view, event) {
            if (event.target !== view.dom || event.isComposing || event.defaultPrevented || !event.cancelable ||
                event.inputType !== 'insertText' || !type(view, event.data)) return false
            event.preventDefault()
            return true
          },
        },
      },
    })]
  },
})
