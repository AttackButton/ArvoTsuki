import { t } from '../i18n'
import type { EditorView } from '@tiptap/pm/view'
import { contextMediaOccurrences, selectedMedia, type MediaOccurrence } from './media-actions'
import { commitObjectSize, hasObjectSize, objectKind, requestObjectSize, type Axis } from './object-size'
import {
  allObjectKinds, matchNoteSize, matchObjectSize, measureOccurrences, mediaRows, relativeSize, resizeSelection,
} from './page-media-sizes'
import { previewSizeCommand } from './preview-size'
import { MAX_IMAGE_DIMENSION } from '../shared/image-size'

type Action = { label: string; title: string; disabled?: boolean; separator?: boolean; run(): void }

const axes: Axis[] = ['width', 'height']
const dimensionName = { width: t('largura'), height: t('altura') }
const relativeChoices = ['maxWidth', 'minWidth', 'maxHeight', 'minHeight'] as const

// Resolve the target when the submenu opens. A live preview can move while
// the menu is open, and the same attachment can appear several times.
function objectSizeActions(view: EditorView, pos: number | undefined): Action[] {
  if (pos === undefined || view.isDestroyed || !view.editable) return []
  const node = view.state.doc.nodeAt(pos)
  const kind = node && objectKind(node)
  if (!node || !kind) return []
  const rows = mediaRows(view.state.doc, allObjectKinds)
  const sizes = measureOccurrences(view, rows)
  const dom = view.nodeDOM(pos)
  // Fullscreen commands run after leaving fullscreen. Don't present the
  // monitor dimensions as the dimensions of an object in the note.
  const fullscreen = dom instanceof HTMLElement &&
    (dom.ownerDocument.fullscreenElement === dom || dom.hasAttribute('data-fullscreen'))
  if (fullscreen) sizes.delete(pos)
  const measured = sizes.get(pos)
  const currentTarget = () => !view.isDestroyed && view.editable && view.state.doc.nodeAt(pos) === node
  const actions: Action[] = [{
    label: t('Tamanho do objeto…'),
    title: t('Definir medidas em pixels ou a largura em porcentagem do espaço disponível na nota'),
    run: () => {
      requestObjectSize(view, [{ pos, node }])
    },
  }]
  const preview = previewSizeCommand(view, pos)
  if (preview) actions.push(preview)
  else {
    // Unlike a document viewport, a small media item may already occupy
    // less than half the column. Halve its rendered width before note zoom.
    const current = measured?.size?.width
    const width = current ? Math.min(MAX_IMAGE_DIMENSION, Math.max(measured.minimum.width, Math.round(current / 2))) : 0
    const disabled = !current || width >= Math.round(current)
    actions.push({
      label: t('Reduzir largura à metade'), disabled,
      title: !current ? t('Exiba a mídia na nota para medir a largura atual')
        : disabled ? t('Este objeto já está na largura mínima')
        : t('Reduzir a largura para {0} px e manter a proporção da imagem ou do vídeo', width),
      run: () => {
        if (!disabled) commitObjectSize(view, pos, node, { width })
        if (!view.isDestroyed) view.focus()
      },
    })
  }
  // Omit the reset only if restoring full width also restores automatic sizing.
  if (hasObjectSize(node.attrs) && !preview?.restoresDefault) {
    actions.push({
      label: t('Restaurar tamanho automático'),
      title: t('Voltar ao tamanho automático deste objeto na nota'),
      run: () => {
        commitObjectSize(view, pos, node, {})
        if (!view.isDestroyed) view.focus()
      },
    })
  }
  const hasOthers = rows.length > 1
  const none = t('Não há outros objetos compatíveis nesta nota.')
  for (const choice of relativeChoices) {
    const { axis, value, adjustment } = relativeSize(sizes, choice)
    const name = dimensionName[axis]
    const reference = choice.startsWith('min') ? t('menor {0} da nota', name) : t('maior {0} da nota', name)
    const disabled = !hasOthers || !adjustment({ node, pos })
    actions.push({
      label: t('Ajustar este objeto à {0}', reference),
      title: !hasOthers ? none : !value ? t('Exiba um objeto na nota para medir a {0}.', name)
        : Math.round(measured?.size?.[axis] ?? 0) === value ? t('Este objeto já tem a {0} ({1} px).', reference, value)
        : disabled ? t('Este objeto já está no tamanho permitido mais próximo da referência.')
        : t('Usar a {0} ({1} px) apenas neste objeto, respeitando seu tamanho mínimo.', reference, value),
      disabled,
      separator: choice === 'maxWidth',
      run() {
        if (!currentTarget()) return
        matchNoteSize(view, pos, choice)
        view.focus()
      },
    })
  }

  for (const axis of axes) {
    const name = dimensionName[axis]
    const value = measured?.size?.[axis]
    actions.push({
      label: t('Aplicar esta {0} aos demais objetos da nota', name),
      title: !hasOthers ? none : !value && !fullscreen ? t('Exiba este objeto na nota para usar suas medidas como referência.')
        : t('Usar a {0} deste objeto{1} nos demais objetos compatíveis da nota, respeitando o tamanho mínimo de cada um.', name, value ? ' (' + Math.round(value) + ' px)' : ''),
      disabled: !hasOthers || (!value && !fullscreen),
      separator: axis === 'width',
      run() {
        if (!currentTarget()) return
        matchObjectSize(view, pos, axis, allObjectKinds)
        view.focus()
      },
    })
  }
  return actions
}

