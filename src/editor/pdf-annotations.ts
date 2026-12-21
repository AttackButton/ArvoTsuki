import { t } from '../i18n'
import type { HighlightBox, ReadingMark } from '../shared/attachment-state'
import { pdfButton } from './pdf-icon'

export function markKind(m: ReadingMark) {
  return m.kind ?? (m.boxes.length ? 'highlight' : 'bookmark')
}
export function markY(m: ReadingMark) {
  return m.point?.[1] ?? m.boxes[0]?.[1] ?? 0
}
export function orderMarks(a: ReadingMark, b: ReadingMark) {
  return a.page - b.page || markY(a) - markY(b) || (a.boxes[0]?.[0] ?? 0) - (b.boxes[0]?.[0] ?? 0)
}
export function newMark(page: number, label: string, kind: ReadingMark['kind']): ReadingMark {
  return { page, label, kind, id: crypto.randomUUID(), boxes: [] }
}
export function pagePoint(el: Element, e: MouseEvent): [number, number] {
  const bounds = el.getBoundingClientRect()
  const fraction = (x: number) => Math.max(0, Math.min(1, x))
  return [fraction((e.clientX - bounds.left) / bounds.width), fraction((e.clientY - bounds.top) / bounds.height)]
}

export function pdfSelection(pages: Element | null) {
  if (!pages) return
  const sel = pages.ownerDocument.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount || !pages.contains(sel.focusNode) || !pages.contains(sel.anchorNode))
    return
  return sel
}

export function selectionMark(pages: HTMLElement): ReadingMark | undefined {
  const sel = pdfSelection(pages)
  if (!sel) return
  const range = sel.getRangeAt(0)
  const parts: { page: number; boxes: HighlightBox[] }[] = []
  const labels: string[] = []
  for (const page of pages.querySelectorAll<HTMLElement>('.document-pdf-page[data-page]')) {
    const layer = page.querySelector('.pdf-text-layer')
    if (!layer || !range.intersectsNode(layer)) continue
    const r = range.cloneRange()
    if (!layer.contains(r.startContainer)) r.setStart(layer, 0)
    if (!layer.contains(r.endContainer)) r.setEnd(layer, layer.childNodes.length)
    const bounds = page.getBoundingClientRect()
    const boxes: HighlightBox[] = []
    for (const rect of r.getClientRects()) {
      const left = Math.max(rect.left, bounds.left),
        top = Math.max(rect.top, bounds.top)
      const w = Math.min(rect.right, bounds.right) - left,
        h = Math.min(rect.bottom, bounds.bottom) - top
      if (w <= 0 || h <= 0) continue
      const box: HighlightBox = [
        (left - bounds.left) / bounds.width,
        (top - bounds.top) / bounds.height,
        w / bounds.width,
        h / bounds.height,
      ]
      if (!boxes.length || !boxes.at(-1)!.every((v, i) => v === box[i])) boxes.push(box)
    }
    if (!boxes.length) continue
    parts.push({ page: Number(page.dataset.page), boxes })
    const text = r.cloneContents()
    for (const br of text.querySelectorAll('br')) br.replaceWith('\n')
    labels.push(text.textContent?.trim() || r.toString().trim())
  }
  const label = labels.join('\n').trim()
  if (!parts.length || !label) return
  const [first, ...more] = parts
  return { ...newMark(first.page, label, 'quote'), boxes: first.boxes, ...(more.length && { more }) }
}

export function markBoxes(m: ReadingMark, page: number): HighlightBox[] {
  if (m.page !== page) return m.more?.find((p) => p.page === page)?.boxes ?? []
  if (m.boxes.length) return m.boxes
  return [[m.point?.[0] ?? 0.96, markY(m), 0.025, 0.025]]
}

export function pointHits(m: ReadingMark, page: number, x: number, y: number) {
  return markBoxes(m, page).some(([a, b, w, h]) => a <= x && b <= y && a + w >= x && b + h >= y)
}
export function placeBox(el: HTMLElement, [x, y, w, h]: HighlightBox) {
  Object.assign(el.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' })
}
export function drawAnnotations(pages: HTMLElement, marks: ReadingMark[], selected: Set<string>, flash?: string) {
  for (const page of pages.querySelectorAll<HTMLElement>('.document-pdf-page[data-page]')) {
    const n = Number(page.dataset.page)
    const fragment = document.createDocumentFragment()
    for (const mark of marks) {
      const kind = markKind(mark)
      const pulse = mark.id === flash
      if (kind === 'quote' && !pulse) continue
      const style = (el: HTMLElement) => {
        el.dataset.pdfMark = mark.id
        if (mark.color) el.style.setProperty('--mark-color', mark.color)
        el.classList.toggle('pdf-selected', selected.has(mark.id))
        el.classList.toggle('pdf-pulse', pulse)
        fragment.append(el)
      }
      if (mark.boxes.length)
        for (const box of markBoxes(mark, n)) {
          const el = document.createElement('span')
          el.className = kind === 'crop' ? 'pdf-crop' : 'pdf-highlight'
          placeBox(el, box)
          style(el)
        }
      if (n === mark.page && (!mark.boxes.length || mark.comment)) {
        const comment = kind === 'comment' || !!mark.comment
        const pin = pdfButton(
          comment ? 'MessageSquare' : 'Bookmark',
          comment ? t('Abrir comentário') : t('Ir ao marcador')
        )
        pin.title = mark.comment || mark.label
        pin.className = 'pdf-note-pin'
        pin.style.left = 'clamp(0px, ' + (mark.point?.[0] ?? 0.96) * 100 + '%, 100% - 26px)'
        pin.style.top = 'clamp(0px, ' + markY(mark) * 100 + '%, 100% - 26px)'
        style(pin)
      }
    }
    page.querySelectorAll(':scope > [data-pdf-mark]').forEach((el) => el.remove())
    page.append(fragment)
  }
}
