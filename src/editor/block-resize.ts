import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { MAX_IMAGE_DIMENSION } from '../shared/image-size'
import { commitObjectSize, layoutObject, objectKind, objectMinimum, objectSize, videoRatio, viewportKind,
  type Axis, type ObjectKind, type Preference } from './object-size'

type Grip = Axis | 'corner'
const names: Record<ObjectKind, string> = {
  documentFile: t('resize::do PDF'), websiteCard: t('resize::do site'), mediaFile: t('resize::do vídeo'), youtubeCard: t('resize::do vídeo'), image: t('resize::da imagem'),
}

export function availableWidth(dom: HTMLElement) {
  const parent = dom.parentElement!
  const style = getComputedStyle(parent)
  const room = parent.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
  return Math.min(MAX_IMAGE_DIMENSION, Math.floor(room))
}

// The automatic margin before the action strip is the space left to remove
// before the buttons meet the address. Read it in unzoomed CSS pixels.
export function websiteMinimumWidth(dom: HTMLElement, width: number) {
  const actions = dom.querySelector<HTMLElement>('.media-file-actions')
  if (!actions || dom.hasAttribute('data-compact')) return Math.ceil(width)
  const spare = parseFloat(getComputedStyle(actions).marginInlineStart) || 0
  const cap = parseFloat(getComputedStyle(dom).getPropertyValue('--card-default'))
  if (!cap) return 0
  let used = width - spare
  // The 50% badge disappears as soon as the user sets a pixel width.
  const title = dom.hasAttribute('data-half-size') && dom.querySelector('figcaption strong')
  if (title) {
    const caption = title.parentElement!
    const offset = title.getBoundingClientRect().left - caption.getBoundingClientRect().left
    used -= offset / (dom.currentCSSZoom || 1) - parseFloat(getComputedStyle(caption).paddingLeft)
  }
  return Math.min(cap, Math.ceil(used))
}

