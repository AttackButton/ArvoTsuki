import { t } from '../i18n'
import { formatMediaTime } from '../shared/web-media'

export function markInstantLabel(seconds: number, frame?: number) {
  return t('Marcar este instante ({0})', frame != null ? t('Quadro {0}', frame) : formatMediaTime(seconds))
}

export function mediaBookmarksButton(dom: HTMLElement, open?: (x: number, y: number) => boolean) {
  const button = dom.ownerDocument.createElement('button')
  button.type = 'button'
  button.className = 'media-bookmarks-button'
  button.textContent = '⋯'
  button.setAttribute('aria-label', t('Marcadores de tempo'))
  button.title = t('Marcadores de tempo') + ' · ' + t('Velocidade de reprodução')
  button.setAttribute('aria-haspopup', 'menu')
  button.onclick = event => {
    event.stopPropagation()
    const { left: x, bottom: y } = button.getBoundingClientRect()
    if (!open?.(x, y)) {
      // Controls can move to a replacement NodeView along with the live player.
      button.closest('figure, .animation-card')?.dispatchEvent(new CustomEvent('media-options', { bubbles: true, detail: { x, y } }))
    }
  }
  return button
}
