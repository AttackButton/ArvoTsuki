import type { WebviewTag } from 'electron'

// Even Element.moveBefore triggers Electron's webview disconnection logic.
// Keep the guest attached to the reading pane and align it with a placeholder.
// Only the placeholder moves when the editor rebuilds a list.
export function mountWebsiteGuest(card: HTMLElement, browser: WebviewTag) {
  const editor = card.closest<HTMLElement>('.ProseMirror')!
  const pane = card.closest('.reading-body') ?? editor.parentElement!
  const surface = document.createElement('div')
  surface.className = 'website-viewport'
  card.append(surface)
  const layer = document.createElement('div')
  layer.className = 'website-layer'
  layer.append(browser)
  pane.append(layer)

  // A selection modifier routes input to the placeholder. If keyup was
  // missed, the first plain wheel still targets it even after preload has
  // restored pointer events. Keep that wheel and Shift+wheel in the site.
  surface.addEventListener('wheel', event => {
    if (!event.isTrusted || event.ctrlKey || event.metaKey || event.altKey || event.buttons || event.defaultPrevented) return
    if (pane.querySelector('.object-handles[data-resizing]')) return
    const rect = surface.getBoundingClientRect()
    event.preventDefault()
    void browser.sendInputEvent({
      type: 'mouseWheel', canScroll: true, hasPreciseScrollingDeltas: true,
      x: Math.round(event.clientX - rect.left), y: Math.round(event.clientY - rect.top),
      deltaX: -(event.shiftKey ? event.deltaX || event.deltaY : event.deltaX),
      deltaY: event.shiftKey ? 0 : -event.deltaY,
    }).catch(() => { /* The card may have closed while the event was in flight. */ })
  }, { passive: false })

  let frame = 0
  function sync() {
    if (!layer.isConnected) return
    const rect = surface.getBoundingClientRect()
    // A cached tab has no layout. Keep its last viewport so responsive sites
    // don't reflow to a zero-sized window or discard their scroll position.
    layer.hidden = !rect.width || !rect.height
    if (layer.hidden) return
    const box = layer.getBoundingClientRect()
    const scale = layer.currentCSSZoom || 1
    Object.assign(browser.style, {
      left: (rect.left - box.left) / scale + 'px',
      top: (rect.top - box.top) / scale + 'px',
      width: rect.width / scale + 'px',
      height: rect.height / scale + 'px',
    })
  }
  function fullscreen() {
    card.dispatchEvent(new Event('website-fullscreen'))
    layer.toggleAttribute('data-fullscreen', card.hasAttribute('data-fullscreen'))
    sync()
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; sync() })
  }
  const resize = new ResizeObserver(sync)
  resize.observe(surface)
  resize.observe(editor)
  const edits = new MutationObserver(schedule)
  edits.observe(editor, { subtree: true, childList: true, attributes: true, characterData: true })
  editor.addEventListener('scroll', schedule)
  pane.addEventListener('fullscreenchange', fullscreen)
  card.addEventListener('object-resized', sync)
  sync()
  return () => {
    resize.disconnect()
    edits.disconnect()
    editor.removeEventListener('scroll', schedule)
    pane.removeEventListener('fullscreenchange', fullscreen)
    card.removeEventListener('object-resized', sync)
    card.removeAttribute('data-fullscreen')
    cancelAnimationFrame(frame)
    layer.remove()
    surface.remove()
  }
}
