import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import type { AttachmentReference } from '../shared/attachment-state'
import { cardFullscreen, rememberCardPosition, type PreviewAction } from './card-fullscreen'
import { clearNoteSelection } from './line-selection'
import { navigateMenu, setupMediaPopover } from './object-size-menu'
import { pdfSelection } from './pdf-annotations'
import { pdfButton, pdfIcon } from './pdf-icon'
import type { PdfPoint } from './pdf-point'
import { runClipboardCopy } from './write-editor-clipboard'

export function pdfSelectionAt(target: EventTarget | null) {
  if (target instanceof Element) return pdfSelection(target.closest('.pdf-card .pdf-pages'))
}

export function exportCopy(card: HTMLElement, ref: AttachmentReference) {
  const title = t('Exportar cópia anotada')
  const dialog = card.appendChild(document.createElement('dialog'))
  dialog.className = 'pdf-export-dialog'
  dialog.setAttribute('aria-label', title)
  const heading = dialog.appendChild(document.createElement('div'))
  heading.className = 'dialog-heading'
  heading.appendChild(document.createElement('strong')).textContent = title
  dialog.appendChild(document.createElement('div')).textContent = ref.name
  const hint = dialog.appendChild(document.createElement('div'))
  hint.className = 'pref-note'
  hint.textContent = t('A cópia inclui destaques e marcadores. As notas e os links do {app} ficam na biblioteca.')
  const label = dialog.appendChild(document.createElement('label'))
  label.className = 'pref-check'
  const comments = label.appendChild(document.createElement('input'))
  comments.type = 'checkbox'
  label.append(t('Incluir comentários e balões'))
  const originalComments = dialog.appendChild(document.createElement('div'))
  originalComments.className = 'pref-note'
  originalComments.textContent = t('Os comentários já gravados no PDF original permanecem na cópia.')
  const controls = dialog.appendChild(document.createElement('div'))
  controls.className = 'dialog-actions'
  const cancel = controls.appendChild(document.createElement('button'))
  cancel.type = 'button'
  cancel.className = 'secondary'
  cancel.textContent = t('Cancelar')
  cancel.onclick = () => dialog.close()
  const accept = controls.appendChild(document.createElement('button'))
  accept.type = 'button'
  accept.className = 'primary'
  accept.textContent = t('Exportar')
  accept.onclick = () => {
    dialog.close()
    card.dispatchEvent(new CustomEvent('pdf-export-copy', {
      bubbles: true, detail: { ref, includeComments: comments.checked },
    }))
  }
  dialog.onkeydown = event => event.stopPropagation()
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}

type OpenPreview = (usePreference?: boolean, point?: PdfPoint) => Promise<void> | undefined