export function blockResize(view: EditorView, dom: HTMLElement, getPos: () => number | undefined, initial: PMNode) {
  const kind = objectKind(initial)
  if (!kind || kind === 'image') return
  const viewport = viewportKind(kind)
  let node = initial
  const host = dom.appendChild(document.createElement('div'))
  host.className = 'object-handles'
  const label = host.appendChild(document.createElement('span'))
  label.className = 'resize-measure'
  label.hidden = true

  function bounds() {
    if (!kind || !dom.isConnected) return
    const zoom = dom.currentCSSZoom || 1
    const widthOnly = kind === 'websiteCard' && !dom.querySelector('.website-viewport')
    // Only the grip measures a collapsed card. Keep the caption out of batch
    // comparisons and use half the browser's 56vh default for the 50% preset.
    const size = widthOnly ? {
      width: dom.getBoundingClientRect().width / zoom,
      height: node.attrs.halfSize ? window.innerHeight * .28 : 0,
    } : objectSize(dom, kind)
    if (!size?.width) return
    const ratio = kind === 'mediaFile' ? videoRatio(dom) : 16 / 9
    const expanded = dom.hasAttribute('data-player-open') || !!dom.querySelector('video')
    const min = objectMinimum(kind, ratio, expanded)
    const width = Math.max(min.width, availableWidth(dom))
    if (widthOnly) min.width = Math.min(width, Math.max(min.width, websiteMinimumWidth(dom, size.width)))
    return {
      min, max: { width, height: viewport ? MAX_IMAGE_DIMENSION : Math.min(MAX_IMAGE_DIMENSION, Math.floor(width / ratio)) },
      ratio, size, zoom, widthOnly,
    }
  }
  type Bounds = NonNullable<ReturnType<typeof bounds>>
  let drag: { id: number; x: number; y: number; axis: Grip; handle: HTMLButtonElement; bounds: Bounds } | undefined

  function preference(b: Bounds, axis: Grip, dx: number, dy: number): Preference {
    const limit = (key: Axis, delta: number) =>
      Math.max(b.min[key], Math.min(b.max[key], Math.round(b.size[key] + delta)))
    if (!viewport) {
      if (axis === 'height') return { height: limit('height', dy) }
      return { width: limit('width', axis === 'corner' && Math.abs(dy * b.ratio) > Math.abs(dx) ? dy * b.ratio : dx) }
    }
    // Moving one edge keeps the other at its previous size. A legacy 50%
    // preview has an implicit half height, which is made explicit here.
    return {
      width: axis === 'height' ? node.attrs.width : limit('width', dx),
      widthPercent: axis === 'height' ? node.attrs.halfSize ? 50 : node.attrs.widthPercent : null,
      height: axis === 'width' ? node.attrs.halfSize ? limit('height', 0) : node.attrs.height : limit('height', dy),
    }
  }
  function cancel() {
    const active = drag
    drag = undefined
    if (!active) return
    if (active.handle.hasPointerCapture?.(active.id)) active.handle.releasePointerCapture(active.id)
    label.hidden = true
    host.removeAttribute('data-resizing')
    window.removeEventListener('keydown', escape, true)
    window.removeEventListener('blur', cancel)
    layoutObject(dom, node)
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }
  function apply(attrs: Preference) {
    commitObjectSize(view, getPos(), node, attrs)
  }
  function move(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId || !kind) return
    if (!view.editable || (event.type === 'pointermove' && !(event.buttons & 1))) return cancel()
    const { bounds: b, x, y, axis } = drag
    const dx = (event.clientX - x) / b.zoom, dy = (event.clientY - y) / b.zoom
    const changed = Math.abs(axis === 'height' ? 0 : dx) >= .5 || Math.abs(axis === 'width' ? 0 : dy) >= .5
    const attrs = preference(b, axis, dx, dy)
    if (event.type === 'pointerup') {
      cancel()
      if (changed) {
        apply(attrs)
        // A focused button consumes the editor's undo shortcut. Only return
        // focus after a pointer drag, so keyboard sizing can continue.
        if (kind === 'websiteCard' && dom.ownerDocument.activeElement === event.currentTarget && !view.isDestroyed)
          view.focus()
      }
      return
    }
    layoutObject(dom, node, changed ? attrs : node.attrs)
    const size = b.widthOnly ? { width: dom.getBoundingClientRect().width / b.zoom } : objectSize(dom, kind)
    if (size) {
      label.textContent = Math.round(size.width) + ('height' in size ? ' × ' + Math.round(size.height) : '') + ' px'
      label.hidden = false
    }
  }

  const handles = new Map<Grip, HTMLButtonElement>()
  for (const axis of ['width', 'height', 'corner'] as const) {
    const handle = host.appendChild(document.createElement('button'))
    handles.set(axis, handle)
    handle.type = 'button'
    handle.className = 'object-handle resize-' + axis
    const name = axis === 'width' ? t('Largura {0}', names[kind]) : axis === 'height' ? t('Altura {0}', names[kind]) : t('Tamanho {0}', names[kind])
    handle.setAttribute('aria-label', name)
    handle.title = name + ' ' + t('· Arraste para ajustar')
    handle.setAttribute('role', 'slider')
    handle.setAttribute('aria-orientation', axis === 'height' ? 'vertical' : 'horizontal')
    handle.onpointerdown = event => {
      if (event.button || !event.isPrimary || !view.editable) return
      const b = bounds()
      if (!b) return
      event.preventDefault()
      handle.focus({ preventScroll: true })
      drag = { id: event.pointerId, axis, handle, bounds: b, x: event.clientX, y: event.clientY }
      handle.setPointerCapture(event.pointerId)
      host.dataset.resizing = axis
      window.addEventListener('keydown', escape, true)
      window.addEventListener('blur', cancel)
    }
    handle.onpointermove = handle.onpointerup = move
    handle.onpointercancel = handle.onlostpointercapture = cancel
    handle.onkeydown = event => {
      const b = bounds()
      if (!b || !view.editable) return
      const step = event.shiftKey ? 10 : 1
      const key = axis === 'corner' ? 'width' : axis
      let delta: number
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') delta = step
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') delta = -step
      else if (event.key === 'Home') delta = b.min[key] - b.size[key]
      else if (event.key === 'End') delta = b.max[key] - b.size[key]
      else return
      event.preventDefault()
      event.stopPropagation()
      apply(preference(b, key, delta, delta))
    }
  }
  function refresh() {
    const b = bounds()
    if (!b) return
    if (kind === 'websiteCard') dom.toggleAttribute('data-compact', b.widthOnly && b.max.width < 420)
    for (const [grip, handle] of handles) {
      const axis = grip === 'corner' ? 'width' : grip
      if (grip === 'width' && kind === 'websiteCard') handle.hidden = b.widthOnly && b.min.width >= b.max.width
      handle.setAttribute('aria-valuemin', String(b.min[axis]))
      handle.setAttribute('aria-valuemax', String(b.max[axis]))
      const value = Math.max(b.min[axis], Math.round(b.size[axis]))
      handle.setAttribute('aria-valuenow', String(value))
      handle.setAttribute('aria-valuetext', value + ' ' + t('pixels'))
    }
  }
  function metadata() {
    if (!drag) layoutObject(dom, node)
  }
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refresh)
  observer?.observe(dom)
  // The citation count arrives asynchronously and reserves a margin beside
  // the title, even when the card's outer dimensions stay unchanged.
  const decorations = kind === 'websiteCard' ? new MutationObserver(refresh) : undefined
  decorations?.observe(dom, { attributes: true, attributeFilter: ['class', 'style', 'data-compact'] })
  if (kind === 'websiteCard') dom.addEventListener('pointerenter', refresh)
  dom.addEventListener('loadedmetadata', metadata, true)
  dom.addEventListener('thumbnail-ready', metadata)
  layoutObject(dom, node)
  return {
    update(next: PMNode) {
      cancel()
      node = next
      layoutObject(dom, next)
    },
    destroy() {
      cancel()
      observer?.disconnect()
      decorations?.disconnect()
      dom.removeEventListener('pointerenter', refresh)
      dom.removeEventListener('loadedmetadata', metadata, true)
      dom.removeEventListener('thumbnail-ready', metadata)
      host.remove()
    },
  }
}