function selectionSizeActions(view: EditorView, cards: MediaOccurrence[]): Action[] {
  const actions: Action[] = [{
    label: t('Tamanho dos objetos…'),
    title: t('Definir uma largura ou altura para os objetos selecionados.'),
    run: () => requestObjectSize(view, cards),
  }]
  if (cards.some(({ node }) => hasObjectSize(node.attrs))) actions.push({
    label: t('Restaurar tamanho automático'),
    title: t('Voltar ao tamanho automático dos objetos selecionados.'),
    run() {
      resizeSelection(view, cards, {})
      if (!view.isDestroyed) view.focus()
    },
  })
  const sizes = measureOccurrences(view, cards)
  for (const choice of relativeChoices) {
    const { axis, value, adjustment } = relativeSize(sizes, choice)
    const name = dimensionName[axis]
    const reference = choice.startsWith('min') ? t('menor {0} desta seleção', name) : t('maior {0} desta seleção', name)
    const disabled = !cards.some(adjustment)
    actions.push({
      label: t('Ajustar à {0}', reference),
      title: !value ? t('Exiba ao menos um dos objetos selecionados para medir a {0}.', name)
        : disabled ? t('Os objetos selecionados já estão ajustados, respeitando o tamanho mínimo de cada um.')
        : t('Aplicar a {0} ({1} px) apenas aos objetos selecionados.', reference, value),
      disabled,
      separator: choice.startsWith('max'),
      run() {
        resizeSelection(view, cards, choice)
        if (!view.isDestroyed) view.focus()
      },
    })
  }
  return actions
}

function sizeActions(view: EditorView, items: MediaOccurrence[]) {
  const cards = items.filter(({ node }) => objectKind(node))
  if (cards.length > 1) return selectionSizeActions(view, cards)
  return objectSizeActions(view, cards[0]?.pos)
}

export function contextSizeActions(view: EditorView, target?: Element): Action[] {
  if (view.isDestroyed || !view.editable) return []
  return sizeActions(view, contextMediaOccurrences(view, target))
}

