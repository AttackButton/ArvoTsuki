import { t } from '../i18n'
import { pdfButton } from './pdf-icon'

interface Navigation {
  jump(page: number): void
  zoom(percent: number, point?: { clientX: number; clientY: number }): void
  mode(continuous: boolean): void
  search(): void
  dismiss(): boolean
}

export function pdfNavigation(root: HTMLElement, nav: HTMLElement, pages: HTMLElement,
  sideReader: boolean, actions: Navigation, signal: AbortSignal) {
  let page = 1, count = 1, zoom = 100, continuous = true
  const group = nav.appendChild(document.createElement('div'))
  group.className = 'pdf-nav-pages'
  const previous = pdfButton('ChevronLeft', t('Página anterior'), () => actions.jump(page - 1))
  const next = pdfButton('ChevronRight', t('Próxima página'), () => actions.jump(page + 1))
  const input = document.createElement('input')
  input.type = 'number'
  input.min = '1'
  input.setAttribute('aria-label', t('Número da página'))
  input.title = t('Ir para a página com Enter')
  input.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    const value = Math.trunc(input.valueAsNumber)
    if (Number.isFinite(value)) actions.jump(Math.max(1, Math.min(count, value)))
    input.value = String(page)
    input.select()
  }
  input.onblur = () => { input.value = String(page) }
  const total = document.createElement('span')
  previous.disabled = input.disabled = next.disabled = true
  if (!sideReader) group.append(previous, input, total, next)
  const mode = pdfButton('GalleryVertical', t('Rolagem contínua'), () => {
    continuous = !continuous
    updateMode()
    actions.mode(continuous)
  })
  function updateMode() {
    mode.setAttribute('aria-pressed', String(continuous))
    mode.title = continuous ? t('Página única') : t('Rolagem contínua')
  }
  updateMode()
  const smaller = pdfButton('ZoomOut', t('Diminuir zoom do PDF'), () => scale(-1))
  const larger = pdfButton('ZoomIn', t('Aumentar zoom do PDF'), () => scale(1))
  const fit = document.createElement('button')
  fit.type = 'button'
  fit.className = 'pdf-scale'
  fit.title = t('Ajustar à largura') + ' (Ctrl+0)'
  fit.setAttribute('aria-label', t('Ajustar à largura'))
  fit.textContent = '100%'
  fit.onclick = () => scale(0)
  function scale(step: number, point?: WheelEvent) {
    const value = step === 0 ? 100 : Math.max(40, Math.min(300, zoom + step * 10))
    if (value === zoom) return
    zoom = value
    smaller.disabled = zoom === 40
    larger.disabled = zoom === 300
    fit.textContent = zoom + '%'
    actions.zoom(zoom, point)
  }
  let distance = 0, last = -Infinity, direction = 0
  root.addEventListener('wheel', event => {
    if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || !event.deltaY) return
    event.preventDefault()
    event.stopPropagation()
    const step = event.deltaY < 0 ? 1 : -1
    const threshold = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 60 : 1
    distance = step !== direction || event.timeStamp - last > 200 ? threshold : distance + Math.abs(event.deltaY)
    last = event.timeStamp
    direction = step
    if (distance >= threshold) { distance = 0; scale(step, event) }
  }, { signal, passive: false })

  const move = pdfButton('Hand', t('Mover'), () => setHand(!hand))
  move.setAttribute('aria-pressed', 'false')
  group.append(mode, smaller, fit, larger, move)
  let hand = false, temporary = false
  let drag: { x: number; y: number; top: number; left: number; id: number } | undefined
  function stop() {
    if (drag && pages.hasPointerCapture(drag.id)) pages.releasePointerCapture(drag.id)
    drag = undefined
    pages.removeAttribute('data-grabbing')
  }
  function setHand(enabled: boolean, notify = true) {
    hand = enabled
    move.setAttribute('aria-pressed', String(hand))
    pages.toggleAttribute('data-hand', hand || temporary)
    if (!hand && !temporary) stop()
    if (notify) nav.dispatchEvent(new CustomEvent('pdf-hand', { detail: hand }))
  }
  nav.addEventListener('pdf-select-tool', () => setHand(false, false), { signal })
  if (!root.hasAttribute('tabindex')) root.tabIndex = 0
  pages.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary ||
      (event.target as Element).closest('input, textarea, button, select, a')) return
    root.focus({ preventScroll: true })
    if (!hand && !temporary) return
    event.preventDefault()
    event.stopImmediatePropagation()
    pages.setPointerCapture(event.pointerId)
    pages.toggleAttribute('data-grabbing', true)
    drag = { x: event.clientX, y: event.clientY, top: root.scrollTop, left: root.scrollLeft, id: event.pointerId }
  }, { signal, capture: true })
  pages.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return
    const factor = root.offsetWidth / root.getBoundingClientRect().width
    root.scrollTop = drag.top - (event.clientY - drag.y) * factor
    root.scrollLeft = drag.left - (event.clientX - drag.x) * factor
  }, { signal })
  pages.addEventListener('pointerup', event => {
    if (drag?.id === event.pointerId) event.stopImmediatePropagation()
  }, { signal, capture: true })
  pages.addEventListener('click', event => {
    if ((hand || temporary) && !(event.target as Element).closest('button, a')) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, { signal, capture: true })
  pages.addEventListener('lostpointercapture', stop, { signal })
  function release() {
    if (temporary) {
      temporary = false
      setHand(hand, false)
    }
  }
  root.addEventListener('focusout', release, { signal })
  root.ownerDocument.defaultView?.addEventListener('blur', () => { stop(); release() }, { signal })
  root.addEventListener('keyup', event => {
    if (event.key === ' ') release()
  }, { signal })
  root.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || event.altKey) return
    const target = event.target as Element
    const command = event.ctrlKey || event.metaKey
    const key = event.key
    const field = target.closest('textarea, input, select')
    if (key === 'Escape') {
      if (!actions.dismiss()) {
        if (!hand && !temporary) return
        release()
        setHand(false)
      }
    } else if (command && key.toLowerCase() === 'f' && !event.shiftKey && !target.closest('textarea')) {
      actions.search()
    } else if (field) return
    else if (command && ['+', '=', '-', '0'].includes(key)) {
      scale(key === '0' ? 0 : key === '-' ? -1 : 1)
    } else if (command && (key === 'Home' || key === 'End')) actions.jump(key === 'Home' ? 1 : count)
    else if (command || event.shiftKey) return
    else if (key === 'PageUp' || key === 'PageDown') {
      const step = key === 'PageUp' ? -1 : 1
      if (continuous) root.scrollTop += Math.max(32, root.clientHeight - nav.offsetHeight - 24) * step
      else actions.jump(page + step)
    } else if (key === ' ' && !target.closest('button')) {
      temporary = true
      pages.toggleAttribute('data-hand', true)
    } else return
    event.preventDefault()
    event.stopImmediatePropagation()
  }, { signal, capture: true })
  return {
    mode,
    page(number: number, max: number) {
      count = max
      page = number
      previous.disabled = number <= 1
      next.disabled = number >= max
      input.disabled = false
      input.max = String(max)
      input.value = String(page)
      total.textContent = '/ ' + max
      input.style.width = (Math.max(2, String(max).length) + 1.5) + 'ch'
    },
  }
}
