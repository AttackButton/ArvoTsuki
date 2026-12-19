import type { Editor } from '@tiptap/core'
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

/** Position the active typing panel at the caret and associate it with the editor. */
export function useSuggestionPosition(editor: Editor, query: { to: number } | undefined,
  panel: RefObject<HTMLDivElement | null>, id: string, activeOption?: string) {
  const [style, setStyle] = useState<CSSProperties>({})
  useLayoutEffect(() => {
    if (!query) return
    const dom = editor.view.dom
    const place = () => {
      if (editor.isDestroyed) return
      const caret = editor.view.coordsAtPos(Math.min(query.to, editor.state.doc.content.size))
      const above = caret.top > window.innerHeight / 2
      setStyle({ left: Math.max(6, Math.min(caret.left, window.innerWidth - 362)),
        top: above ? undefined : caret.bottom + 6, bottom: above ? window.innerHeight - caret.top + 6 : undefined,
        maxHeight: Math.max(90, (above ? caret.top : window.innerHeight - caret.bottom) - 15) })
    }
    place()
    const scroll = (e: Event) => { if (!panel.current?.contains(e.target as Node)) place() }
    dom.setAttribute('aria-controls', id)
    if (activeOption) {
      dom.setAttribute('aria-activedescendant', activeOption)
      document.getElementById(activeOption)?.scrollIntoView({ block: 'nearest' })
    }
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', place)
    return () => {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-activedescendant')
      document.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', place)
    }
  }, [editor, query, panel, id, activeOption])
  return style
}
