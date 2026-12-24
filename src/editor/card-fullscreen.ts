import { t } from '../i18n'
import { addSizeMenu, navigateMenu, setupMediaPopover } from './object-size-menu'
import type { EditorView } from '@tiptap/pm/view'
import { pdfIcon } from './pdf-icon'
import './card-fullscreen.css'

export const browserTooltip = t('Abrir no navegador padrão do sistema')
export const previewLinkTooltip = t('Alterar o endereço salvo na nota para abrir este conteúdo')
export const fullscreenTooltip = t('Ampliar a prévia para ocupar a tela inteira. Pressione Esc para voltar à nota.')
export type PreviewAction = [label: string, run: () => void, tooltip?: string]

// Fullscreen takes the entire reading body (site) or the figure (PDF) out
// of flow. Anchor the card within its own pane, independently of the scroll
// position inside the website or reader.
export function rememberCardPosition(card: HTMLElement, view: EditorView) {
  const pane = card.closest<HTMLElement>('.paper-scroll')
  if (!pane || card.hasAttribute('data-preview-expanded')) return
  const offset = card.getBoundingClientRect().top - pane.getBoundingClientRect().top
  const left = view.dom.scrollLeft
  const paneLeft = pane.scrollLeft
  const width = window.innerWidth, height = window.innerHeight
  const originalSize = () => window.innerWidth === width && window.innerHeight === height
  const align = () => {
    if (view.isDestroyed || !pane.clientHeight || card.closest('.paper-scroll') !== pane ||
        card.hasAttribute('data-preview-expanded')) return
    const bounds = card.getBoundingClientRect()
    if (!bounds.height) return
    const inset = parseFloat(getComputedStyle(pane).scrollPaddingTop) || 0
    const room = pane.clientHeight - inset - bounds.height
    // Keep a fully visible card in place. Otherwise center it, or show
    // the heading below the sticky split header for very tall previews.
    let target = offset
    if (room < 0) target = inset + 12
    else if (offset < inset || offset > inset + room) target = inset + room / 2
    pane.scrollTop += bounds.top - pane.getBoundingClientRect().top - target
    pane.scrollLeft = paneLeft
    view.dom.scrollLeft = left
  }
  return () => {
    align()
    // On Wayland, fullscreenchange can precede the final window resize.
    // Follow that transition only while the reader hasn't moved elsewhere.
    if (originalSize()) return
    let top = pane.scrollTop
    const resized = () => {
      if (!document.fullscreenElement && pane.scrollTop === top) {
        align()
        top = pane.scrollTop
        if (!originalSize()) return
      }
      window.removeEventListener('resize', resized)
    }
    window.addEventListener('resize', resized, { signal: AbortSignal.timeout(500) })
  }
}

// Keep the same DOM in the top layer. Moving a guest to a dialog would reset
// its history, and recreating a PDF preview would lose its current page.
export function cardFullscreen(card: HTMLElement, actions: HTMLElement, status: HTMLElement,
  view: EditorView, getPos: () => number | undefined, extraMenu?: () => PreviewAction[]) {
  const button = actions.appendChild(document.createElement('button'))
  button.type = 'button'
  button.className = 'card-fullscreen'
  // A website guest and its card share a reading pane. Both must belong
  // to the fullscreen subtree for Chromium to route pointer and key events.
  const website = card.classList.contains('website-card')
  const root = () => website ? card.closest('.reading-body') ?? card : card
  const active = () => document.fullscreenElement === root() && (!website || card.hasAttribute('data-fullscreen'))
  const label = () => active() ? t('Sair da tela cheia') : t('Tela cheia')
  let restore: (() => void) | undefined
  function refresh() {
    if (website && !active()) card.removeAttribute('data-fullscreen')
    if (website) button.textContent = label()
    else button.replaceChildren(pdfIcon(active() ? 'Minimize' : 'Fullscreen'), active() ? label() : '')
    button.setAttribute('aria-label', label())
    button.title = active() ? t('Sair da tela cheia (Esc)') : t('Exibir em tela cheia')
    if (!active() && restore) {
      restore()
      restore = undefined
    }
  }
  function toggle() {
    const exit = active()
    if (!exit) {
      restore = rememberCardPosition(card, view)
      if (website) card.setAttribute('data-fullscreen', '')
    }
    const change = exit ? document.exitFullscreen() : root().requestFullscreen()
    void change.catch(() => {
      if (!exit) restore = undefined
      refresh()
      status.hidden = false
      status.textContent = t('Não foi possível alternar a tela cheia.')
    })
  }
  button.onclick = toggle
  if (website) {
    card.addEventListener('website-fullscreen', refresh)
  } else card.addEventListener('fullscreenchange', refresh)
  refresh()

  // The guest has its own context-menu event. A popover remains accessible
  // even while the card is above the editor's ordinary context menu.
  const menu = card.appendChild(document.createElement('div'))
  menu.className = 'popup preview-menu'
  setupMediaPopover(menu, clearMenu)
  menu.setAttribute('role', 'group')
  menu.setAttribute('aria-label', t('Opções de visualização'))
  menu.onkeydown = event => {
    event.stopPropagation()
    navigateMenu(menu, event)
  }
  let unbindSize: (() => void) | undefined
  function clearMenu() {
    unbindSize?.()
    unbindSize = undefined
    menu.replaceChildren()
  }
  function contextMenu(x: number, y: number, extra: PreviewAction[] = [], primary?: PreviewAction) {
    clearMenu()
    function command([name, run, tooltip]: PreviewAction) {
      const item = menu.appendChild(document.createElement('button'))
      item.type = 'button'
      item.className = 'menu-item'
      item.textContent = name
      if (tooltip) item.title = tooltip
      item.onclick = () => { menu.hidePopover(); run() }
    }
    if (primary) command(primary)
    command([label(), toggle, active() ? t('Voltar à visualização dentro da nota') : fullscreenTooltip])
    if (view.editable) unbindSize = addSizeMenu(menu, view, getPos, run => {
      menu.hidePopover()
      // Measure the actual note viewport before opening the size dialog.
      if (active()) void document.exitFullscreen().then(run).catch(refresh)
      else run()
    })
    extra.forEach(command)
    menu.showPopover()
    const box = menu.getBoundingClientRect()
    const zoom = box.width / menu.offsetWidth
    menu.style.left = Math.max(0, Math.min(x, innerWidth - box.width - 4) / zoom) + 'px'
    const top = Math.max(0, Math.min(y, innerHeight - box.height - 4))
    menu.style.top = top / zoom + 'px'
    menu.toggleAttribute('data-above', y > top + box.height / 2)
    menu.querySelector('button')!.focus({ preventScroll: true })
  }
  card.addEventListener('contextmenu', event => {
    if (!active() || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    contextMenu(event.clientX, event.clientY, extraMenu?.())
  })
  return {
    button, contextMenu,
    exit() {
      // Collapsing a site detaches its guest's fullscreenchange listener.
      if (active()) void document.exitFullscreen().then(refresh).catch(() => {})
    },
  }
}
