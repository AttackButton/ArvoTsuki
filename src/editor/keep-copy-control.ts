import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { MediaCopy } from './media-transfer'

export interface CopyControls {
  keepCopy?(pos: number, node: PMNode): MediaCopy
  pendingCopy?(pos: number, node: PMNode): MediaCopy | undefined
}

// The session owns the download. Rebuilding the card only replaces its
// controls, including when React remounts the editor or an image is resized.
export function addKeepCopyControl(buttons: HTMLElement, container: HTMLElement, name: string,
  options: CopyControls, getPos: (() => number | undefined) | undefined, currentNode: () => PMNode) {
  const start = options.keepCopy
  if (!start || !getPos) return
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'media-keep-copy'
  const status = document.createElement('span')
  status.className = 'media-copy-status'
  status.setAttribute('role', 'status')
  buttons.append(button)
  container.append(status)
  let task: MediaCopy | undefined
  let canceling = false
  let alive = true

  function render(message = '') {
    const action = canceling ? t('Cancelando…') : task ? t('Cancelar cópia') : t('Guardar cópia na nota')
    button.textContent = action
    button.classList.toggle('cancel', !!task)
    button.setAttribute('aria-label', action + ' · ' + name)
    button.disabled = canceling
    status.textContent = message
    status.hidden = !message
  }

  function track(next: MediaCopy) {
    task = next
    render(t('Guardando cópia…'))
    function finish(message: string) {
      if (!alive || task !== next) return
      task = undefined
      canceling = false
      render(message)
    }
    void next.done.then(() => finish(canceling ? t('Cópia cancelada.') : ''),
      error => finish(error instanceof Error ? error.message : String(error)))
  }

  button.onclick = event => {
    event.preventDefault()
    try {
      if (task) {
        canceling = true
        task.cancel()
        render(t('Cancelando a cópia…'))
      } else {
        const pos = getPos()
        if (pos === undefined) throw Error(t('O item já saiu da nota.'))
        const node = currentNode()
        track(options.pendingCopy?.(pos, node) ?? start(pos, node))
      }
    } catch (error) {
      canceling = false
      render(error instanceof Error ? error.message : String(error))
    }
  }
  render()
  queueMicrotask(() => {
    if (!alive || task) return
    const pos = getPos()
    const pending = pos !== undefined && options.pendingCopy?.(pos, currentNode())
    if (pending) track(pending)
  })
  return { destroy() { alive = false; button.onclick = null } }
}
