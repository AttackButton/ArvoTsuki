import { cloneElement, useLayoutEffect, useState, type ComponentProps, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import type { Toolbar } from './Toolbar'
import { markdownCommands } from '../editor/markdown-commands'
import { visualEditors } from '../editor/markdown-session'

// Keep selection updates local to the toolbar. Entering its menus and
// dialogs must not return the formatting target to the surrounding note.
export function MarkdownToolbarHost({ children }: { children: ReactElement<ComponentProps<typeof Toolbar>> }) {
  const [editor, activate] = useState<Editor>()
  const [fullscreen, setFullscreen] = useState<Element | null>(null)
  const [, redraw] = useState(0)
  useLayoutEffect(() => {
    function follow(event: Event) {
      const card = document.fullscreenElement
      const host = card?.querySelector(':scope > .markdown-fullscreen-tools') ?? null
      const moved = event.type === 'fullscreenchange'
      if (moved) setFullscreen(host)
      const target = moved ? document.activeElement : event.target
      if (!moved && target instanceof Element &&
        target.closest('.markdown-toolbar, .markdown-options, dialog, .markdown-card :is(.card-fill, .card-fullscreen)')) return
      // When the card is in the top layer keep its toolbar visible while
      // using the search box or the card controls, even before typing.
      const root = host ? card?.querySelector('[data-markdown-visual]') :
        target instanceof Element && target.closest('[data-markdown-visual]')
      const active = root && visualEditors.get(root)
      activate(active && active.isEditable ? active : undefined)
    }
    document.addEventListener('focusin', follow, true)
    document.addEventListener('pointerdown', follow, true)
    document.addEventListener('fullscreenchange', follow)
    return () => {
      document.removeEventListener('focusin', follow, true)
      document.removeEventListener('pointerdown', follow, true)
      document.removeEventListener('fullscreenchange', follow)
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
  const toolbar = cloneElement(children, { key: 'markdown', editor: null, properties: undefined, reading: undefined,
    markdown: markdownCommands(editor, children.props.prefs) })
  return fullscreen ? <>{children}{createPortal(toolbar, fullscreen)}</> : toolbar
}
