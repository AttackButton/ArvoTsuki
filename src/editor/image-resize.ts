import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { MAX_IMAGE_DIMENSION } from '../shared/image-size'
import type { MediaOccurrence } from './media-actions'
import { imageMinimum, pageImageElement } from './sized-image-view'
import { setObjectSize, type Axis } from './object-size'
import './image-resize.css'

const grips = ['width', 'height', 'corner'] as const
type Grip = typeof grips[number]
const labels = { width: t('Largura da imagem'), height: t('Altura da imagem'), corner: t('Tamanho da imagem') }
interface Preview { pos: number; width: number }
const resize = new PluginKey<Preview | null>('folioImageResize')

function zoom(image: HTMLImageElement) {
  return image.currentCSSZoom || Number(getComputedStyle(image).getPropertyValue('--page-zoom')) || 1
}

export function imagePageSize(image: HTMLImageElement) {
  const rect = image.getBoundingClientRect()
  const scale = zoom(image)
  return { width: rect.width / scale, height: rect.height / scale }
}

function selected(state: EditorState) {
  return state.selection instanceof NodeSelection && state.selection.node.type.name === 'image' ? state.selection : null
}

function bounds(image: HTMLImageElement) {
  const size = imagePageSize(image)
  const ratio = image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : size.width / size.height
  const min = imageMinimum(image, ratio)
  const block = image.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6') ?? image.parentElement!
  const style = getComputedStyle(block)
  const column = block.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
  const maxWidth = Math.min(column || MAX_IMAGE_DIMENSION, window.innerHeight * 0.75 * ratio)
  const limit = (axis: Axis, maximum: number) => ({
    axis, ratio, current: size[axis], min: min[axis],
    max: Math.max(min[axis], Math.floor(Math.min(MAX_IMAGE_DIMENSION, maximum))),
  })
  const width = limit('width', maxWidth)
  const height = limit('height', maxWidth / ratio)
  // On a portrait the long side gives finer control over the corner.
  return { column, width, height, corner: ratio < 1 ? height : width }
}

// A percentage normally follows each line. For differently indented images,
// offer a single pixel width based on the widest line that fits every image.
export function sharedImageWidth(view: EditorView, cards: readonly MediaOccurrence[]) {
  let narrowest = Infinity, widest = 0
  let minimum = 1, maximum = MAX_IMAGE_DIMENSION
  let firstWidth: number | undefined
  let keepEqual = true
  for (const { node, pos } of cards) {
    const image = pageImageElement(view.nodeDOM(pos))
    if (!image?.naturalWidth || !image.naturalHeight || image.closest('td, th')) return
    const { column, width } = bounds(image)
    if (!width.current || column < width.min) return
    narrowest = Math.min(narrowest, column)
    widest = Math.max(widest, column)
    minimum = Math.max(minimum, width.min)
    maximum = Math.min(maximum, width.max)
    firstWidth ??= width.current
    // Preserve existing relative sizes even when they happen to look equal.
    if (node.attrs.widthPercent || Math.abs(width.current - firstWidth) >= 0.5) keepEqual = false
  }
  if (widest - narrowest < 1 || minimum > maximum) return
  return {
    keepEqual,
    forPercent: (percent: number) => Math.min(maximum, Math.max(minimum, Math.round(widest * percent / 100))),
  }
}

interface Drag {
  pointer: number
  grip: Grip
  axis: Axis
  pos: number
  node: PMNode
  startX: number
  startY: number
  current: number
  min: number
  max: number
  ratio: number
  zoom: number
}

