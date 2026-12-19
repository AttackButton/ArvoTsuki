import { t } from '../i18n'
import { useLayoutEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'

export function ReadingScrollbar({ editor, fontFamily, fontSize, zoom }: {
  editor: Editor; fontFamily: string; fontSize: number; zoom: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const text = editor.view.dom
    const bar = ref.current!
    const track = bar.firstElementChild as HTMLElement
    let frame = 0
    let mirroredLeft = bar.scrollLeft
    function fromEditor() {
      if (Math.abs(bar.scrollLeft - text.scrollLeft) > 0.5) bar.scrollLeft = text.scrollLeft
      mirroredLeft = bar.scrollLeft
    }
    function fromBar() {
      // A previous mirror can emit its scroll event after the next keystroke
      // has already moved the caret or enlarged the editor's scroll range.
      if (Math.abs(bar.scrollLeft - mirroredLeft) <= 0.5) return
      mirroredLeft = bar.scrollLeft
      text.scrollLeft = mirroredLeft
    }
    function measure() {
      frame = 0
      const width = text.scrollWidth
      bar.hidden = width <= text.clientWidth
      if (!bar.hidden) {
        track.style.width = width + 'px'
        fromEditor()
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    // Editing a single line can change scrollWidth without resizing the editor.
    const sizes = new ResizeObserver(schedule)
    sizes.observe(text)
    editor.on('transaction', schedule)
    document.fonts.addEventListener('loadingdone', schedule)
    text.addEventListener('scroll', fromEditor)
    bar.addEventListener('scroll', fromBar)
    measure()
    return () => {
      sizes.disconnect()
      editor.off('transaction', schedule)
      document.fonts.removeEventListener('loadingdone', schedule)
      text.removeEventListener('scroll', fromEditor)
      bar.removeEventListener('scroll', fromBar)
      cancelAnimationFrame(frame)
    }
  }, [editor, fontFamily, fontSize, zoom])

  return <div className="reading-scrollbar" ref={ref} hidden tabIndex={0}
    role="region" aria-label={t('Rolagem horizontal da nota')}><div /></div>
}
