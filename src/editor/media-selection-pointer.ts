import type { EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { TextSpan } from './disjoint-text-selection'
import { extendMediaSelection, lastMediaPick, mediaAtTarget, toggleMediaSelection } from './media-range-selection'
import { canSelect, focusSelection } from './selection-focus'

// Players and buttons own their events before ProseMirror's handleDOMEvents
// runs. Capture the selection gesture first, including the separate click
// that Chromium sends even after a cancelled mousedown.
export function trackMediaSelection(view: EditorView, previousSpans: (state: EditorState) => readonly TextSpan[]) {
  const { dom } = view
  let selecting = false
  function eligible(event: MouseEvent) {
    const target = event.target
    if (!canSelect(view) || event.button !== 0 || event.altKey || !(event.ctrlKey || event.metaKey || event.shiftKey) ||
      !(target instanceof Element) ||
      target.closest('input, textarea, select, [data-markdown-visual], .object-handles, .website-nav, .document-pdf-nav, .popup, [data-fullscreen], :fullscreen'))
      return false
    if (target.closest('.pdf-pages[data-pdf-tool=objects], .pdf-note-pin')) return false
    if (!event.shiftKey) {
      const page = target.closest('.pdf-pages[data-pdf-tool=arrow] .document-pdf-page')
      for (const el of page?.querySelectorAll('.pdf-highlight, .pdf-crop') ?? []) {
        const { left, right, top, bottom } = el.getBoundingClientRect()
        if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) return false
      }
    }
    // A linked inline image has the same Ctrl+click shortcut as a text link.
    if (!event.shiftKey && target.matches('img[data-page-image]') && target.closest('a[href]')) return false
    return true
  }
  function down(event: MouseEvent) {
    selecting = false
    if (!eligible(event)) return
    const media = mediaAtTarget(view, event.target)
    if (!media) return
    selecting = true
    event.preventDefault()
    event.stopPropagation()
    if (event.shiftKey) {
      extendMediaSelection(view, event, media)
    } else {
      const selection = toggleMediaSelection(media, previousSpans(view.state))
      view.dispatch(view.state.tr.setSelection(selection).setMeta('pointer', true).setMeta(lastMediaPick, media.from))
      focusSelection(view)
    }
  }
  function click(event: MouseEvent) {
    if (event.button !== 0 || !event.detail) return
    const target = event.target
    if (selecting || (eligible(event) && mediaAtTarget(view, event.target))) {
      event.preventDefault()
      event.stopPropagation()
    } else if (event.type === 'click' && canSelect(view) && !event.altKey && target instanceof Element &&
      !target.closest('button, a, .popup, [data-fullscreen], :fullscreen') &&
      (target.matches('video, img[data-page-image]') || target.closest('figcaption'))) {
      // A quick return to the same image after Ctrl+click can look like a
      // double click to ProseMirror. Anchor here without stealing focus from
      // the native player, which still plays or pauses on an ordinary click.
      const media = mediaAtTarget(view, target)
      if (media && !media.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(media).setMeta('pointer', true))
    }
    selecting = false
  }
  dom.addEventListener('mousedown', down, true)
  dom.addEventListener('click', click, true)
  dom.addEventListener('dblclick', click, true)
  return () => {
    dom.removeEventListener('mousedown', down, true)
    dom.removeEventListener('click', click, true)
    dom.removeEventListener('dblclick', click, true)
  }
}
