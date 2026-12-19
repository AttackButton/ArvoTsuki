import type { Editor } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'

// A pane has its own selection, decorations, input handlers and media. Only
// document steps and the document's undo/redo stack travel between views.
export const splitOrigin = new PluginKey<EditorState>('folioSplitOrigin')

export function sharedUndo(plugin: Plugin) {
  const state = plugin.spec.state
  if (!state) return plugin
  return new Plugin({
    ...plugin.spec,
    state: {
      ...state,
      apply(tr, value, before, after) {
        const origin = tr.getMeta(splitOrigin) as EditorState | undefined
        return origin ? plugin.getState(origin) : state.apply.call(this, tr, value, before, after)
      },
    },
  })
}

export function mountSplit(editor: Editor, source: Editor) {
  // Node types are schema-specific. Bind the new editor before Tiptap builds
  // its commands, plugins and node views, so immutable steps work in both.
  editor.schema = editor.extensionManager.schema = source.schema
  editor.view.updateState(source.state.reconfigure({ plugins: [] }))
  editor.mount(document.createElement('div'))
  editor.view.updateState(source.state.reconfigure({ plugins: editor.state.plugins }))
}

export function reflectEdit(target: Editor, origin: EditorState, changes: Transaction[]) {
  // Replay the entire edit, including normalizations already made by plugins.
  // ProseMirror maps the other caret and any local highlights through each step.
  const tr = target.state.tr.setMeta(splitOrigin, origin).setMeta('preventUpdate', true)
  for (const change of changes) for (const step of change.steps) tr.step(step)
  target.view.dispatch(tr)
}
