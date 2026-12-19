import { t } from '../i18n'
export const copyGlyphs = {
  copy: 'M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM5 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2',
  copied: 'M4 12l5 5L20 6',
  failed: 'M6 6l12 12M6 18L18 6',
}

export function mountTableCopyButton(wrapper: HTMLElement, table: HTMLTableElement, copy: () => boolean) {
  const doc = wrapper.ownerDocument
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'table-copy-button'
  button.contentEditable = 'false'
  button.hidden = true
  const label = t('Copiar tabela inteira')
  button.setAttribute('aria-label', label)
  const svg = button.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'svg'))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = svg.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'path'))
  function icon(state: keyof typeof copyGlyphs) {
    path.setAttribute('d', copyGlyphs[state])
    button.dataset.copyState = state
    button.title = state === 'copy' ? label : state === 'copied' ? t('Tabela copiada') : t('Falha ao copiar a tabela')
  }
  icon('copy')
  wrapper.append(button)
  let reveal: ReturnType<typeof setTimeout> | undefined
  let dismiss: ReturnType<typeof setTimeout> | undefined
  let feedback: ReturnType<typeof setTimeout> | undefined

  // Keep the button above the visible corner even when the last column is
  // offscreen. CSS anchors handle vertical movement and the wrapper's clip.
  function position() {
    if (button.hidden) return
    const grid = table.getBoundingClientRect()
    const zoom = table.currentCSSZoom || 1
    const editor = wrapper.closest('.tiptap')
    const right = Math.min(wrapper.getBoundingClientRect().right, editor?.getBoundingClientRect().right ?? Infinity)
    const x = Math.min(grid.right + 2 * zoom, right - button.getBoundingClientRect().width)
    button.style.setProperty('--copy-x', (x - grid.left) / zoom + 'px')
    const viewport = wrapper.closest('.paper-scroll')
    button.style.visibility = viewport && grid.top - button.offsetHeight * zoom < viewport.getBoundingClientRect().top ? 'hidden' : ''
  }
  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(position)
  function hide() {
    clearTimeout(reveal)
    if (button.hidden) return
    clearTimeout(dismiss)
    clearTimeout(feedback)
    dismiss = undefined
    doc.removeEventListener('scroll', position, true)
    resize?.disconnect()
    button.hidden = true
    icon('copy')
  }
  // The pointer may briefly leave the wrapper while crossing the corner.
  function leave() {
    clearTimeout(reveal)
    if (!button.hidden && !dismiss) dismiss = setTimeout(hide, 300)
  }
  function keep() {
    clearTimeout(dismiss)
    dismiss = undefined
  }
  function hover(event: PointerEvent) {
    if (event.target === button) return
    if (event.buttons || event.pointerType === 'touch') return hide()
    if (!(event.target instanceof Element) || event.target.closest('table') !== table) return leave()
    keep()
    if (!button.hidden) return
    clearTimeout(reveal)
    reveal = setTimeout(() => {
      button.hidden = false
      position()
      resize?.observe(wrapper)
      resize?.observe(table)
      doc.addEventListener('scroll', position, true)
    }, 500)
  }
  button.onpointerenter = keep
  button.onpointerleave = leave
  button.onpointerdown = e => { e.preventDefault(); e.stopPropagation() }
  button.onclick = event => {
    event.stopPropagation()
    clearTimeout(feedback)
    icon(copy() ? 'copied' : 'failed')
    feedback = setTimeout(() => icon('copy'), 1400)
  }
  wrapper.addEventListener('pointermove', hover)
  wrapper.addEventListener('pointerleave', leave)
  wrapper.addEventListener('pointercancel', hide)
  return () => {
    hide()
    wrapper.removeEventListener('pointermove', hover)
    wrapper.removeEventListener('pointerleave', leave)
    wrapper.removeEventListener('pointercancel', hide)
    button.remove()
  }
}