export function navigateMenu(menu: HTMLElement, event: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'))
    .filter(button => button.closest('.popup') === menu)
  const current = items.findIndex(item => item === menu.ownerDocument.activeElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
    (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  event.preventDefault()
  items[next]?.focus()
}

// The browser dismisses a popover immediately, but its top layer can stay
// visible for the exit transition. A quick reopen owns a fresh set of items.
export function setupMediaPopover(menu: HTMLElement, cleanup: () => void) {
  menu.popover = 'auto'
  let revision = 0
  menu.addEventListener('beforetoggle', event => {
    revision++
    menu.inert = event.newState === 'closed'
    menu.ariaHidden = menu.inert ? 'true' : null
  })
  menu.addEventListener('toggle', async event => {
    if (event.newState !== 'closed') return
    const closing = revision
    await Promise.allSettled(menu.getAnimations().map(animation => animation.finished))
    if (closing === revision) cleanup()
  })
}

// Keep the popover inside its parent menu for light dismissal, but in the
// top layer so that scrolling containers and fullscreen guests cannot clip it.
export function bindSizeMenu(trigger: HTMLButtonElement, actions: () => Action[], choose: (run: () => void) => void) {
  trigger.setAttribute('aria-description', t('Ajustar o espaço que os objetos ocupam na nota'))
  const doc = trigger.ownerDocument
  const parent = trigger.closest<HTMLElement>('.popup')!
  const panel = doc.createElement('div')
  panel.className = 'popup object-size-menu'
  panel.id = 'object-size-menu-' + crypto.randomUUID()
  setupMediaPopover(panel, () => panel.replaceChildren())
  panel.setAttribute('role', 'menu')
  panel.setAttribute('aria-label', t('Redimensionar'))
  trigger.classList.add('object-size-trigger')
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'false')
  trigger.after(panel)

  function placeOnLeft(root: DOMRect, width: number) {
    const right = innerWidth - root.right
    const left = right < width + 4 && root.left > right
    trigger.dataset.side = left ? 'left' : 'right'
    return left
  }
  // Both kinds of parent menu position themselves after mounting the items.
  const frame = requestAnimationFrame(() => {
    if (!trigger.isConnected || panel.matches(':popover-open')) return
    placeOnLeft(parent.getBoundingClientRect(), parseFloat(getComputedStyle(panel).minWidth) * (parent.currentCSSZoom || 1))
  })
  let openedAtScroll = 0
  let timer: number | undefined
  const clear = () => window.clearTimeout(timer)
  const hide = () => {
    clear()
    if (panel.matches(':popover-open')) panel.hidePopover()
  }
  const leave = () => {
    clear()
    if (panel.matches(':popover-open')) timer = window.setTimeout(hide, 260)
  }
  function open() {
    clear()
    if (trigger.disabled || !trigger.isConnected || !trigger.checkVisibility() || trigger.closest('[inert]')) return
    if (!panel.matches(':popover-open')) {
      const choices = actions()
      if (!choices.length) return
      panel.replaceChildren()
      for (const action of choices) {
        if (action.separator) panel.appendChild(doc.createElement('hr'))
        const item = panel.appendChild(doc.createElement('button'))
        item.type = 'button'
        item.className = 'menu-item'
        item.setAttribute('role', 'menuitem')
        item.textContent = action.label
        item.setAttribute('aria-description', action.title)
        item.disabled = !!action.disabled
        item.onclick = () => {
          hide()
          choose(action.run)
        }
      }
      openedAtScroll = parent.scrollTop
      panel.showPopover()
      trigger.setAttribute('aria-expanded', 'true')
      const root = parent.getBoundingClientRect()
      const box = panel.getBoundingClientRect()
      const zoom = panel.currentCSSZoom || 1
      const left = placeOnLeft(root, box.width)
      const x = left ? root.left - box.width : root.right
      // The parent can still be sliding in. Anchor to its final layout position.
      const y = trigger.getBoundingClientRect().top - root.top + (parent.offsetTop - 6) * zoom
      panel.style.left = Math.max(4, Math.min(x, innerWidth - box.width - 4)) / zoom + 'px'
      panel.style.top = Math.max(4, Math.min(y, innerHeight - box.height - 4)) / zoom + 'px'
    }
    panel.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
  }
  panel.onbeforetoggle = event => {
    if (event.newState === 'closed') {
      clear()
      trigger.setAttribute('aria-expanded', 'false')
    }
  }
  trigger.onpointerenter = event => {
    clear()
    if (event.pointerType === 'mouse') timer = window.setTimeout(open, 160)
  }
  trigger.onpointerleave = leave
  trigger.onclick = open
  trigger.onkeydown = event => {
    clear()
    const openLeft = trigger.dataset.side === 'left'
    if (event.key !== 'ArrowRight' && !(openLeft && event.key === 'ArrowLeft')) return
    event.preventDefault()
    event.stopPropagation()
    open()
  }
  panel.onpointerenter = clear
  panel.onpointerleave = leave
  panel.addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && !panel.contains(event.relatedTarget)) hide()
  })
  panel.onkeydown = event => {
    clear()
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'ArrowLeft' || (trigger.dataset.side === 'left' && event.key === 'ArrowRight')) {
      event.preventDefault()
      hide()
      trigger.focus({ preventScroll: true })
    } else navigateMenu(panel, event)
  }
  // A click can scroll its trigger into view before the submenu opens.
  // Ignore that already-accounted-for scroll when its event arrives later.
  const onScroll = () => { if (parent.scrollTop !== openedAtScroll) hide() }
  parent.addEventListener('scroll', onScroll)
  return () => {
    clear()
    cancelAnimationFrame(frame)
    parent.removeEventListener('scroll', onScroll)
    panel.remove()
    trigger.onpointerenter = trigger.onpointerleave = trigger.onclick = trigger.onkeydown = null
  }
}

export function addSizeMenu(menu: HTMLElement, view: EditorView, getPos: () => number | undefined, choose: (run: () => void) => void) {
  const trigger = menu.appendChild(menu.ownerDocument.createElement('button'))
  trigger.type = 'button'
  trigger.className = 'menu-item'
  if (menu.getAttribute('role') === 'menu') trigger.setAttribute('role', 'menuitem')
  trigger.textContent = t('Redimensionar')
  return bindSizeMenu(trigger, () => {
    const pos = getPos()
    if (view.isDestroyed || !view.editable || pos === undefined) return []
    const selected = selectedMedia(view.state)
    return selected.some(item => item.pos === pos) ? sizeActions(view, selected) : objectSizeActions(view, pos)
  }, choose)
}