function controls(view: EditorView) {
  const doc = view.dom.ownerDocument
  const win = doc.defaultView!
  const host = doc.createElement('div')
  host.className = 'image-resize-controls'
  host.hidden = true
  const measure = doc.createElement('span')
  measure.className = 'resize-measure'
  measure.hidden = true
  host.append(measure)
  let image: HTMLImageElement | null = null
  let drag: Drag | null = null

  // On small images the handles can cover every pixel. Route their context
  // menu through the actual image, keeping the pointer's screen position.
  host.addEventListener('contextmenu', event => {
    if (!image?.isConnected || !view.editable) return
    const opened = !image.dispatchEvent(new MouseEvent('contextmenu', event))
    if (opened) event.preventDefault()
    event.stopPropagation()
  })

  function commit(axis: Axis, value: number) {
    const selection = selected(view.state)
    if (!view.editable || !selection) return
    const { node, from } = selection
    const tr = view.state.tr.setMeta(resize, null)
    setObjectSize(tr, from, node, { [axis]: value })
    if (tr.docChanged) {
      tr.setSelection(NodeSelection.create(tr.doc, from))
      closeHistory(tr)
    }
    view.dispatch(tr)
  }

  function stop() {
    const active = drag
    drag = null
    if (!active) return
    const handle = handles[active.grip]
    if (handle.hasPointerCapture?.(active.pointer)) handle.releasePointerCapture(active.pointer)
    if (resize.getState(view.state)) view.dispatch(view.state.tr.setMeta(resize, null))
  }

  function escape(event: KeyboardEvent) {
    if (drag && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      stop()
    }
  }

  function moved(event: PointerEvent, done: boolean) {
    if (!drag || drag.pointer !== event.pointerId) return
    const selection = selected(view.state)
    if (!view.editable || !selection || selection.from !== drag.pos || selection.node !== drag.node) {
      stop()
      return
    }
    const { axis, current, ratio, min, max } = drag
    const dx = (event.clientX - drag.startX) / drag.zoom
    const dy = (event.clientY - drag.startY) / drag.zoom
    let delta = axis === 'width' ? dx : dy
    if (drag.grip === 'corner') {
      const other = axis === 'width' ? dy * ratio : dx / ratio
      if (Math.abs(other) > Math.abs(delta)) delta = other
    }
    const value = Math.min(max, Math.max(min, Math.round(current + delta)))
    if (done) {
      if (delta && value !== Math.round(current)) {
        drag = null
        commit(axis, value)
      } else stop()
    } else if (delta || resize.getState(view.state)) {
      const width = axis === 'width' ? value : value * ratio
      view.dispatch(view.state.tr.setMeta(resize, { pos: drag.pos, width }))
    }
  }

  function handle(grip: Grip) {
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'image-resize-handle resize-' + grip
    button.setAttribute('role', 'slider')
    button.setAttribute('aria-label', labels[grip])
    button.addEventListener('pointerdown', event => {
      const selection = selected(view.state)
      if (event.button !== 0 || event.isPrimary === false || drag || !selection || !image || !view.editable) return
      event.preventDefault()
      drag = { grip, pointer: event.pointerId, pos: selection.from, node: selection.node,
        startX: event.clientX, startY: event.clientY, ...bounds(image)[grip], zoom: zoom(image) }
      button.setPointerCapture(event.pointerId)
    })
    button.addEventListener('pointermove', event => moved(event, false))
    button.addEventListener('pointerup', event => moved(event, true))
    button.addEventListener('pointercancel', stop)
    button.addEventListener('lostpointercapture', stop)
    button.addEventListener('keydown', event => {
      if (drag || !image || !view.editable) return
      const { axis, current, min, max } = bounds(image)[grip]
      const step = event.shiftKey ? 10 : 1
      let next: number
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = current + step
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = current - step
      else if (event.key === 'Home') next = min
      else if (event.key === 'End') next = max
      else return
      event.preventDefault()
      event.stopPropagation()
      commit(axis, Math.max(min, Math.min(max, Math.round(next))))
    })
    host.append(button)
    return button
  }

  const handles = { width: handle('width'), height: handle('height'), corner: handle('corner') }
  const observer = win.ResizeObserver && new win.ResizeObserver(position)

  function position() {
    if (!image || !view.editable || !image.isConnected) { host.hidden = true; return }
    const rect = image.getBoundingClientRect()
    host.hidden = !rect.width || !rect.height
    if (host.hidden) return
    host.style.left = rect.left + 'px'
    host.style.top = rect.top + 'px'
    host.style.width = rect.width + 'px'
    host.style.height = rect.height + 'px'
    const article = image.closest('.paper-scroll')?.getBoundingClientRect()
    const clips = [view.dom.getBoundingClientRect()]
    if (article) clips.push(article)
    const limit = bounds(image)
    const preview = resize.getState(view.state)
    measure.hidden = !drag || !preview
    if (drag && preview) {
      measure.textContent = Math.round(preview.width) + ' × ' + Math.round(preview.width / drag.ratio) + ' px'
      measure.style.top = Math.max((article?.top ?? 0) + 6, rect.top - 35) + 'px'
      measure.style.left = Math.max(clips[0].left, Math.min(rect.right, clips[0].right) - 125) + 'px'
    }
    // On a thin banner or a tiny icon leave room for the corner grip.
    host.toggleAttribute('data-short', rect.height < 36)
    host.toggleAttribute('data-narrow', rect.width < 36)
    for (const grip of grips) {
      const { axis, current, min, max } = limit[grip]
      const button = handles[grip]
      button.setAttribute('aria-orientation', axis === 'width' ? 'horizontal' : 'vertical')
      button.setAttribute('aria-valuemin', String(min))
      button.setAttribute('aria-valuemax', String(max))
      button.setAttribute('aria-valuenow', String(Math.round(current)))
      button.setAttribute('aria-valuetext', Math.round(current) + ' ' + t('pixels'))
      button.title = labels[grip] + ' · ' + Math.round(current) + ' px'
      const x = grip === 'height' ? rect.left + rect.width / 2 : rect.right
      const y = grip === 'width' ? rect.top + rect.height / 2 : rect.bottom
      button.hidden = clips.some(clip => x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)
    }
  }

  function update() {
    const selection = selected(view.state)
    const next = view.editable && selection ? pageImageElement(view.nodeDOM(selection.from)) : null
    if (next !== image) {
      observer?.disconnect()
      image = next
      if (image) {
        doc.body.append(host)
        observer?.observe(image)
        observer?.observe(view.dom)
      } else {
        drag = null
        host.remove()
        // An editor can remain cached while another tab is visible. Discard
        // any uncommitted drag preview when that editor becomes read-only.
        if (resize.getState(view.state)) queueMicrotask(() => {
          if (!view.isDestroyed && !image && resize.getState(view.state)) view.dispatch(view.state.tr.setMeta(resize, null))
        })
      }
    }
    position()
  }
  update()
  win.addEventListener('scroll', position, true)
  win.addEventListener('resize', position)
  win.addEventListener('keydown', escape, true)
  win.addEventListener('blur', stop)
  return {
    update,
    destroy() {
      win.removeEventListener('scroll', position, true)
      win.removeEventListener('resize', position)
      win.removeEventListener('keydown', escape, true)
      win.removeEventListener('blur', stop)
      observer?.disconnect()
      host.remove()
    },
  }
}

// Live drag sizing is a view decoration. Only pointerup changes the document.
export const ImageResize = Extension.create({
  name: 'imageResize',
  addProseMirrorPlugins() {
    return [new Plugin<Preview | null>({
      key: resize,
      state: {
        init: () => null,
        apply(tr, previous) {
          const next = tr.getMeta(resize)
          if (next !== undefined) return next
          return tr.docChanged || tr.selectionSet ? null : previous
        },
      },
      props: {
        decorations(state) {
          const preview = resize.getState(state)
          if (!preview || selected(state)?.from !== preview.pos) return null
          return DecorationSet.create(state.doc, [Decoration.node(preview.pos, preview.pos + 1,
            { class: 'image-resize-preview', style: 'width: ' + preview.width + 'px; height: auto' })])
        },
      },
      view: controls,
    })]
  },
})
