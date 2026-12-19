import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import type { NodeView } from '@tiptap/pm/view'
import { objectMinimum } from './object-minimum'

export function imageMinimum(image: HTMLImageElement, ratio: number) {
  const min = objectMinimum('image', ratio)
  if (image.naturalWidth && image.naturalHeight) {
    min.width = Math.min(min.width, image.naturalWidth)
    min.height = Math.min(min.height, image.naturalHeight)
  }
  return min
}

export function layoutPageImage(image: HTMLImageElement) {
  if (!image.naturalWidth || !image.naturalHeight) return
  const ratio = image.naturalWidth / image.naturalHeight
  // Apply both constraints to the width so even a height-sized portrait
  // shrinks proportionally inside an indented or narrow paragraph.
  image.style.setProperty('--image-width-at-height-limit', (75 * ratio) + 'vh')
  const width = Number(image.getAttribute('width'))
  const height = Number(image.getAttribute('height'))
  const percent = Number(image.dataset.widthPercent)
  const min = imageMinimum(image, ratio)
  image.style.setProperty('--image-minimum-width', Math.min(min.width, min.height * ratio) + 'px')
  // Keep older notes recoverable without rewriting their saved dimensions.
  // A percentage on a GIF is relative to the column, not to its own toolbar.
  const card = image.closest<HTMLElement>('.animation-card')
  const relative = percent ? 'max(' + min.width + 'px, ' + percent + '%)' : ''
  card?.style.setProperty('--animation-width', relative)
  const preferred = width ? Math.max(width, min.width) + 'px' :
    height ? Math.max(height, min.height) * ratio + 'px' : card && percent ? '100%' : relative
  image.style.setProperty('--image-preferred-width', preferred)
}

export function updatePageImageSize(image: HTMLImageElement, node: PMNode) {
  for (const axis of ['width', 'height', 'widthPercent']) {
    const attribute = axis === 'widthPercent' ? 'data-width-percent' : axis
    if (node.attrs[axis]) image.setAttribute(attribute, String(node.attrs[axis]))
    else image.removeAttribute(attribute)
  }
  layoutPageImage(image)
}

export function sizedImageView(initial: PMNode): NodeView {
  let node = initial
  const spec = node.type.spec.toDOM!(node)
  const image = DOMSerializer.renderSpec(document, spec).dom as HTMLImageElement
  image.dataset.pageImage = ''

  const layout = () => layoutPageImage(image)
  image.addEventListener('load', layout)
  layout()
  return {
    dom: image,
    update(next) {
      if (node.type !== next.type || node.attrs.src !== next.attrs.src || node.attrs.sourceUrl !== next.attrs.sourceUrl ||
        node.attrs.documentId !== next.attrs.documentId || node.attrs.alt !== next.attrs.alt || node.attrs.title !== next.attrs.title ||
        node.attrs.playbackMode !== next.attrs.playbackMode) return false
      node = next
      updatePageImageSize(image, node)
      return true
    },
    destroy() { image.removeEventListener('load', layout) },
  }
}

export function pageImageElement(dom: Node | null): HTMLImageElement | null {
  if (dom instanceof HTMLImageElement) return dom
  return dom instanceof HTMLElement ? dom.querySelector<HTMLImageElement>('img[data-page-image]') : null
}

export function pageImageRoot(target: Element) {
  return target.closest('.animation-card') ?? target.closest('img[data-page-image]')
}
