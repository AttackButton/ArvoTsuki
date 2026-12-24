import { frameCommand } from '../shared/media-keys'
import type { Preferences } from '../shared/api'
import { t } from '../i18n'
import { mediaPosition, precisionBar, speedMenu } from './precision-controls'
import { adjacentSpeed, frameAction, speedLabel, type PrecisionAction, type PrecisionAnchor, type PrecisionController, type SpeedAPI } from './precision-model'
export type { PrecisionState, PrecisionController, SpeedAPI } from './precision-model'

let keys: Preferences['mediaFrameKeys'] = 'brackets'
let wheel: Preferences['mediaFrameWheel'] = 'off'

export function configurePrecision(preferences: Pick<Preferences, 'mediaFrameKeys' | 'mediaFrameWheel'>) {
  keys = preferences.mediaFrameKeys ?? 'brackets'
  wheel = preferences.mediaFrameWheel ?? 'off'
}

const players = new WeakMap<HTMLElement, PrecisionRegistration>()

export function precisionAt(target: Element | null | undefined) {
  if (!(target instanceof HTMLElement)) return
  return players.get(target)
}

export function precisionChanged(dom: HTMLElement) {
  players.get(dom)?.changed()
}

export function registerPrecision(dom: HTMLElement, controller: PrecisionController, api?: SpeedAPI) {
  const registration = new PrecisionRegistration(dom, controller, api)
  registration.mount()
  return registration
}

class PrecisionRegistration {
  private bar?: ReturnType<typeof precisionBar>
  private position?: ReturnType<typeof mediaPosition>
  private popup?: ReturnType<typeof speedMenu>
  private lastRate = 1
  private edited = false
  private alive = true

  constructor(public dom: HTMLElement, readonly controller: PrecisionController, private api?: SpeedAPI) {}

  mount() {
    this.bind()
    // A NodeView can be discarded during editor initialization. Reading a
    // setting must never trigger a remote download or start a player.
    queueMicrotask(async () => {
      if (!this.alive || this.edited || !this.api?.mediaSpeed) return
      try {
        const rate = await this.api.mediaSpeed(this.controller.src)
        if (this.alive && !this.edited && rate != null && rate !== this.lastRate) {
          this.lastRate = rate
          this.controller.setRate(rate)
        }
      } catch { /* A missing preference should not block playback. */ }
    })
  }

  private bind() {
    players.set(this.dom, this)
    this.dom.addEventListener('keydown', this.key, true)
    this.dom.addEventListener('wheel', this.wheel, { passive: false })
  }

  private unbind() {
    players.delete(this.dom)
    this.dom.removeEventListener('keydown', this.key, true)
    this.dom.removeEventListener('wheel', this.wheel)
  }

  moveTo(next: HTMLElement) {
    this.unbind()
    this.dom = next
    this.bind()
  }

  destroy() {
    this.alive = false
    this.unbind()
    this.bar?.destroy()
    this.position?.destroy()
    this.popup?.destroy()
  }

  // Called on every animation paint. Don't inspect playback preferences
  // or reposition menus when only the displayed frame has changed.
  positionChanged() {
    this.bar?.update()
    this.position?.update()
  }

  changed() {
    if (!this.alive) return
    const state = this.controller.state()
    if (state.rate !== this.lastRate && state.rate > 0 && Number.isFinite(state.rate)) {
      this.lastRate = state.rate
      this.edited = true
      if (state.rate >= 0.1 && state.rate <= 4)
        void this.api?.mediaSpeed?.(this.controller.src, state.rate).catch(() => {})
    }
    if (state.unavailable) {
      this.bar?.destroy()
      this.position?.destroy()
      this.position = undefined
      this.popup?.destroy()
    } else {
      this.positionChanged()
      this.popup?.update()
    }
  }

  setRate = (value: number) => {
    if (!this.alive || !Number.isFinite(value) || value < 0.1 || value > 4) return
    this.edited = true
    this.controller.setRate(value)
    this.changed()
  }

  openSpeeds = (at: PrecisionAnchor) => {
    this.popup?.destroy()
    this.controller.prepare?.()
    this.popup = speedMenu(this.controller, this.setRate, at, () => { this.popup = undefined })
  }

  private step = (direction: -1 | 1) => {
    if (!this.alive) return
    this.controller.step?.(direction)
    this.changed()
  }

  stepFromSelection(key: '[' | ']') {
    const command = frameCommand(keys, key, false)
    if (!command || !this.controller.step) return
    // Selecting a card in the editor doesn't authorize loading an external player.
    const state = this.controller.state()
    if (!state.unavailable && !state.requiresRemoteLoad) this.step(command.direction)
  }

  private showBar = () => {
    if (this.bar) return this.bar.destroy()
    this.bar = precisionBar(this.dom, this.controller, this.openSpeeds, this.step, () => keys, () => { this.bar = undefined })
  }

  private togglePosition = () => {
    if (this.position) {
      this.position.destroy()
      this.position = undefined
    } else this.position = mediaPosition(this.dom, this.controller)
  }

  actions(): PrecisionAction[] {
    const state = this.controller.state()
    if (state.unavailable) return []
    const actions: PrecisionAction[] = [
      { icon: 'speed', label: t('Velocidade de reprodução'), hint: speedLabel(state.rate) + '  ›', run: this.openSpeeds },
    ]
    if (this.controller.step) {
      actions.push(
        { icon: 'previous', ...frameAction(keys, -1, state.approximate), run: () => this.step(-1) },
        { icon: 'next', ...frameAction(keys, 1, state.approximate), run: () => this.step(1) },
      )
    }
    actions.push(
      { icon: 'position', label: this.controller.kind === 'animation' ? t('Mostrar quadro atual') : t('Mostrar tempo atual'),
        pressed: !!this.position, run: this.togglePosition },
      { icon: 'controls', label: t('Controles de precisão'), pressed: !!this.bar, run: this.showBar },
    )
    return actions
  }

  private wheel = (event: WheelEvent) => {
    if (wheel === 'off' || !event.deltaY || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey ||
        !this.controller.step || event.defaultPrevented || !(event.target instanceof HTMLElement) ||
        !event.target.matches('video, img[data-page-image]') || event.target !== document.activeElement ||
        this.controller.state().unavailable) return
    event.preventDefault()
    event.stopPropagation()
    this.step((event.deltaY > 0) === (wheel === 'normal') ? 1 : -1)
  }

  private key = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
        !(event.target instanceof HTMLElement) || !event.target.matches('video, audio, img[data-page-image], .precision-controls button, .animation-toolbar button')) return
    const state = this.controller.state()
    if (state.unavailable) return
    const key = event.key
    let action: (() => void) | undefined
    if (key === '<' || key === '>') {
      const rate = adjacentSpeed(state, key === '<' ? -1 : 1)
      if (rate != null) action = () => this.setRate(rate)
    } else if (this.controller.step) {
      const command = frameCommand(keys, key, event.shiftKey)
      if (command && (!command.pausedOnly || state.paused))
        action = () => this.step(command.direction)
      else if (key === ' ' && event.target.matches('img') && this.controller.kind === 'animation') action = () => this.controller.toggle()
    }
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }
}
