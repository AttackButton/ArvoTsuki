import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { changeNoteMedia, removeMediaTooltip, selectMediaTooltip } from './media-actions'
import { blockResize } from './block-resize'
import { addSizeMenu, navigateMenu, setupMediaPopover } from './object-size-menu'
import type { YoutubePlayback } from './youtube-playback'
import { precisionAt } from './precision'
import { formatShortcut } from './shortcut-map'
import { youtubeRestartLabel } from './youtube-start'
import { markInstantLabel, mediaBookmarksButton } from './media-bookmark-menu'

export function youtubeResize(editor: Editor, figure: HTMLElement, getPos: () => number | undefined, initial: PMNode,
  playback?: YoutubePlayback) {
  const doc = figure.ownerDocument
  const sizing = blockResize(editor.view, figure, getPos, initial)!
  let menu: HTMLElement | undefined
  function openMenu(x: number, y: number) {
    const pos = getPos()
    if (pos === undefined || !editor.isEditable) return false
    const node = editor.state.doc.nodeAt(pos)
    if (node?.type !== initial.type) return false
    menu?.remove()
    const popup = doc.createElement('div')
    popup.className = 'popup youtube-size-menu'
    popup.setAttribute('role', 'menu')
    popup.setAttribute('aria-label', t('Opções do vídeo'))
    function item(text: string, run: () => void) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.className = 'menu-item'
      button.setAttribute('role', 'menuitem')
      button.textContent = text
      button.onclick = () => { popup.hidePopover(); run() }
      popup.append(button)
      return button
    }
    if (playback) {
      const seconds = playback.cardTime(figure)
      const bookmarks = (mode: 'add' | 'list') => {
        if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== node) return
        editor.view.dom.dispatchEvent(new CustomEvent('edit-media-bookmarks', { detail: { card: { pos, node }, seconds, mode } }))
      }
      item(markInstantLabel(seconds), () => bookmarks('add'))
      item(t('Marcadores desta mídia'), () => bookmarks('list'))
      for (const action of precisionAt(figure)?.actions() ?? []) {
        const option = item(action.label, () => action.run({ x, y }))
        const hint = action.shortcut ? formatShortcut(action.shortcut) : action.hint
        if (action.shortcut) option.setAttribute('aria-keyshortcuts', action.shortcut)
        if (hint) {
          option.setAttribute('aria-label', action.label)
          option.appendChild(doc.createElement('kbd')).textContent = hint
        }
        if (action.pressed != null) option.setAttribute('aria-pressed', String(action.pressed))
      }
      item(youtubeRestartLabel(node.attrs.start), () => playback.restartCard(figure))
    }
    item(t('Editar início…'), () => {
      if (editor.isDestroyed || !editor.isEditable || editor.state.doc.nodeAt(pos) !== node) return
      editor.view.dom.dispatchEvent(new CustomEvent('edit-youtube-start', { detail: { pos, node } }))
    })
    const select = item(t('Selecionar mídia'), () => changeNoteMedia(editor.view, figure, 'select'))
    select.title = selectMediaTooltip
    const unbind = addSizeMenu(popup, editor.view, getPos, run => {
      popup.hidePopover()
      run()
    })
    popup.onkeydown = event => navigateMenu(popup, event)
    setupMediaPopover(popup, () => {
      unbind()
      popup.remove()
      if (menu === popup) menu = undefined
    })
    const remove = item(t('Remover'), () => changeNoteMedia(editor.view, figure, 'remove'))
    remove.classList.add('danger')
    remove.title = removeMediaTooltip
    doc.body.append(popup)
    menu = popup
    popup.showPopover()
    popup.style.left = Math.max(4, Math.min(x, innerWidth - popup.offsetWidth - 4)) + 'px'
    const top = Math.max(4, Math.min(y, innerHeight - popup.offsetHeight - 4))
    popup.style.top = top + 'px'
    popup.toggleAttribute('data-above', y > top + popup.offsetHeight / 2)
    popup.querySelector('button')?.focus({ preventScroll: true })
    return true
  }
  function contextMenu(event: MouseEvent) {
    event.preventDefault()
    openMenu(event.clientX, event.clientY)
  }
  figure.addEventListener('contextmenu', contextMenu)
  if (playback) figure.querySelector('figcaption')?.append(mediaBookmarksButton(figure, openMenu))
  return {
    update(next: PMNode) {
      sizing.update(next)
    },
    destroy() {
      sizing.destroy()
      menu?.remove()
      figure.removeEventListener('contextmenu', contextMenu)
    },
  }
}
