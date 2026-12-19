import { t } from '../i18n'
import { pdfButton } from './pdf-icon'

const nightFlags = ['data-night-mode', 'data-night-pdf', 'data-night-monochrome', 'data-night-preserve-images']

export function pdfAppearance(viewer: HTMLElement, controls: HTMLElement, signal: AbortSignal) {
  const root = viewer.ownerDocument.documentElement
  const toggle = pdfButton('Moon', t('Modo noturno neste PDF'), () => {
    theme = viewer.hasAttribute('data-pdf-night') ? 'light' : 'dark'
    update()
  })
  const more = pdfButton('ChevronDown', t('Aparência deste PDF'), () => {
    panel.hidden = !panel.hidden
    more.setAttribute('aria-expanded', String(!panel.hidden))
  })
  more.setAttribute('aria-expanded', 'false')
  controls.append(toggle, more)
  const panel = document.createElement('div')
  panel.className = 'pdf-appearance'
  panel.hidden = true
  let theme = 'auto'
  let preserve: boolean | undefined
  const choices = [['auto', t('Seguir o {app}')], ['light', t('Claro')], ['dark', t('Escuro')]].map(([value, text]) => {
    const button = panel.appendChild(document.createElement('button'))
    button.type = 'button'
    button.textContent = text
    button.onclick = () => {
      theme = value
      if (theme === 'auto') preserve = undefined
      update()
      close()
      more.focus({ preventScroll: true })
    }
    return { value, button }
  })
  const label = panel.appendChild(document.createElement('label'))
  const images = label.appendChild(document.createElement('input'))
  images.type = 'checkbox'
  images.onchange = () => { preserve = images.checked; update() }
  label.append(t('Preservar imagens'))
  function update() {
    const { nightMode, nightPdf, nightPreserveImages, nightMonochrome } = root.dataset
    const dark = theme === 'auto' ? !!(nightMode && nightPdf) : theme === 'dark'
    images.checked = preserve ?? !!nightPreserveImages
    viewer.toggleAttribute('data-pdf-night', dark)
    viewer.toggleAttribute('data-pdf-images', images.checked)
    viewer.toggleAttribute('data-pdf-mono', !!nightMonochrome)
    toggle.setAttribute('aria-pressed', String(dark))
    for (const { value, button } of choices) button.setAttribute('aria-pressed', String(theme === value))
  }
  function close() {
    if (panel.hidden) return false
    panel.hidden = true
    more.setAttribute('aria-expanded', 'false')
    return true
  }
  root.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target as Node) && !more.contains(event.target as Node)) close()
  }, { signal, capture: true })
  const observer = new MutationObserver(update)
  observer.observe(root, { attributeFilter: nightFlags })
  signal.addEventListener('abort', () => observer.disconnect())
  update()
  return { panel, close }
}

// PDF.js records three corners per raster image, in canvas-relative coordinates.
// Complete the parallelogram so a rotated picture doesn't mask adjacent text.
function imageMask(points: ArrayLike<number>, width: number, height: number) {
  const mask = new Path2D()
  for (let i = 0; i + 5 < points.length; i += 6) {
    const x = points[i] * width, y = points[i + 1] * height
    const ax = points[i + 2] * width, ay = points[i + 3] * height
    const bx = points[i + 4] * width, by = points[i + 5] * height
    // Keep the same winding for overlapping images, even if one is flipped.
    const reverse = (ax - x) * (by - y) < (ay - y) * (bx - x)
    mask.moveTo(x, y)
    mask.lineTo(reverse ? bx : ax, reverse ? by : ay)
    mask.lineTo(ax + bx - x, ay + by - y)
    mask.lineTo(reverse ? ax : bx, reverse ? ay : by)
    mask.closePath()
  }
  return mask
}

// Only the active night rendering needs a second bitmap. Always paint from
// the untouched page, leaving the PDF text layer, selection and marks in place.
export function watchPdfNightMode(canvas: HTMLCanvasElement, images?: ArrayLike<number>, viewer?: HTMLElement) {
  const root = canvas.ownerDocument.documentElement
  const { width, height } = canvas
  let original: OffscreenCanvas | undefined
  function refresh() {
    const { nightMode, nightPdf } = root.dataset
    const active = viewer ? viewer.hasAttribute('data-pdf-night') : nightMode && nightPdf
    const nightMonochrome = viewer ? viewer.hasAttribute('data-pdf-mono') : root.dataset.nightMonochrome
    const nightPreserveImages = viewer ? viewer.hasAttribute('data-pdf-images') : root.dataset.nightPreserveImages
    if (!active && !original) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (!original) {
      const copy = new OffscreenCanvas(width, height)
      const source = copy.getContext('2d')
      if (!source) return
      source.drawImage(canvas, 0, 0)
      original = copy
    }
    ctx.save()
    ctx.resetTransform()
    if (active) {
      // Compress the extremes to charcoal and off-white. Rotate inverted
      // colors back toward their original hues for charts and diagrams.
      ctx.filter = nightMonochrome ? 'grayscale(1) invert(90%)' : 'invert(90%) hue-rotate(180deg)'
      ctx.drawImage(original, 0, 0)
      if (nightPreserveImages && images?.length) {
        ctx.filter = 'none'
        ctx.clip(imageMask(images, width, height))
        ctx.drawImage(original, 0, 0)
      }
    } else {
      ctx.drawImage(original, 0, 0)
      original = undefined
    }
    ctx.restore()
  }
  const observer = new MutationObserver(refresh)
  observer.observe(viewer ?? root, { attributeFilter: viewer ?
    ['data-pdf-night', 'data-pdf-images', 'data-pdf-mono'] : nightFlags })
  refresh()
  return () => observer.disconnect()
}
