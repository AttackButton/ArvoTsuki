import type { EditorView } from '@tiptap/pm/view'
import { cardFill } from './card-fill'
import { cardFullscreen } from './card-fullscreen'
import { lastMarkdownJump } from './markdown-anchors'
import { focusMarkdownPreview } from './markdown-session'
import './markdown-fullscreen.css'

// A pixel offset stops identifying the same passage when lines rewrap.
// Follow the visible caret, a section jump or the first visible line.
function rememberPassage(preview: HTMLElement) {
  const body = preview.querySelector('.document-markdown')
  if (!body || !preview.clientHeight) return
  const pane = preview.closest<HTMLElement>('.paper-scroll')
  const bounds = () => {
    const box = preview.getBoundingClientRect()
    const top = preview.querySelector('.markdown-reading-bar')?.getBoundingClientRect().bottom ?? box.top
    return { top, bottom: box.bottom, x: box.left + box.width / 2 }
  }
  const { top, bottom, x } = bounds()
  const range = document.createRange()
  const selection = document.getSelection()
  if (selection?.focusNode && body.contains(selection.focusNode))
    range.setStart(selection.focusNode, selection.focusOffset)
  range.collapse(true)
  let line = range.getBoundingClientRect()
  const visible = () => line.height && line.top >= top && line.bottom <= bottom
  if (!visible()) {
    const jump = lastMarkdownJump.get(body)
    if (jump && body.contains(jump)) {
      range.selectNodeContents(jump)
      line = range.getBoundingClientRect()
    }
  }
  if (!visible()) {
    if (!preview.scrollTop) return
    const point = document.caretPositionFromPoint(x, top + 20)
    if (!point || !body.contains(point.offsetNode)) return
    range.setStart(point.offsetNode, point.offset)
    range.collapse(true)
    line = range.getBoundingClientRect()
    if (!line.height) return
  }
  const offset = (line.top - top) / (preview.currentCSSZoom || 1)
  return () => {
    if (!body.contains(range.startContainer) || !body.isConnected) return
    const next = bounds()
    const zoom = preview.currentCSSZoom || 1
    const rect = range.getBoundingClientRect()
    // At large note zoom the inline card can be taller than its pane.
    const edge = pane && !document.fullscreenElement ? pane.getBoundingClientRect().bottom : next.bottom
    const room = (Math.min(edge, next.bottom) - next.top - rect.height) / zoom - 8
    preview.scrollTop += (rect.top - next.top) / zoom - Math.min(offset, Math.max(0, room))
    if (pane && edge < next.bottom)
      pane.scrollTop += Math.max(0, range.getBoundingClientRect().bottom - edge + 8)
  }
}

export function markdownFullscreen(card: HTMLElement, controls: HTMLElement, status: HTMLElement,
  preview: HTMLElement, view: EditorView, getPos: () => number | undefined, open: () => Promise<void> | undefined) {
  card.classList.add('markdown-card')
  const tools = document.createElement('div')
  tools.className = 'markdown-fullscreen-tools'
  preview.before(tools)
  const fill = cardFill(card, controls, preview, view, () => {
    void open()?.then(() => {
      if (fill.expanded() && document.activeElement === preview) focus()
    })
  }, { focus, remember: () => rememberPassage(preview) })
  fill.button.onmousedown = event => event.preventDefault()
  const fullscreen = cardFullscreen(card, controls, status, view, getPos)
  const { button } = fullscreen
  let restore: (() => void) | undefined

  function focus() {
    if (preview.hidden || !card.isConnected) return
    if (document.activeElement !== preview && preview.contains(document.activeElement)) return
    focusMarkdownPreview(preview)
  }

  // Request fullscreen synchronously in the click gesture, even when opening
  // a collapsed file. Either the reader or the window transition can finish first.
  button.onmousedown = event => event.preventDefault()
  button.addEventListener('click', () => {
    restore = rememberPassage(preview)
    if (document.fullscreenElement !== card) void open()?.then(() => {
      if (document.fullscreenElement === card) focus()
    })
  }, true)
  card.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || document.fullscreenElement !== card || event.isComposing ||
      card.querySelector('.markdown-search:not([hidden]), dialog[open], :popover-open:not(.markdown-copy-feedback)')) return
    restore = rememberPassage(preview)
  }, true)
  card.addEventListener('fullscreenchange', () => {
    focus()
    const align = restore
    restore = undefined
    if (align) requestAnimationFrame(align)
  })
  return {
    refresh(hidden: boolean) { button.hidden = fill.button.hidden = hidden },
    exit() {
      fill.restore()
      fullscreen.exit()
    },
  }
}
