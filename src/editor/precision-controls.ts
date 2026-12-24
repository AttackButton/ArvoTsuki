import { t } from '../i18n'
import type { Preferences } from '../shared/api'
import { formatMediaTime } from '../shared/web-media'
import { setupMediaPopover } from './object-size-menu'
import { adjacentSpeed, frameAction, speedLabel, type PrecisionAnchor, type PrecisionController, type PrecisionState } from './precision-model'
import { formatShortcut } from './shortcut-map'
import './precision.css'

function button(label: string, text: string, action: () => void) {
  const node = document.createElement('button')
  node.type = 'button'
  node.setAttribute('aria-label', label)
  node.title = label
  node.textContent = text
  node.onclick = event => {
    event.preventDefault()
    event.stopPropagation()
    action()
  }
  return node
}

function symbol(node: HTMLButtonElement, path: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('stroke-linecap', 'round')
  const shape = document.createElementNS(svg.namespaceURI, 'path')
  shape.setAttribute('d', path)
  svg.append(shape)
  node.replaceChildren(svg)
}

const presets = [.1, .25, .5, .75, 1, 1.25, 1.5, 1.75, 2, 3, 4]
export function speedMenu(player: PrecisionController, setRate: (rate: number) => void, at: PrecisionAnchor,
  close: () => void) {
  const popup = document.createElement('div')
  popup.className = 'popup precision-speed'
  popup.setAttribute('role', 'group')
  popup.setAttribute('aria-label', t('Velocidade de reprodução'))
  const heading = document.createElement('strong')
  heading.textContent = t('Velocidade de reprodução')
  const fine = document.createElement('div')
  const grid = document.createElement('div')
  const info = document.createElement('span')
  fine.className = 'precision-fine'
  grid.className = 'precision-rates'
  const adjust = (direction: 1 | -1) => {
    const rate = adjacentSpeed(player.state(), direction)
    if (rate != null) setRate(rate)
  }
  const reduce = button(t('Diminuir velocidade'), '−', () => adjust(-1))
  const increase = button(t('Aumentar velocidade'), '+', () => adjust(1))
  const value = document.createElement('output')
  const reset = button(t('Restaurar velocidade'), t('Restaurar velocidade'), () => setRate(1))
  reset.className = 'precision-reset'
  fine.append(reduce, value, increase)
  popup.append(heading, fine, grid, info, reset)
  let previous = ''
  function position() {
    popup.style.left = Math.max(5, Math.min(at.x, innerWidth - popup.offsetWidth - 5)) + 'px'
    popup.style.top = Math.max(5, Math.min(at.y, innerHeight - popup.offsetHeight - 5)) + 'px'
  }
  function update() {
    const state = player.state()
    const rates = state.rates ?? presets
    value.value = speedLabel(state.rate)
    reduce.disabled = adjacentSpeed(state, -1) == null
    increase.disabled = adjacentSpeed(state, 1) == null
    reset.disabled = state.rate === 1 || !rates.length
    if (previous !== rates.join(',')) {
      previous = rates.join(',')
      grid.replaceChildren(...rates.map(rate => {
        const label = speedLabel(rate)
        const option = button(label, label, () => {
          setRate(rate)
          popup.hidePopover()
        })
        option.dataset.rate = String(rate)
        return option
      }))
    }
    for (const option of grid.querySelectorAll('button'))
      option.setAttribute('aria-pressed', String(Number(option.dataset.rate) === state.rate))
    info.hidden = !state.rates
    if (state.rates) info.textContent = !rates.length ? t('Aguardando o player do YouTube…') :
      rates.length === 1 ? t('Só a velocidade normal está disponível neste vídeo.') : t('Velocidades oferecidas pelo YouTube')
    position()
  }
  let disposed = false
  function destroy() {
    if (disposed) return
    disposed = true
    popup.remove()
    close()
  }
  setupMediaPopover(popup, destroy)
  popup.tabIndex = -1
  popup.onkeydown = event => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      return
    }
    const actions = Array.from(popup.querySelectorAll<HTMLButtonElement>('button:enabled'))
    if (!actions.length) return
    const i = actions.indexOf(document.activeElement as HTMLButtonElement)
    const delta = { ArrowDown: 3, ArrowUp: -3, ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (delta == null && event.key !== 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    const next = (i + (delta ?? (event.shiftKey ? -1 : 1)) + actions.length * 3) % actions.length
    actions[next]?.focus()
  }
  document.body.append(popup)
  popup.showPopover()
  update()
  const selected = grid.querySelector<HTMLElement>('[aria-pressed=true]') ?? popup
  selected.focus({ preventScroll: true })
  return { update, destroy }
}

function exactTime(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return formatMediaTime(Math.floor(ms / 1000), true) + '.' + String(ms % 1000).padStart(3, '0')
}