export function pdfCard(card: HTMLElement, controls: HTMLElement, status: HTMLElement, preview: HTMLElement,
  action: HTMLButtonElement, original: HTMLButtonElement, ref: AttachmentReference | undefined,
  view: EditorView, getPos: () => number | undefined, openPreview: OpenPreview) {
  card.classList.add('pdf-card')
  const caption = controls.parentElement!
  caption.prepend(pdfIcon('FileText'))
  const title = caption.querySelector('strong')!
  title.title = title.textContent
  original.replaceChildren(pdfIcon(ref ? 'Download' : 'ExternalLink'))
  original.title = ref ? t('Salvar original como…') : t('Abrir PDF no navegador padrão do sistema')
  const save = ref && pdfButton('ChevronDown', t('Opções de salvamento'))
  if (save) {
    save.className = 'pdf-save-options'
    original.after(save)
  }
  const expand = controls.appendChild(pdfButton('Maximize2', t('Ocupar toda a nota'), toggleFill))
  const fullscreen = cardFullscreen(card, controls, status, view, getPos, commands)
  // The pages handle annotation hits first. Capture the native text before
  // focusing the popover, independently of ProseMirror's selection in the note.
  preview.addEventListener('contextmenu', event => {
    const text = pdfSelectionAt(event.target)?.toString()
    if (!text || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    fullscreen.contextMenu(event.clientX, event.clientY, commands(), [t('Copiar'), () => {
      if (runClipboardCopy(card.ownerDocument, e => e.clipboardData!.setData('text/plain', text))) return
      status.hidden = false
      status.textContent = t('Não foi possível copiar para a área de transferência.')
    }])
  })
  const more = pdfButton('Ellipsis', t('Opções do PDF'))
  controls.append(more)
  action.classList.add('pdf-toggle-preview')
  // The reader owns its pointer events. Only a gesture starting here should
  // release the note's selection, never a drag arriving from the editor.
  function enterReader(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const pos = getPos()
    if (pos !== undefined && view.state.selection.ranges.some(({ $from, $to }) => $from.pos <= pos && pos < $to.pos))
      clearNoteSelection(view, false)
  }
  // Collapse the native range before a button takes focus. Its click also
  // covers keyboard activation, which has no pointerdown.
  preview.addEventListener('pointerdown', enterReader, true)
  for (const button of [action, expand, fullscreen.button]) {
    button.addEventListener('pointerdown', enterReader, true)
    button.addEventListener('click', enterReader, true)
  }
  fullscreen.button.addEventListener('click', () => openPreview(false), true)
  card.addEventListener('fullscreenchange', refresh)
  const expanded = () => card.hasAttribute('data-pdf-expanded')
  function refresh() {
    fullscreen.button.hidden = expand.hidden = action.hidden
    expand.disabled = document.fullscreenElement === card
    expand.title = expanded() ? t('Restaurar tamanho') : t('Ocupar toda a nota')
    expand.setAttribute('aria-label', expand.title)
    expand.setAttribute('aria-pressed', String(expanded()))
    expand.replaceChildren(pdfIcon(expanded() ? 'Minimize2' : 'Maximize2'), expanded() ? expand.title : '')
    more.hidden = !ref && action.hidden
  }

  // Keep the same node view and canvas. Leaving the note's flow changes its
  // scroll extent, so remember the note's own offsets independently of the PDF.
  let restore: (() => void) | undefined
  function fill() {
    if (expanded() || document.fullscreenElement || action.hidden) return
    const pane = card.closest<HTMLElement>('.paper-scroll')
    if (!pane) return
    pane.querySelector('[data-pdf-expanded]')?.dispatchEvent(new Event('pdf-restore'))
    const returnToCard = rememberCardPosition(card, view)
    card.setAttribute('data-pdf-expanded', '')
    restore = () => {
      card.removeAttribute('data-pdf-expanded')
      restore = undefined
      refresh()
      returnToCard?.()
    }
    refresh()
    preview.focus({ preventScroll: true })
  }
  function toggleFill() {
    if (document.fullscreenElement === card || action.hidden) return
    if (restore) restore()
    else {
      void openPreview(false)
      fill()
    }
  }
  card.addEventListener('pdf-restore', () => restore?.())
  card.addEventListener('pdf-toggle-fill', toggleFill)
  card.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !restore || document.fullscreenElement ||
        card.querySelector(':popover-open, dialog[open]')) return
    event.preventDefault()
    event.stopPropagation()
    restore()
    expand.focus({ preventScroll: true })
  })

  // Action menus also work before opening the reader. Only deliver to the
  // original request, even if loading was canceled and the card opened again.
  let visit = 0
  async function reveal(type: 'pdf-panel' | 'pdf-open-point' | 'pdf-open-search', detail: unknown) {
    if (!ref || action.hidden) return
    if (!expanded()) card.closest('.paper-scroll')?.querySelector('[data-pdf-expanded]')?.dispatchEvent(new Event('pdf-restore'))
    const current = ++visit
    if (type === 'pdf-open-point') {
      void openPreview(true, detail as PdfPoint)
      return
    }
    await openPreview()
    if (current !== visit || !card.isConnected || preview.hidden) return
    preview.querySelector('.document-pdf-nav')?.dispatchEvent(new CustomEvent(type, { detail }))
  }
  card.addEventListener('pdf-open-panel', event => { void reveal('pdf-panel', (event as CustomEvent).detail) })
  card.addEventListener('pdf-open-point', event => {
    if (event.target === card) void reveal('pdf-open-point', (event as CustomEvent).detail)
  })
  card.addEventListener('pdf-open-search', event => {
    if (event.target === card) void reveal('pdf-open-search', (event as CustomEvent).detail)
  })
  const exportPdf = () => { if (ref) exportCopy(card, ref) }
  card.addEventListener('pdf-export', exportPdf)
  function commands(): PreviewAction[] {
    const list: PreviewAction[] = []
    if (ref) {
      if (!action.hidden) list.push(
        [t('Marcadores e destaques'), () => { void reveal('pdf-panel', 'marks') }],
        [t('Quem cita'), () => { void reveal('pdf-panel', 'links') }],
      )
      list.push([t('Exportar cópia anotada…'), exportPdf])
    } else {
      const keep = controls.querySelector<HTMLButtonElement>('.media-keep-copy')
      if (keep) list.push([keep.textContent, () => keep.click()])
      list.push([t('Abrir link'), () => original.click()])
    }
    return list
  }

  const menu = card.appendChild(document.createElement('div'))
  menu.className = 'popup preview-menu pdf-card-menu'
  menu.setAttribute('role', 'group')
  setupMediaPopover(menu, () => menu.replaceChildren())
  menu.onkeydown = event => {
    event.stopPropagation()
    navigateMenu(menu, event)
  }
  function bind(trigger: HTMLButtonElement, choices: () => PreviewAction[]) {
    trigger.setAttribute('aria-haspopup', 'true')
    trigger.popoverTargetElement = menu
    trigger.onclick = event => {
      event.preventDefault()
      if (menu.matches(':popover-open')) return menu.hidePopover()
      menu.replaceChildren()
      menu.setAttribute('aria-label', trigger.title)
      for (const [label, run] of choices()) {
        const command = menu.appendChild(document.createElement('button'))
        command.type = 'button'
        command.className = 'menu-item'
        command.textContent = label
        command.onclick = () => { menu.hidePopover(); run() }
      }
      menu.showPopover()
      const box = menu.getBoundingClientRect(), target = trigger.getBoundingClientRect()
      const zoom = menu.currentCSSZoom || 1
      const above = target.bottom + box.height > innerHeight - 6 && target.top > innerHeight - target.bottom
      menu.style.left = Math.max(4, Math.min(target.right - box.width, innerWidth - box.width - 4)) / zoom + 'px'
      menu.style.top = Math.max(4, Math.min(above ? target.top - box.height - 3 : target.bottom + 3,
        innerHeight - box.height - 4)) / zoom + 'px'
      menu.toggleAttribute('data-above', above)
      menu.querySelector('button')?.focus({ preventScroll: true })
    }
  }
  bind(more, commands)
  if (save) bind(save, () => [
    [t('Salvar original como…'), () => original.click()],
    [t('Exportar cópia anotada…'), exportPdf],
  ])
  return {
    fill, refresh,
    exit() {
      visit++
      restore?.()
      fullscreen.exit()
    },
  }
}
