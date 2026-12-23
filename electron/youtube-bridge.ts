// Runs in the isolated player document, alongside the official IFrame Player SDK.
interface Player {
  getCurrentTime(): number
  getPlayerState(): number
  playVideo(): void
  pauseVideo(): void
  getDuration(): number
  seekTo(seconds: number, allowSeekAhead: boolean): void
  isMuted?(): boolean
  mute?(): void
  getVolume?(): number
  setVolume?(volume: number): void
  getPlaybackRate?(): number
  getAvailablePlaybackRates?(): number[]
  setPlaybackRate?(rate: number): void
}

interface PlayerEvent { target: Player; data: number }
interface PlayerEvents {
  onReady(event: PlayerEvent): void
  onStateChange(event: PlayerEvent): void
  onAutoplayBlocked(): void
  onPlaybackRateChange(event: PlayerEvent): void
  onError(event: PlayerEvent): void
}
declare const YT: { Player: new (frame: HTMLElement, options: { events: PlayerEvents }) => Player }

const params = new URLSearchParams(location.search)
const resumeFrom = Number(params.get('start')) || 0
let hasPosition = !resumeFrom
let player: Player | undefined
let timer: number | undefined
let browserRequest: number | undefined

// The SDK has no volume-change event. Sample while paused too, and send
// only changes. A muted player can still have a nonzero volume setting.
let lastMuted: boolean | undefined
let lastVolume: number | undefined
function reportAudio() {
  const muted = player?.isMuted?.()
  const volume = player?.getVolume?.()
  if (muted === lastMuted && volume === lastVolume) return
  lastMuted = muted
  lastVolume = volume
  parent.postMessage({ type: 'folio-youtube-audio', muted, volume }, '*')
}

function restoreAudio(target: Player) {
  // Never unmute or raise a zero volume chosen in the YouTube player.
  const initial = target.getVolume?.()
  const volume = Number(params.get('volume'))
  if (params.has('volume') && Number.isInteger(volume) && volume >= 0 && volume <= 100 &&
      initial !== 0 && volume !== initial && (!target.isMuted?.() || volume === 0)) target.setVolume?.(volume)
  if (params.get('muted') === '1') target.mute?.()
}

function position(state: number) {
  const seconds = player?.getCurrentTime()
  if (seconds === undefined) return
  if (!Number.isFinite(seconds) || seconds < 0) return
  if (seconds > 0) hasPosition = true
  if (state === 0) return 0
  return hasPosition ? seconds : undefined
}

function report(state: number) {
  if (![0, 1, 2, 3].includes(state)) return
  const seconds = position(state)
  if (seconds === undefined) return
  // Top-level file URLs require "*". The only recipient is this frame's parent,
  // and the editor checks both the source window and wrapper origin.
  parent.postMessage({ type: 'folio-youtube-progress', seconds, state }, '*')
}

function stopTimer() { window.clearInterval(timer) }

function rates() {
  if (!player) return
  parent.postMessage({ type: 'folio-youtube-rate', rate: player.getPlaybackRate?.() ?? 1,
    rates: player.getAvailablePlaybackRates?.() ?? [1] }, '*')
}

// The IFrame API provides time seeks, not individual frame timestamps.
// Keep adjacent requests cumulative until the provider catches up.
let target: number | undefined
let requestedAt = 0
let afterPause: number | undefined
let settling = false
function seekPaused() {
  if (!player || afterPause == null) return
  const seconds = afterPause
  afterPause = undefined
  player.seekTo(seconds, true)
}

function step(direction: -1 | 1, pausedOnly: boolean) {
  if (!player || browserRequest !== undefined) return
  const state = player.getPlayerState()
  const duration = player.getDuration()
  const clamp = (seconds: number) => Math.max(0, Math.min(seconds, duration > 0 ? duration : Infinity))
  const current = (state === -1 || state === 5) ? resumeFrom : player.getCurrentTime()
  if (pausedOnly && state === 1) {
    player.seekTo(clamp(current + direction * 5), true)
    return
  }
  const now = performance.now()
  const from = target != null && now - requestedAt < 500 ? target : current
  requestedAt = now
  target = clamp(from + direction / 30)
  hasPosition = true
  if (state === 2) {
    afterPause = target
    seekPaused()
  } else if (state === 1 || state === 3) {
    afterPause = target
    player.pauseVideo()
  } else {
    // A cued player first loads the requested portion, then confirms pause.
    settling = true
    player.seekTo(target, true)
    player.pauseVideo()
  }
}

function pauseForBrowser(state: number) {
  if (browserRequest === undefined || !player) return
  const cuedOnReturn = params.get('autoplay') === '0' && (state === -1 || state === 5)
  if (state === 0 || state === 2 || cuedOnReturn) {
    parent.postMessage({ type: 'folio-youtube-paused-for-browser', request: browserRequest, seconds: position(state) }, '*')
    browserRequest = undefined
  } else {
    player.pauseVideo()
  }
}

window.addEventListener('message', event => {
  if (event.source !== parent) return
  if (event.data?.type === 'folio-youtube-rate') {
    const rate = event.data.rate
    if (Number.isFinite(rate) && player?.getAvailablePlaybackRates?.().includes(rate)) player.setPlaybackRate?.(rate)
  } else if (event.data?.type === 'folio-youtube-step') {
    if (event.data.direction === 1 || event.data.direction === -1) step(event.data.direction, event.data.pausedOnly === true)
  } else if (event.data?.type === 'folio-youtube-status' && player) {
    parent.postMessage({ type: 'folio-youtube-ready' }, '*')
    rates()
    report(player.getPlayerState())
  } else if (event.data?.type === 'folio-youtube-resume') {
    afterPause = target = undefined
    settling = false
    if (browserRequest === undefined) player?.playVideo()
  } else if (event.data?.type === 'folio-youtube-pause') {
    if (browserRequest === undefined) player?.pauseVideo()
  } else if (event.data?.type === 'folio-youtube-pause-for-browser' && Number.isSafeInteger(event.data.request)) {
    browserRequest = event.data.request
    if (player) {
      const state = player.getPlayerState()
      report(state)
      pauseForBrowser(state)
    }
  }
})

Object.assign(window, {
  onYouTubeIframeAPIReady() {
    new YT.Player(document.getElementById('player')!, { events: {
      onReady({ target }) {
        player = target
        restoreAudio(target)
        reportAudio()
        parent.postMessage({ type: 'folio-youtube-ready' }, '*')
        rates()
        if (browserRequest !== undefined) pauseForBrowser(target.getPlayerState())
        else if (params.get('autoplay') !== '0') target.playVideo()
        timer = window.setInterval(() => {
          reportAudio()
          if (player?.getPlayerState() === 1) report(1)
        }, 1000)
      },
      onPlaybackRateChange() { rates() },
      onAutoplayBlocked() {
        parent.postMessage({ type: 'folio-youtube-blocked' }, '*')
      },
      onStateChange({ data }) {
        reportAudio()
        if (data === 2) {
          settling = false
          if (afterPause != null) { seekPaused(); return }
        } else if (data === 1 && settling) {
          player?.pauseVideo()
          return
        }
        if (data === 1 || data === 5) rates()
        report(data)
        pauseForBrowser(data)
      },
      onError({ data }) {
        stopTimer()
        parent.postMessage({ type: 'folio-youtube-error', code: data }, '*')
      },
    } })
  },
})
window.addEventListener('blur', reportAudio)
window.addEventListener('pagehide', stopTimer)