function frameLabel({ frame, total }: PrecisionState) {
  return frame == null ? '' : total ? t('Quadro {0} de {1}', frame, total) : t('Quadro {0}', frame)
}

export function mediaPosition(dom: HTMLElement, player: PrecisionController) {
  const label = document.createElement('span')
  label.className = 'media-position'
  label.contentEditable = 'false'
  if (dom.matches('video, audio, iframe')) dom.after(label)
  else dom.append(label)
  let timer: number | undefined
  function update() {
    const state = player.state()
    const text = player.kind === 'animation' ? frameLabel(state) || (state.pending ? t('Preparando quadros…') : '')
      : exactTime(state.seconds)
    if (label.textContent !== text) label.textContent = text
    // Animation paints and YouTube progress messages already notify us.
    // Only native media need a clock while playing.
    if (state.paused) {
      window.clearInterval(timer)
      timer = undefined
    } else if (timer === undefined && (player.kind === 'video' || player.kind === 'audio')) {
      timer = window.setInterval(() => {
        if (label.isConnected && !document.hidden && label.getClientRects().length) update()
      }, 100)
    }
  }
  update()
  return { update, destroy() { window.clearInterval(timer); label.remove() } }
}

export function precisionBar(dom: HTMLElement, player: PrecisionController, speeds: (at: PrecisionAnchor) => void,
  step: (direction: 1 | -1) => void, frameKeys: () => Preferences['mediaFrameKeys'], close: () => void) {
  const bar = document.createElement('span')
  bar.className = 'precision-controls'
  bar.contentEditable = 'false'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', t('Controles de precisão'))
  const previous = button('', '', () => step(-1))
  const play = button(t('Reproduzir'), '', () => { player.toggle(); update() })
  const next = button('', '', () => step(1))
  const time = document.createElement('span')
  const frame = document.createElement('span')
  time.className = 'precision-time'
  frame.className = 'precision-frame'
  const rate = button(t('Velocidade de reprodução'), '', () => {
    const { left: x, bottom: y } = rate.getBoundingClientRect()
    speeds({ x, y })
  })
  rate.className = 'precision-rate'
  const mark = button(t('Marcar este instante'), '', () => {
    const target = bar.closest('.media-file, .youtube-card, .animation-card') ?? dom
    target.dispatchEvent(new CustomEvent('precision-mark', { bubbles: true, detail: player.state().seconds }))
  })
  const dismiss = button(t('Ocultar controles de precisão'), '×', destroy)
  symbol(previous, 'M5 5v14M19 5 9 12l10 7z')
  symbol(next, 'M19 5v14M5 5l10 7-10 7z')
  symbol(mark, 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4zM9 10h6M12 7v6')
  if (player.step) bar.append(previous)
  bar.append(play)
  if (player.step) bar.append(next)
  bar.append(time, rate, mark, dismiss, frame)
  bar.onkeydown = event => {
    if (event.key === 'Escape') { event.preventDefault(); destroy() }
    if (event.key !== 'Tab') event.stopPropagation()
  }
  if (dom.matches('video, audio, iframe')) dom.after(bar)
  else dom.append(bar)
  let lastKeys: Preferences['mediaFrameKeys'] | undefined
  let lastApproximate: boolean | undefined
  function update() {
    const state = player.state()
    const stamp = exactTime(state.seconds)
    if (time.textContent !== stamp) time.textContent = stamp
    const action = state.paused ? t('Reproduzir') : t('Pausar')
    if (play.title !== action || !play.firstChild) {
      play.title = action
      play.setAttribute('aria-label', action)
      symbol(play, state.paused ? 'M6 4l13 8-13 8z' : 'M8 5v14M16 5v14')
    }
    const speed = speedLabel(state.rate)
    if (rate.textContent !== speed) rate.textContent = speed
    const description = state.pending ? t('Preparando quadros…') :
      state.approximate ? t('Passo aproximado') : frameLabel(state)
    if (frame.hidden !== !description) frame.hidden = !description
    if (frame.textContent !== description) frame.textContent = description
    const keys = frameKeys()
    if (player.step && (lastKeys !== keys || lastApproximate !== state.approximate)) {
      lastKeys = keys
      lastApproximate = state.approximate
      for (const [node, direction] of [[previous, -1], [next, 1]] as const) {
        const { label, shortcut } = frameAction(keys, direction, state.approximate)
        node.title = shortcut ? label + ' · ' + formatShortcut(shortcut) : label
        node.setAttribute('aria-label', label)
        if (shortcut) node.setAttribute('aria-keyshortcuts', shortcut)
        else node.removeAttribute('aria-keyshortcuts')
      }
    }
  }
  update()
  const timer = player.kind === 'animation' ? undefined : window.setInterval(() => {
    if (bar.isConnected && !document.hidden && bar.getClientRects().length) update()
  }, 100)
  function destroy() {
    window.clearInterval(timer)
    bar.remove()
    close()
  }
  return { update, destroy }
}
