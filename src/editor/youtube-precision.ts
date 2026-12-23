import { precisionChanged, registerPrecision, type PrecisionController, type SpeedAPI } from './precision'

const origin = 'folio-player://youtube'

/** One set of controls per occurrence. Provider messages are accepted only
 * after the owner has checked both the wrapper origin and its source window. */
export class YoutubePrecision implements PrecisionController {
  readonly kind = 'youtube'
  readonly src: string
  private frame?: HTMLIFrameElement
  private rate = 1
  private rates: number[] = []
  private seconds = 0
  private paused = true
  private ready = false
  private desired?: number
  private steps: (1 | -1)[] = []
  private registration: ReturnType<typeof registerPrecision>

  constructor(private dom: HTMLElement, videoId: string, api: SpeedAPI | undefined,
    private options: { position(): number; open(play: boolean): void; control?(action: 'resume' | 'pause'): void }) {
    this.src = 'https://www.youtube.com/watch?v=' + videoId
    this.registration = registerPrecision(dom, this, api)
  }

  state() {
    return { rate: this.rate, rates: this.rates, paused: this.paused, approximate: true, requiresRemoteLoad: !this.frame,
      seconds: this.frame ? this.seconds : this.options.position() }
  }

  opened(frame: HTMLIFrameElement, seconds: number) {
    this.frame = frame
    this.seconds = seconds
    this.paused = true
    this.ready = false
    this.rates = []
    if (this.rate !== 1) this.desired = this.rate
  }

  closed() {
    this.frame = undefined
    this.ready = false
    this.paused = true
    this.rates = []
    this.steps = []
    precisionChanged(this.dom)
  }

  private send(action: string, options: Record<string, number> = {}) {
    this.frame?.contentWindow?.postMessage({ type: 'folio-youtube-' + action, ...options }, origin)
  }

  prepare() {
    if (!this.frame) this.options.open(false)
  }

  setRate(rate: number) {
    if (!this.rates.length) {
      this.desired = rate
      if (!this.frame) this.rate = rate
    } else if (this.rates.includes(rate)) this.send('rate', { rate })
  }

  toggle() {
    if (!this.frame) this.options.open(true)
    else if (this.options.control) this.options.control(this.paused ? 'resume' : 'pause')
    else this.send(this.paused ? 'resume' : 'pause')
  }

  step(direction: 1 | -1) {
    this.prepare()
    if (this.ready) this.send('step', { direction })
    else if (this.frame) this.steps.push(direction)
  }

  receive(data: { type: string; state?: number; seconds?: number; rate?: number; rates?: unknown }) {
    if (data.type === 'folio-youtube-ready') {
      this.ready = true
      for (const direction of this.steps) this.send('step', { direction })
      this.steps = []
    } else if (data.type === 'folio-youtube-rate' && Array.isArray(data.rates)) {
      this.rates = data.rates.filter((n): n is number => Number.isFinite(n) && n >= 0.1 && n <= 4).sort((a, b) => a - b)
      const desired = this.desired
      this.desired = undefined
      if (desired != null && this.rates.includes(desired) && desired !== data.rate) {
        this.send('rate', { rate: desired })
      } else if (data.rate != null && this.rates.includes(data.rate)) this.rate = data.rate
    } else if (data.type === 'folio-youtube-progress' && typeof data.seconds === 'number' &&
        Number.isFinite(data.seconds) && data.seconds >= 0) {
      if (data.state === 1) this.paused = false
      else if (data.state === 2 || data.state === 0) this.paused = true
      this.seconds = data.seconds
    } else return
    precisionChanged(this.dom)
  }

  destroy() { this.registration.destroy() }
}
