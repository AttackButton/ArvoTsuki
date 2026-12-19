import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { t } from '../i18n'
import type { AttachmentState, HighlightBox, ReadingMark } from '../shared/attachment-state'
import type { LibraryOccurrence } from '../shared/link-occurrences'
import { pdfDestination } from '../shared/pdf-link'
import { defaultPdfColors } from '../shared/pdf-preferences'
import { pdfWorkspace, type PdfEdit } from './pdf-workspace'
import type { Reading } from './attachment-reading'
import { pdfButton, pdfIcon } from './pdf-icon'
import {
  drawAnnotations,
  markBoxes,
  markKind,
  markY,
  newMark,
  orderMarks,
  pagePoint,
  placeBox,
  pointHits,
  selectionMark,
} from './pdf-annotations'
import { PdfPanel, type PanelState, type PdfTargets } from './pdf-mark-panel'
import './pdf-marks.css'

type Tool = 'arrow' | 'objects' | 'hand' | 'point' | 'comment' | 'crop' | number

export function pdfMarks(
  nav: HTMLElement,
  pages: HTMLElement,
  reading: Reading,
  showPage: (page: number, y?: number) => void
) {
  const preview = nav.closest<HTMLElement>('.document-preview')!
  const controller = new AbortController()
  const { signal } = controller
  const group = nav.appendChild(document.createElement('div'))
  group.className = 'pdf-annotation-tools'
  const host = nav.appendChild(document.createElement('div'))
  host.className = 'pdf-panel-host'
  const react = createRoot(host)
  const feedback = nav.appendChild(document.createElement('span'))
  feedback.className = 'pdf-notice'
  feedback.setAttribute('role', 'status')
  const status = (message: string, timeout = 3600) => {
    if (signal.aborted) return
    feedback.textContent = message
    window.clearTimeout(timer)
    timer = window.setTimeout(() => (feedback.textContent = ''), timeout)
  }
  const error = (err: unknown) => status(err instanceof Error ? err.message : String(err), 9000)
  let timer = 0,
    flashTimer = 0,
    current = 0,
    epoch = 0
  let tool: Tool = 'arrow',
    selected = new Set<string>(),
    flash: string | undefined
  let marks: ReadingMark[] = [],
    rows: LibraryOccurrence[] = []
  let confirm: boolean | undefined, panel: PanelState | undefined, lastList: PanelState | undefined
  let pending = false,
    saving = false,
    configured = false,
    unavailable = false
  let config: PdfTargets = { targets: [], copy: false, format: 'panel', color: 'mark' }
  let lastSelection: ReadingMark | undefined
  const colors = () => reading.preferences()?.pdfColors ?? defaultPdfColors
  const auto = document.createElement('input')
  auto.type = 'checkbox'
  const toggle = document.createElement('label')
  toggle.append(auto, t('Criar link'))
  const destinations = pdfButton('ChevronDown', t('Destinos e aparência'), () => targetMenu())
  destinations.className = 'pdf-link-targets'
  const arrow = pdfButton('MousePointer2', t('Selecionar texto'), () => setTool('arrow'))
  const palette = defaultPdfColors.map((_, i) => {
    const b = pdfButton('Check', t('Cor {0}', i + 1), () => {
      const before = chosen().filter((m) => markKind(m) === 'highlight' || m.kind === 'crop')
      if (tool === 'objects' && before.length) {
        const after = before.map((m) => ({ ...m, color: colors()[i] }))
        void commit({ before, after }, lastList)
        return
      }
      const selection = selectionMark(pages)
      if (selection) highlight(selection, i)
      else setTool(tool === i ? 'arrow' : i)
    })
    b.className = 'pdf-swatch'
    return b
  })
  const highlightButton = pdfButton('Highlighter', t('Destacar seleção'), () => {
    const selection = selectionMark(pages)
    if (selection) highlight(selection, typeof tool === 'number' ? tool : 0)
    else status(t('Selecione um trecho de texto nesta página.'))
  })
  const bookmark = pdfButton('BookmarkPlus', t('Adicionar marcador'), () => {
    if (!current) return
    const label = t('Página') + ' ' + current
    if (!pdfWorkspace()) void reading.change({ type: 'mark', page: current, label, boxes: [] }).catch(error)
    else create(newMark(current, label, 'bookmark'))
  })
  const point = pdfButton('Pin', t('Marcar um ponto'), () => setTool(tool === 'point' ? 'arrow' : 'point'))
  const comment = pdfButton('MessageSquarePlus', t('Inserir balões'), () =>
    setTool(tool === 'comment' ? 'arrow' : 'comment')
  )
  const crop = pdfButton('Crop', t('Recortar área'), () => setTool(tool === 'crop' ? 'arrow' : 'crop'))
  const objects = pdfButton('SquareMousePointer', t('Selecionar marcações'), () =>
    setTool(tool === 'objects' ? 'arrow' : 'objects')
  )
  const list = pdfButton('List', t('Marcadores e destaques'), () =>
    open(panel?.type === 'marks' ? undefined : { type: 'marks' })
  )
  const send = pdfButton('Send', t('Enviar para nota…'), () => {
    const selection = selectionMark(pages)
    if (selection) open({ type: 'target', send: [known(selection) ?? selection] })
    else if (selected.size) open({ type: 'target', send: chosen() })
    else open({ type: 'marks' })
  })
  const trash = pdfButton('Trash2', t('Excluir seleção'), () => void deleteSelected())
  trash.className = 'pdf-danger'
  group.append(
    arrow,
    ...palette,
    toggle,
    destinations,
    bookmark,
    point,
    highlightButton,
    comment,
    crop,
    objects,
    list,
    send,
    trash
  )
  for (const b of [...palette, highlightButton, send]) b.onmousedown = (e) => e.preventDefault()
  auto.onchange = () => {
    if (auto.checked && (!configured || (!config.copy && !config.targets.length))) {
      auto.checked = false
      targetMenu(true)
    }
  }
  function targetMenu(enable = false) {
    if (!configured && !config.targets.length) {
      const pageId = pdfWorkspace()?.current()
      if (pageId && !pdfWorkspace()?.preferences()?.readOnlyPageIds.includes(pageId))
        config = { ...config, targets: [{ pageId, at: 'end' }] }
    }
    open({ type: 'target', enable })
  }
  function controls() {
    const saved = marks.some((m) => m.page === current && markKind(m) === 'bookmark' && !m.point)
    bookmark.disabled = !current || saving || saved
    bookmark.title = saved ? t('Página marcada') : t('Adicionar marcador')
    bookmark.setAttribute('aria-label', bookmark.title)
    bookmark.replaceChildren(pdfIcon(saved ? 'BookmarkCheck' : 'BookmarkPlus'))
    const count = marks.filter((m) => markKind(m) !== 'quote').length
    list.replaceChildren(pdfIcon('List'), count ? String(count) : '')
    list.setAttribute('aria-expanded', String(panel?.type === 'marks'))
    const names = pdfWorkspace()?.pages()
    const destination =
      config.targets.length === 1
        ? names?.find((p) => p.id === config.targets[0].pageId)?.name
        : config.targets.length
          ? t('{0} notas', config.targets.length)
          : t('Copiar link')
    const caption = document.createElement('span')
    if (auto.checked && destination) caption.textContent = destination
    destinations.replaceChildren(caption, pdfIcon('ChevronDown'))
    for (const [i, b] of palette.entries()) {
      const color = colors()[i]
      b.style.setProperty('--mark-color', color)
      b.title = t('Cor {0}', i + 1) + ' · ' + color
      b.setAttribute('aria-pressed', String(i === tool))
    }
    arrow.setAttribute('aria-pressed', String(tool === 'arrow'))
    objects.setAttribute('aria-pressed', String(tool === 'objects'))
    point.setAttribute('aria-pressed', String(tool === 'point'))
    comment.setAttribute('aria-pressed', String(tool === 'comment'))
    crop.setAttribute('aria-pressed', String(tool === 'crop'))
    trash.hidden = !selected.size
    pages.dataset.pdfTool = String(tool)
  }
  function setTool(next: Tool) {
    tool = next
    if (next !== 'hand') nav.dispatchEvent(new Event('pdf-select-tool'))
    if (next !== 'objects') select([])
    if (next !== 'arrow') pages.ownerDocument.getSelection()?.removeAllRanges()
    controls()
    preview.focus({ preventScroll: true })
  }
  function select(items: ReadingMark[]) {
    selected = new Set(items.map((m) => m.id))
    controls()
    paint()
    render()
  }
  function chosen() {
    return marks.filter((m) => selected.has(m.id))
  }
  function paint() {
    drawAnnotations(pages, marks, selected, flash)
  }
  function pulse(id: string) {
    flash = id
    paint()
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      flash = undefined
      paint()
    }, 1700)
  }
  function jump(mark: ReadingMark) {
    if (preview.clientWidth < 665) open()
    showPage(mark.page, markY(mark))
    pulse(mark.id)
    preview.focus({ preventScroll: true })
  }
  function open(next?: PanelState) {
    if (next) nav.dispatchEvent(new Event('pdf-close-outline'))
    if (next?.type === 'marks' || next?.type === 'links') lastList = next
    if (!next) lastList = undefined
    panel = next
    controls()
    render()
    if (!next) preview.focus({ preventScroll: true })
    if (next?.type === 'marks' || next?.type === 'links') void loadRows()
  }
  let rowsLoaded = false
  async function loadRows() {
    const workspace = pdfWorkspace()
    if (!workspace) return false
    const request = ++epoch
    rowsLoaded = false
    pending = true
    render()
    try {
      const links = await workspace.links(reading.id)
      if (request !== epoch) return false
      rows = links
      rowsLoaded = true
      return true
    } catch (err) {
      if (request !== epoch) return false
      rows = []
      error(err)
      return false
    } finally {
      if (request === epoch) {
        pending = false
        render()
      }
    }
  }
  function render() {
    if (signal.aborted) return
    if (!panel) return react.render(null)
    const view = panel
    react.render(
      createElement(PdfPanel, {
        panel,
        marks,
        rows,
        confirm,
        busy: saving,
        pending,
        rowsLoaded,
        selected,
        config,
        show: open,
        go: jump,
        select,
        cancel: () => open(lastList),
        setConfirm: (value) => {
          void reading.change({ type: 'confirmDelete', value }).catch(error)
        },
        comment: (mark, next, fresh) => {
          if (fresh) create(next)
          else void commit({ before: [mark], after: [next] }, lastList)
        },
        remove: (items, links) => remove(items, links),
        copy: (mark) =>
          void commit({ before: [], after: [], send: { ...config, marks: [mark], targets: [], copy: true } }, lastList),
        target: (settings) => {
          if (view.type !== 'target') return
          if (view.move)
            return void commit({ before: [], after: [], remove: view.move, moveTo: settings.targets[0] }, lastList)
          if (view.send) {
            const fresh = view.send.filter((item) => !marks.some((m) => m.id === item.id))
            return void commit({ before: [], after: fresh, send: { ...settings, marks: view.send } }, lastList)
          }
          config = settings
          configured = true
          if (view.enable) auto.checked = true
          open()
        },
      })
    )
  }
  function refresh(state: AttachmentState) {
    if (signal.aborted) return
    marks = [...state.marks].sort(orderMarks)
    for (const id of selected) if (!marks.some((m) => m.id === id)) selected.delete(id)
    confirm = state.confirmDelete
    controls()
    paint()
    render()
  }
  async function commit(edit: PdfEdit, next?: PanelState) {
    const workspace = pdfWorkspace()
    if (unavailable || saving || !workspace) return
    saving = true
    controls()
    render()
    try {
      await workspace.edit(reading, edit)
      if (signal.aborted) return
      if (edit.send) {
        status(edit.send.targets.length ? t('Enviado para {0} notas.', edit.send.targets.length) : t('Link copiado.'))
      } else if (edit.moveTo) status(t('Links movidos.'))
      else if (edit.before.length && !edit.after.length) status(t('Removido. Ctrl+Z para desfazer.'))
      selected.clear()
      if (edit.after[0]?.kind !== 'quote') pages.ownerDocument.getSelection()?.removeAllRanges()
      open(next)
      preview.focus({ preventScroll: true })
      paint()
    } catch (err) {
      error(err)
    } finally {
      saving = false
      controls()
      render()
    }
  }
  async function undo() {
    const workspace = pdfWorkspace()
    if (!workspace || unavailable) return
    try {
      await workspace.undo(reading)
      if (signal.aborted) return
      status(t('Alteração desfeita.'))
      if (panel) open(lastList)
    } catch (err) {
      error(err)
    }
  }
  function create(mark: ReadingMark) {
    lastSelection = mark
    void commit({ before: [], after: [mark], ...(auto.checked && { send: { ...config, marks: [mark] } }) }, lastList)
  }
  function known(mark: ReadingMark) {
    return lastSelection &&
      lastSelection.page === mark.page &&
      lastSelection.label === mark.label &&
      JSON.stringify(mark.boxes) === JSON.stringify(lastSelection.boxes)
      ? marks.find((m) => m.id === lastSelection!.id)
      : undefined
  }
  function highlight(mark: ReadingMark, i: number) {
    const old = known(mark)
    const next = { ...mark, kind: 'highlight' as const, color: colors()[i] }
    if (old) void commit({ before: [old], after: [{ ...old, kind: 'highlight', color: next.color }] }, lastList)
    else create(next)
  }
  function remove(items: ReadingMark[], links: LibraryOccurrence[]) {
    if (pending || !rowsLoaded) return
    const retained = items.filter((item) =>
      rows.some((row) => pdfDestination(row.href)?.mark === item.id && !links.includes(row))
    )
    const after = retained.map((m) => ({ ...m, kind: 'quote' as const, comment: undefined, color: undefined }))
    void commit({ before: items, after, remove: links }, lastList)
  }
  async function deleteSelected() {
    const items = chosen()
    if (!items.length || saving) return
    if (!(await loadRows()) || signal.aborted) return
    const links = rows.filter((row) => items.some((m) => pdfDestination(row.href)?.mark === m.id))
    if (items.length > 1 || links.length || (confirm ?? reading.preferences()?.pdfConfirmDelete))
      open({ type: 'delete', marks: items, rows: links, fromLink: false })
    else remove(items, [])
  }
  function hit(e: MouseEvent) {
    const el = e.target as HTMLElement
    const pin = el.closest<HTMLElement>('[data-pdf-mark]')
    if (pin) return marks.find((m) => m.id === pin.dataset.pdfMark)
    const page = el.closest<HTMLElement>('.document-pdf-page')
    if (!page) return
    const [x, y] = pagePoint(page, e)
    return marks.find((m) => markKind(m) !== 'quote' && pointHits(m, Number(page.dataset.page), x, y))
  }
  let drag: { page: HTMLElement; start: [number, number]; box: HTMLElement; add: boolean } | undefined
  let moving:
    | { page: HTMLElement; start: [number, number]; mark: ReadingMark; pin: HTMLElement; point?: [number, number] }
    | undefined
  function clearDrag() {
    drag?.box.remove()
    drag = undefined
    if (moving) {
      moving.pin.style.removeProperty('transform')
      moving = undefined
    }
  }
  function dragBox(e: PointerEvent): HighlightBox {
    const {
      page,
      start: [x, y],
    } = drag!
    const [x2, y2] = pagePoint(page, e)
    return [Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y)]
  }
  pages.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || !e.isPrimary || pages.hasAttribute('data-hand')) return
      const page = (e.target as Element).closest<HTMLElement>('.document-pdf-page')
      if (!page) return
      lastSelection = undefined
      if (tool === 'comment' || tool === 'point') {
        e.preventDefault()
        const rename = tool === 'point'
        const number = Number(page.dataset.page)
        const mark = rename
          ? newMark(number, t('Página') + ' ' + number, 'bookmark')
          : newMark(number, t('Comentário'), 'comment')
        open({ type: 'comment', fresh: true, rename, mark: { ...mark, point: pagePoint(page, e) } })
      } else if (tool === 'objects' || tool === 'crop') {
        e.preventDefault()
        preview.focus({ preventScroll: true })
        const mark = hit(e)
        const add = e.ctrlKey || e.metaKey || e.shiftKey
        clearDrag()
        if (mark && tool === 'objects') {
          const list = add ? chosen().filter((m) => m.id !== mark.id) : []
          if (!add || !selected.has(mark.id)) list.push(mark)
          select(list)
          if (!add && mark.point && markKind(mark) !== 'quote') {
            const pin = page.querySelector<HTMLElement>('.pdf-note-pin[data-pdf-mark="' + mark.id + '"]')
            if (pin) {
              moving = { page, start: pagePoint(page, e), mark, pin }
              pages.setPointerCapture(e.pointerId)
            }
          }
          return
        }
        const box = page.appendChild(document.createElement('div'))
        box.className = 'pdf-drag-box'
        drag = { page, start: pagePoint(page, e), box, add }
        pages.setPointerCapture(e.pointerId)
      }
    },
    { signal }
  )
  pages.addEventListener(
    'pointermove',
    (e) => {
      if (drag) placeBox(drag.box, dragBox(e))
      if (moving) {
        const { page, pin, start, mark } = moving
        const [x, y] = pagePoint(page, e)
        const [px, py] = mark.point!
        const limit = (v: number) => Math.max(0, Math.min(1, v))
        const point: [number, number] = [limit(px + x - start[0]), limit(py + y - start[1])]
        const dx = (point[0] - px) * page.clientWidth,
          dy = (point[1] - py) * page.clientHeight
        if (!moving.point && Math.hypot(dx, dy) < 4) return
        moving.point = point
        pin.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'
      }
    },
    { signal }
  )
  pages.addEventListener('pointercancel', clearDrag, { signal })
  pages.addEventListener('lostpointercapture', clearDrag, { signal })
  pages.addEventListener(
    'pointerup',
    (e) => {
      if (e.button !== 0 || !e.isPrimary || pages.hasAttribute('data-hand')) return
      if (moving) {
        const { mark, point } = moving
        clearDrag()
        if (point && tool === 'objects') void commit({ before: [mark], after: [{ ...mark, point }] }, lastList)
        return
      }
      if (drag) {
        const page = Number(drag.page.dataset.page),
          add = drag.add
        const box = dragBox(e),
          [x, y, w, h] = box
        clearDrag()
        if (tool === 'crop' && w > 0.003 && h > 0.003)
          open({
            type: 'comment',
            fresh: true,
            rename: true,
            mark: {
              ...newMark(page, t('Recorte') + ' · ' + t('Pág.') + ' ' + page, 'crop'),
              boxes: [box],
              color: colors()[0],
            },
          })
        else if (tool === 'objects')
          select(
            marks.filter(
              (m) =>
                markKind(m) !== 'quote' &&
                ((add && selected.has(m.id)) ||
                  markBoxes(m, page).some(([a, b, c, d]) => a <= x + w && b <= y + h && a + c >= x && b + d >= y))
            )
          )
        return
      }
      if ((tool !== 'arrow' && typeof tool !== 'number') || (e.target as Element).closest('button')) return
      const mark = selectionMark(pages)
      if (!mark) return
      if (typeof tool === 'number') highlight(mark, tool)
      else if (auto.checked) create(mark)
    },
    { signal }
  )
  pages.addEventListener(
    'contextmenu',
    (e) => {
      const mark = hit(e)
      if (!mark) return
      e.preventDefault()
      e.stopPropagation()
      open({ type: 'links', filter: mark.id })
    },
    { signal }
  )
  pages.addEventListener(
    'click',
    (e) => {
      if (tool !== 'arrow') return
      const mark = hit(e)
      if (!mark) return
      if (e.ctrlKey || e.metaKey) {
        void loadRows().then((ok) => {
          if (!ok) return
          const link = rows.findLast((row) => pdfDestination(row.href)?.mark === mark.id)
          if (link) pdfWorkspace()?.follow(link)
          else open({ type: 'links', filter: mark.id })
        })
      } else if ((e.target as Element).closest('.pdf-note-pin') && (!e.detail || !mark.comment))
        open(mark.comment ? { type: 'comment', mark } : { type: 'marks' })
    },
    { signal }
  )
  pages.addEventListener(
    'dblclick',
    (e) => {
      if (tool !== 'arrow' || !(e.target as Element).closest('.pdf-note-pin')) return
      const mark = hit(e)
      if (!mark) return
      e.stopPropagation()
      e.preventDefault()
      if (panel?.type === 'comment' && panel.mark.id === mark.id) open(lastList)
      else open({ type: 'comment', mark })
    },
    { signal }
  )
  preview.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.isComposing) return
      const field = (e.target as Element).closest('input,textarea,select')
      if (e.key === 'Escape') {
        if (panel) open(panel.type === 'marks' || panel.type === 'links' ? undefined : lastList)
        else if (tool !== 'arrow' && tool !== 'hand') setTool('arrow')
        else return
      } else if (field) return
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') void undo()
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) void deleteSelected()
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && tool === 'objects')
        select(marks.filter((m) => markKind(m) !== 'quote'))
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    { signal, capture: true }
  )
  nav.addEventListener('pdf-hand', (e) => setTool((e as CustomEvent).detail ? 'hand' : 'arrow'), { signal })
  nav.addEventListener(
    'pdf-panel',
    (e) => {
      if (!unavailable) open({ type: (e as CustomEvent).detail === 'links' ? 'links' : 'marks' })
    },
    { signal }
  )
  nav.addEventListener(
    'pdf-close-panel',
    () => {
      if (panel) open()
    },
    { signal }
  )
  nav.addEventListener(
    'pdf-open-point',
    (e) => {
      const detail = (e as CustomEvent).detail
      nav.closest('figure')?.scrollIntoView({ block: 'nearest' })
      pages.dispatchEvent(new CustomEvent('pdf-goto', { detail }))
      pulse(detail.id)
      preview.focus({ preventScroll: true })
    },
    { signal }
  )
  const measure = new ResizeObserver(() => {
    const room = Math.max(90, preview.clientHeight - nav.offsetHeight - 10)
    host.style.setProperty('--panel-height', room + 'px')
  })
  measure.observe(preview)
  measure.observe(nav)
  nav.closest('figure')?.addEventListener('document-preferences', controls, { signal })
  const stop = reading.listen(refresh)
  controls()
  return {
    async load() {
      try {
        const state = await reading.read()
        refresh(state)
        return state.position
      } catch (err) {
        // The PDF bytes may still be readable when its metadata is unavailable.
        // Do not edit or resume a different document with the same identifier.
        unavailable = true
        group.hidden = true
        stop()
        error(err)
      }
    },
    page(number: number, remember: boolean) {
      current = number
      controls()
      if (remember && !unavailable) void reading.change({ type: 'position', position: number }).catch(error)
    },
    paint,
    destroy() {
      epoch++
      controller.abort()
      stop()
      measure.disconnect()
      window.clearTimeout(timer)
      window.clearTimeout(flashTimer)
      queueMicrotask(() => react.unmount())
    },
  }
}
