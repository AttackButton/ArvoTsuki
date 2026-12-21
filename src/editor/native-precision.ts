import type { DesktopAPI } from '../shared/api'
import type { PrecisionController, PrecisionState } from './precision'

type Direction = -1 | 1
type Steps = { queue: Direction[]; running: boolean }
type Frames = { src: string; around: number; times: number[] }
type Options = {
  videoFrameTimes?: DesktopAPI['videoFrameTimes']
  time(): number
  open(paused: boolean): void
  changed(): void
}

// PTS values from the decoder and Chromium can differ by a microsecond.
const tolerance = 0.000002

function frameAt(times: number[], seconds: number) {
  let lo = 0, hi = times.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid] <= seconds + tolerance) lo = mid
    else hi = mid
  }
  return lo
}

function needsWindow({ around, times }: Frames, seconds: number, direction: Direction) {
  // A missing neighbour may be the edge of a cached window. If we have
  // already queried this exact time, it is a boundary of the recording.
  if (!times.length || Math.abs(around - seconds) <= tolerance) return false
  return seconds < times[0] || seconds > times.at(-1)! ||
    times[frameAt(times, seconds) + direction] === undefined
}

/** One controller per occurrence. It outlives a collapsed player, and a
 * replacement MKV stream uses its own presentation timestamps. */
export class NativePrecision implements PrecisionController {
  private media?: HTMLMediaElement
  private rate = 1
  private ready = false
  private decoded = false
  private steps?: Steps
  private frames?: Frames
  private interval = 1 / 30
  private sample?: number
  private unbind?: () => void
  step?: (direction: Direction) => void

  constructor(readonly kind: 'audio' | 'video', readonly src: string, private options: Options) {
    if (kind === 'video') this.step = direction => {
      if (!this.media) this.options.open(true)
      if (!(this.media instanceof HTMLVideoElement)) return
      const video = this.media
      if (!video.paused) video.pause()
      video.preload = 'auto'
      this.steps ??= { queue: [], running: false }
      this.steps.queue.push(direction)
      this.refresh()
    }
  }

  get stepping() { return !!this.steps }

  state(): PrecisionState {
    const media = this.media
    return {
      rate: this.rate, paused: media?.paused ?? true, seconds: this.options.time(),
      requiresRemoteLoad: !media && /^https?:/i.test(this.src),
      pending: this.stepping,
      approximate: this.kind === 'video' && (!this.options.videoFrameTimes || this.frames?.times.length === 0 ||
        (media ? media.src.startsWith('folio-media://web/') : /^https?:/i.test(this.src))),
    }
  }

  setRate(value: number) {
    if (!Number.isFinite(value) || value < 0.1 || value > 4) return
    this.rate = value
    if (this.media) this.media.defaultPlaybackRate = this.media.playbackRate = value
    this.options.changed()
  }

  toggle() {
    this.cancelSteps()
    if (this.media && !this.media.paused) this.media.pause()
    else this.options.open(false)
  }

  cancelSteps() { this.steps = undefined }

  attach(media: HTMLMediaElement) {
    this.media = media
    media.defaultPlaybackRate = media.playbackRate = this.rate
    const events = new AbortController()
    const options = { signal: events.signal }
    const changed = this.options.changed
    if (media instanceof HTMLVideoElement) {
      // Chromium's play button and timeline consume keydown inside their shadow tree.
      // Return pointer focus to the player, preserving Tab navigation and focus elsewhere.
      const focusPlayer = () => {
        if (media.ownerDocument.activeElement === media && !media.matches(':focus-visible'))
          media.focus({ preventScroll: true })
      }
      for (const event of ['play', 'pause', 'seeked']) media.addEventListener(event, focusPlayer, options)
    }
    media.addEventListener('ratechange', () => {
      this.rate = media.playbackRate
      if (media.defaultPlaybackRate !== this.rate) media.defaultPlaybackRate = this.rate
      changed()
    }, options)
    media.addEventListener('play', () => {
      if (!media.paused) this.cancelSteps()
      changed()
    }, options)
    for (const name of ['pause', 'ended']) media.addEventListener(name, changed, options)
    media.addEventListener('loadeddata', () => {
      this.decoded = true
      this.refresh()
    }, options)
    media.addEventListener('seeked', () => this.refresh(), options)

    if (media instanceof HTMLVideoElement && media.requestVideoFrameCallback) {
      // Learn the displayed cadence for direct links or machines without
      // frame metadata. This remains an explicitly approximate mode.
      let previous: VideoFrameCallbackMetadata | undefined
      let count = 0
      const observe: VideoFrameRequestCallback = (_, frame) => {
        this.sample = undefined
        if (media.paused || media.seeking) return
        if (previous && frame.presentedFrames === previous.presentedFrames + 1 && frame.mediaTime > previous.mediaTime) {
          this.interval = frame.mediaTime - previous.mediaTime
          count++
        }
        previous = frame
        if (count < 8) this.sample = media.requestVideoFrameCallback(observe)
      }
      media.addEventListener('playing', () => {
        previous = undefined
        count = 0
        if (this.sample === undefined) this.sample = media.requestVideoFrameCallback(observe)
      }, options)
      media.addEventListener('seeking', () => { previous = undefined }, options)
    }
    this.unbind = () => events.abort()
  }

  changingSource() {
    this.ready = false
    this.decoded = false
    this.frames = undefined
    this.interval = 1 / 30
    if (this.sample !== undefined && this.media instanceof HTMLVideoElement)
      this.media.cancelVideoFrameCallback(this.sample)
    this.sample = undefined
  }

  // Metadata alone is insufficient until the saved playback position has
  // been restored. Only then can a queued first step choose its origin.
  loaded() {
    this.ready = true
    this.refresh()
  }

  detach() {
    this.unbind?.()
    this.unbind = undefined
    this.changingSource()
    this.cancelSteps()
    this.media = undefined
  }

  private refresh() {
    const video = this.media
    if (this.steps && !this.steps.running && this.ready && video instanceof HTMLVideoElement) {
      if (video.videoWidth) void this.advance(video, this.steps)
      else if (this.decoded) this.cancelSteps()
    }
    this.options.changed()
  }

  private async advance(video: HTMLVideoElement, batch: Steps) {
    batch.running = true
    const src = video.currentSrc || video.src
    const origin = video.currentTime
    let seconds = origin
    try {
      // Consume rapid key repeats in order, including direction reversals
      // at either boundary. A single seek commits the entire pending batch.
      for (const direction of batch.queue) {
        let frames = this.frames
        if (!frames || frames.src !== src || needsWindow(frames, seconds, direction)) {
          const read = this.options.videoFrameTimes
          const next = read && !src.startsWith('folio-media://web/')
            ? await read(src, seconds).catch(() => []) : []
          if (this.steps !== batch || !this.ready || !video.paused || (video.currentSrc || video.src) !== src ||
              Math.abs(video.currentTime - origin) > tolerance) return
          frames = this.frames = { src, around: seconds, times: next }
        }
        const pts = frames.times
        if (pts.length) {
          const index = frameAt(pts, seconds)
          seconds = pts[Math.max(0, Math.min(pts.length - 1, index + direction))]
        } else {
          const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - tolerance) : Infinity
          seconds = Math.max(0, Math.min(end, seconds + direction * this.interval))
        }
      }
      if (seconds !== origin) video.currentTime = seconds
    } finally {
      if (this.steps === batch) this.cancelSteps()
      this.options.changed()
    }
  }
}
