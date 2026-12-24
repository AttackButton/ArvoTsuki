import { cloneElement, useLayoutEffect, useState, type ComponentProps, type ReactElement } from 'react'
import type { Editor } from '@tiptap/core'
import type { Toolbar } from './Toolbar'
import { markdownCommands } from '../editor/markdown-commands'
import { visualEditors } from '../editor/markdown-session'

// Keep selection updates local to the toolbar. Entering its menus and
// dialogs must not return the formatting target to the surrounding note.
export function MarkdownToolbarHost({ children }: { children: ReactElement<ComponentProps<typeof Toolbar>> }) {
  const [editor, activate] = useState<Editor>()
  const [, redraw] = useState(0)
  useLayoutEffect(() => {
    function follow(event: Event) {
      const target = event.target
      if (!(target instanceof Element) || target.closest('.markdown-toolbar, .markdown-options, dialog')) return
      const root = target.closest('[data-markdown-visual]')
      const active = root && visualEditors.get(root)
      activate(active?.isEditable ? active : undefined)
    }
    document.addEventListener('focusin', follow, true)
    document.addEventListener('pointerdown', follow, true)
    return () => {
      document.removeEventListener('focusin', follow, true)
      document.removeEventListener('pointerdown', follow, true)
    }
  }, [])
  useLayoutEffect(() => {
    if (!editor) return
    const clear = () => activate(undefined)
    const update = () => editor.isEditable ? redraw(n => n + 1) : clear()
    editor.on('transaction', update).on('destroy', clear).on('update', update)
    return () => { editor.off('transaction', update).off('destroy', clear).off('update', update) }
  }, [editor])
  if (!editor || editor.isDestroyed || !editor.isEditable) return children
  return cloneElement(children, { key: 'markdown', editor: null, properties: undefined, reading: undefined,
    markdown: markdownCommands(editor, children.props.prefs) })
}
