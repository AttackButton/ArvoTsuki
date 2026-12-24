import type { SpeedAPI } from './precision'
import { YoutubePrecision } from './youtube-precision'
import { t } from '../i18n'
import { formatMediaTime as timestamp } from '../shared/web-media'
import { liveMediaChanged, type LiveMedia } from './live-media'
import type { Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'

const playerOrigin = 'folio-player://youtube'

function setTitleLink(link: HTMLAnchorElement, title: string) {
  link.setAttribute('aria-label', t('Abrir no YouTube:') + ' ' + title)
  link.title = title
  link.textContent = title
}

interface PlaybackOptions {
  precisionApi?: SpeedAPI
  position(key: string): number
  savePosition(key: string, seconds: number): void
  resumeOnReturn(): boolean
  openVideo(videoId: string, seconds: number): void
  expandedCard?(): string | null
  setExpandedCard?(key: string | null): void
  showPage?(): void
}

interface VideoCard {
  precision: YoutubePrecision
  dom: HTMLElement
  poster: HTMLElement
  label: HTMLSpanElement
  play: HTMLButtonElement
  error: HTMLElement
  collapse: HTMLButtonElement
  restart?: HTMLButtonElement
  key(): string | undefined
  model(): PMNode
  position(): number | undefined
  videoId: string
  title: string
  start: number
  resume: boolean
  muted?: boolean
  volume?: number
}

interface PlayingCard {
  card: VideoCard
  frame: HTMLIFrameElement
  key: string
  seconds: number
  saveProgress: boolean
  /** Includes a requested start until the SDK reports playback or a pause. */
  playing: boolean
  sdkPlaying?: boolean
  buffering?: boolean
  lastTime?: number
  problem?: string
  ended?: boolean
  pausedAt?: number
  ready: boolean
  pauseRequested?: boolean
  pausedForVisibility?: boolean
  switchingTabs?: boolean
  timeout?: number
  handoff?: { request: number; timeout: number }
}

// A page owns at most one player. Keeping the poster in the document lets
// ProseMirror copy, move and serialize the card independently of playback.
export class YoutubePlayback {
  private static floating?: YoutubePlayback
  private panel?: HTMLElement
  private cards = new Map<HTMLElement, VideoCard>()
  private current?: PlayingCard
  private active = false
  private resumeKey?: string
  private visibility?: IntersectionObserver
  private request = 0
  private expandedKey: string | null
  private relocating?: PlayingCard

  constructor(private options: PlaybackOptions) {
    this.expandedKey = options.expandedCard?.() ?? null
  }

  get isFloating() { return !!this.panel }
  get hasExpandedCard() { return !!this.current || !!this.expandedCard() }

  private expandedCard() {
    if (!this.expandedKey) return
    for (const card of this.cards.values())
      if (card.dom.isConnected && card.key() === this.expandedKey) return card
  }

  liveMedia(): LiveMedia | undefined {
    const current = this.current
    // A paused tab can drop its iframe while keeping the card expanded.
    // Only an individual action should revisit the note to resume that card.
    const card = current?.card ?? (!this.active && this.expandedCard())
    if (!card) return
    const requested = current?.playing && !current.pauseRequested
    const playing = !!(requested && current.sdkPlaying && !current.buffering && !current.problem)
    const loading = current && !current.pauseRequested && (!current.ready || (requested && !playing))
    const pos = card.position()
    if (pos === undefined) return
    const status = (current?.problem ?? (loading ? t('Carregando…') : playing ? t('Em reprodução') :
      current?.ended ? t('Encerrado') : t('Pausado'))) +
      (card.muted || card.volume === 0 ? ' · ' + t('Som desativado no YouTube') : '') +
      (this.panel ? ' ' + t('· flutuante') : '')
    return {
      kind: 'youtube', title: card.title, status, playing, paused: !requested && !loading && !current?.ended && !current?.problem,
      pausedAt: current?.pausedAt, pos, element: card.dom,
      pause: current && requested && !current.handoff ? () => this.control(current, 'pause') : undefined,
      retry: current?.problem ? () => this.retry(current) : undefined,
      resume: current?.ready && !requested && !current.problem && !current.ended && !current.handoff && (this.active || this.panel) ?
        () => this.control(current, 'resume') : undefined,
      resumeInNote: !current,
      close: () => {
        if (this.current !== current || (!current && this.expandedCard() !== card)) return
        this.cancelResume()
        this.rememberExpanded(null)
        if (current) this.close()
        else liveMediaChanged(card.dom)
      },
    }
  }

  resumeInNote(element: HTMLElement) {
    const current = this.current
    if (this.active && current?.card.dom === element) this.control(current, 'resume')
  }

  private control(current: PlayingCard, action: 'pause' | 'resume') {
    if (this.current !== current || current.handoff || !current.frame.isConnected) return
    if (action === 'resume' && ((!this.active && !this.panel) || document.hidden ||
        (current.playing && !current.pauseRequested) || current.ended)) return
    this.cancelResume()
    current.pausedForVisibility = false
    // A manual pause takes precedence even if the window is minimized
    // before the SDK acknowledges the command.
    current.pauseRequested = action === 'pause'
    if (action === 'resume') return this.requestPlay(current)
    this.stopWatching(current)
    if (current.ready) current.frame.contentWindow?.postMessage({ type: 'folio-youtube-pause' }, playerOrigin)
    liveMediaChanged(current.card.dom)
  }

  private requestPlay(current: PlayingCard) {
    // Retire the old stream as soon as the selected occurrence accepts the
    // request. Loading its SDK can take seconds and must not advance the old video.
    if (this.active && YoutubePlayback.floating !== this) YoutubePlayback.floating?.close()
    current.playing = true
    this.watchProgress(current)
    if (current.ready) current.frame.contentWindow?.postMessage({ type: 'folio-youtube-resume' }, playerOrigin)
    liveMediaChanged(current.card.dom)
  }

  // Chromium's state-preserving move keeps both frames, including the player
  // SDK, alive. Never leave a running YouTube player inside a hidden tab.
  private float(current: PlayingCard) {
    if (this.panel || !current.frame.isConnected || !document.body.moveBefore || !this.options.showPage) return
    YoutubePlayback.floating?.close()
    YoutubePlayback.floating = this
    const panel = this.panel = document.body.appendChild(document.createElement('aside'))
    panel.className = 'floating-youtube'
    panel.setAttribute('aria-label', t('YouTube em reprodução'))
    const title = panel.appendChild(document.createElement('strong'))
    title.textContent = title.title = current.card.title
    const back = panel.appendChild(document.createElement('button'))
    back.type = 'button'
    back.textContent = t('Ir à nota')
    back.onclick = this.options.showPage
    const close = panel.appendChild(document.createElement('button'))
    close.type = 'button'
    close.textContent = t('Recolher vídeo')
    close.onclick = () => { this.rememberExpanded(null); this.close() }
    panel.moveBefore(current.frame, title)
    if (current.problem) this.showProblem(current, current.problem)
    liveMediaChanged(current.card.dom)
  }

  private removePanel() {
    if (YoutubePlayback.floating === this) YoutubePlayback.floating = undefined
    this.panel?.remove()
    this.panel = undefined
  }

  private rememberExpanded(key: string | null) {
    if (key === this.expandedKey) return
    this.expandedKey = key
    this.options.setExpandedCard?.(key)
  }

  private seconds(card: VideoCard) {
    if (!card.resume) return card.start
    const key = card.key()
    return (key && this.options.position(key)) || card.start
  }

  private savePosition(current: PlayingCard) {
    if (!current.saveProgress) return
    // Opening a link at its own mark is not progress. Zero clears the resume point.
    this.options.savePosition(current.key, current.seconds === current.card.start ? 0 : current.seconds)
  }

  private refresh(card: VideoCard) {
    const seconds = this.seconds(card)
    const resume = seconds !== card.start
    const marked = !!card.start || !card.resume
    card.label.hidden = !resume && !marked
    card.label.textContent = resume ? t('Retomar em') + ' ' + timestamp(seconds)
      : marked ? t('Começar em {0}', timestamp(seconds)) : ''
    const action = resume ? t('Retomar na nota:') : t('Reproduzir na nota:')
    card.play.setAttribute('aria-label', action + ' ' + card.title + (marked ? ' · ' + timestamp(seconds) : ''))
    if (card.restart) card.restart.hidden = !resume && this.current?.card !== card
  }

  cardTime(dom: HTMLElement) {
    const card = this.cards.get(dom)
    if (!card) return 0
    return this.current?.card === card ? this.current.seconds : this.seconds(card)
  }

  restartCard(dom: HTMLElement, seconds?: number) {
    const card = this.cards.get(dom)
    if (!card) return
    this.resumeKey = undefined
    this.start(card, true, { from: seconds ?? card.start })
  }

  private updateRestart(card: VideoCard) {
    if (!card.start) {
      card.restart?.remove()
      card.restart = undefined
      return
    }
    if (!card.restart) {
      const restart = card.restart = document.createElement('button')
      restart.type = 'button'
      restart.className = 'youtube-restart'
      restart.hidden = true
      restart.onclick = () => this.restartCard(card.dom)
      card.collapse.after(restart)
    }
    card.restart.textContent = t('Voltar a {0}', timestamp(card.start))
  }

  cardUpdated(dom: HTMLElement) {
    const card = this.cards.get(dom)
    if (!card) return
    const { title, start, resume } = card.model().attrs
    if (card.title !== title) {
      card.title = title
      setTitleLink(dom.querySelector<HTMLAnchorElement>('.youtube-title')!, title)
      if (this.current?.card === card) {
        this.current.frame.title = t('Player do YouTube:') + ' ' + title
        const heading = this.panel?.querySelector('strong')
        if (heading) heading.textContent = heading.title = title
      }
      liveMediaChanged(dom)
    }
    const changedStart = card.start !== start
    if (!changedStart && card.resume === resume) return this.refresh(card)
    card.start = start
    card.resume = resume
    // Keep the running iframe intact, but never save its old position
    // under a new mark or overwrite progress when switching modes.
    if (this.current?.card === card) this.current.saveProgress = false
    this.updateRestart(card)
    // An AttrStep can renumber other occurrences without mapping a range.
    if (changedStart) this.refreshCards()
    else this.refresh(card)
  }

  attach(dom: HTMLElement, key: VideoCard['key'], model: VideoCard['model'], position: VideoCard['position']) {
    const { videoId, title, start, resume } = model().attrs
    const poster = dom.querySelector<HTMLElement>('.youtube-poster')!
    const caption = dom.querySelector('figcaption')!
    const strong = caption.querySelector('strong')!
    const source = caption.querySelector('a')!
    const titleLink = document.createElement('a')
    titleLink.className = 'youtube-title'
    titleLink.href = source.href
    setTitleLink(titleLink, title)
    strong.replaceChildren(titleLink)
    source.className = 'youtube-source'

    const play = document.createElement('button')
    play.type = 'button'
    play.className = 'youtube-play'
    play.setAttribute('aria-label', t('Reproduzir na nota:') + ' ' + title)
    const label = document.createElement('span')
    label.className = 'youtube-position'
    label.hidden = true
    poster.removeAttribute('aria-hidden')
    poster.append(play, label)
    const error = document.createElement('div')
    error.className = 'youtube-error'
    error.setAttribute('role', 'status')
    error.hidden = true
    caption.before(error)
    const collapse = document.createElement('button')
    collapse.type = 'button'
    collapse.className = 'youtube-collapse'
    collapse.textContent = t('Recolher vídeo')
    collapse.hidden = true
    caption.append(collapse)
    const precision = new YoutubePrecision(dom, videoId, this.options.precisionApi, {
      position: () => this.cardTime(dom),
      open: play => this.start(card, play, { focus: false }),
      control: action => {
        if (this.current?.card === card) this.control(this.current, action)
      },
    })
    const card: VideoCard = { precision, dom, poster, label, play, error, collapse, key, model, position, videoId, title, start, resume }
    this.cards.set(dom, card)
    this.updateRestart(card)
    play.onclick = event => {
      if (event.shiftKey) return
      this.resumeKey = undefined
      this.start(card, true)
    }
    collapse.onclick = () => {
      this.rememberExpanded(null)
      this.close()
      play.focus({ preventScroll: true })
    }
    titleLink.onclick = source.onclick = event => {
      event.preventDefault()
      event.stopPropagation()
      if (this.current?.card === card) this.pauseForBrowser(this.current)
      else {
        this.close()
        this.options.openVideo(videoId, this.seconds(card))
      }
    }
    // getPos() becomes usable after the NodeView is attached.
    queueMicrotask(() => {
      if (this.cards.has(dom)) { this.refresh(card); this.restoreExpanded() }
    })
    return () => {
      if (this.current?.card === card) {
        if (this.current === this.relocating) this.keepFrameConnected(this.current.frame)
        else {
          this.rememberExpanded(null)
          this.close()
        }
      }
      precision.destroy()
      this.cards.delete(dom)
    }
  }

  openPlayingVideo(videoId: string) {
    if (!this.current || this.current.card.videoId !== videoId) return false
    this.pauseForBrowser(this.current)
    return true
  }

  private keepFrameConnected(frame: HTMLIFrameElement) {
    const body = frame.ownerDocument.body
    if (!this.panel && frame.isConnected && frame.parentNode !== body && typeof body.moveBefore === 'function')
      body.moveBefore(frame, null)
  }

  // An ordinary DOM reparent unloads a live iframe. Keep the same browsing
  // context connected while ProseMirror rebuilds a list item or moves its block.
  beforeEdit(tr: Transaction) {
    const current = this.current
    if (!current || !tr.docChanged || this.relocating) return
    const { card, frame } = current
    const pos = card.position()
    if (pos === undefined || !frame.isConnected) return
    const model = card.model()
    const mapped = tr.mapping.mapResult(pos)
    let sameParents = false
    if (!mapped.deleted && tr.doc.nodeAt(mapped.pos) === model) {
      const before = tr.before.resolve(pos)
      const after = tr.doc.resolve(mapped.pos)
      if (before.depth === after.depth) {
        sameParents = true
        for (let depth = 1; depth <= before.depth; depth++)
          if (!before.node(depth).sameMarkup(after.node(depth))) sameParents = false
      }
    } else {
      // Moving a line carries the immutable media node with it. A new paste of
      // the same YouTube ID is a different node and must not inherit its player.
      let moved = false
      tr.doc.descendants(node => { if (node === model) moved = true; return !moved })
      if (!moved) return
    }
    this.relocating = current
    // Even a neighbouring edit can rebuild the NodeView. In the common case
    // leave the frame alone unless the view's destroy callback actually runs.
    if (!sameParents) this.keepFrameConnected(frame)
    return () => {
      this.relocating = undefined
      if (this.current !== current) return
      if (sameParents && this.cards.has(card.dom) && frame.isConnected) return
      const next = [...this.cards.values()].find(item => item.model() === model && item.dom.isConnected)
      const key = next?.key()
      if (!next || !key) {
        this.rememberExpanded(null)
        this.close()
        return
      }
      const playing = current.playing
      const previousKey = current.key
      current.key = key
      if (key !== previousKey) this.savePosition(current)
      if (typeof next.dom.moveBefore !== 'function' || !frame.isConnected) {
        this.close()
        this.start(next, playing, { focus: false })
        return
      }
      if (card !== next) {
        next.muted = card.muted
        next.volume = card.volume
        card.dom.removeAttribute('data-player-open')
        card.poster.hidden = false
        card.collapse.hidden = true
        current.card = next
        next.precision.opened(frame, current.seconds)
        frame.contentWindow?.postMessage({ type: 'folio-youtube-status' }, playerOrigin)
      }
      next.dom.setAttribute('data-player-open', '')
      next.error.hidden = true
      if (current.problem) this.showProblem(current, current.problem)
      next.poster.hidden = true
      next.collapse.hidden = false
      if (next.restart) next.restart.hidden = false
      if (!this.panel) next.dom.moveBefore(frame, next.poster.nextSibling)
      this.rememberExpanded(key)
    }
  }

  private pauseForBrowser(current: PlayingCard) {
    if (current.handoff) return
    this.cancelResume()
    this.stopWatching(current)
    current.pausedForVisibility = false
    const request = ++this.request
    // If the SDK is offline or still loading, removing the frame stops any
    // audio. The last reported second is still usable in the browser.
    const timeout = window.setTimeout(() => {
      if (this.current === current) this.close()
    }, 1200)
    current.handoff = { request, timeout }
    current.playing = false
    liveMediaChanged(current.card.dom)
    current.frame.contentWindow?.postMessage({ type: 'folio-youtube-pause-for-browser', request }, playerOrigin)
  }

  private finishHandoff(current: PlayingCard) {
    if (!current.handoff) return
    window.clearTimeout(current.handoff.timeout)
    current.handoff = undefined
    this.options.openVideo(current.card.videoId, current.ended ? current.card.start : current.seconds)
  }

  updateCards(transactions: Transaction[]) {
    if (!this.cards.size) return
    // Typing changes positions, but only inserting/removing a card can
    // change the occurrence number of another card for the same video.
    const containsCard = (doc: PMNode, from: number, to: number) => {
      let found = false
      if (from < to) doc.nodesBetween(from, to, node => {
        if (node.type.name === 'youtubeCard') found = true
        return !found
      })
      return found
    }
    const changed = transactions.some(tr => tr.steps.some((step, i) => {
      let touched = false
      step.getMap().forEach((oldFrom, oldTo, newFrom, newTo) => {
        touched ||= containsCard(tr.docs[i], oldFrom, oldTo) || containsCard(tr.docs[i + 1] ?? tr.doc, newFrom, newTo)
      })
      return touched
    }))
    if (changed) this.refreshCards()
  }

  private refreshCards() {
    if (this.current) {
      this.current.key = this.current.card.key() ?? this.current.key
      this.rememberExpanded(this.current.key)
    }
    for (const card of this.cards.values()) this.refresh(card)
  }

  // A slow destination can finish opening after the window is visible again.
  // Limit the effect of that minimize to the switch already in progress.
  beginTabSwitch() {
    const current = this.current
    if (!current) return
    current.switchingTabs = true
    return () => {
      current.switchingTabs = false
      current.pausedForVisibility = false
    }
  }

  setActive(active: boolean, keepPlaying = false) {
    this.active = active
    if (active) {
      window.addEventListener('message', this.onMessage)
      document.addEventListener('visibilitychange', this.onVisibility)
      if (this.panel && this.current) {
        const { card, frame } = this.current
        card.dom.moveBefore(frame, card.poster.nextSibling)
        this.removePanel()
        if (this.current.problem) this.showProblem(this.current, this.current.problem)
        liveMediaChanged(card.dom)
      }
    } else {
      const current = this.current
      // A minimize can pause the player before the asynchronous tab switch
      // completes. Keep that iframe even if the SDK already confirmed pause.
      if (keepPlaying && current && !current.pauseRequested && !current.handoff && !current.ended &&
          (current.playing || current.pausedForVisibility)) this.float(current)
      if (keepPlaying && this.panel) return
      this.detachListeners()
      if (this.current) {
        const resume = this.current.playing && !this.current.pauseRequested && this.options.resumeOnReturn()
          ? this.current.key : this.resumeKey
        this.close()
        this.resumeKey = resume
      }
      return
    }
    this.onVisibility()
  }

  private detachListeners() {
    window.removeEventListener('message', this.onMessage)
    document.removeEventListener('visibilitychange', this.onVisibility)
  }

  private onVisibility = () => {
    const current = this.current
    if (!current) return this.restoreExpanded()
    if (!document.hidden) {
      if (!current.switchingTabs) current.pausedForVisibility = false
      return this.resumeWhenVisible(current)
    }

    // Hiding a window is different from unmounting a tab. Keep the running
    // SDK (including a floating player) and the exact position in place.
    this.visibility?.disconnect()
    if (!current.playing || current.handoff || current.pauseRequested) return
    // Keeping the floating player and allowing automatic playback are separate choices.
    current.pausedForVisibility = true
    this.stopWatching(current)
    if (this.options.resumeOnReturn()) this.resumeKey = current.key
    if (current.ready) current.frame.contentWindow?.postMessage({ type: 'folio-youtube-pause' }, playerOrigin)
    else {
      current.playing = false
      liveMediaChanged(current.card.dom)
    }
  }

  private restoreExpanded() {
    if (this.current || !this.active || document.hidden || !this.expandedKey) return
    const card = this.expandedCard()
    if (card) this.start(card, false)
  }

  private cancelResume() {
    this.resumeKey = undefined
    this.visibility?.disconnect()
    this.visibility = undefined
  }

  private resumeWhenVisible(current: PlayingCard) {
    if (!current.ready || document.hidden || this.resumeKey !== current.key) return
    if (!this.options.resumeOnReturn() || typeof IntersectionObserver === 'undefined') return this.cancelResume()
    this.visibility?.disconnect()
    this.visibility = new IntersectionObserver((entries, observer) => {
      if (observer === this.visibility && entries.some(entry => entry.intersectionRatio >= 0.5) &&
        (this.active || this.panel) && !document.hidden && this.current === current && !current.handoff) {
        this.cancelResume()
        if (!this.options.resumeOnReturn()) return
        this.requestPlay(current)
      }
    }, { threshold: 0.5 })
    this.visibility.observe(current.frame)
  }

  private createFrame(card: VideoCard, seconds: number) {
    const frame = document.createElement('iframe')
    frame.className = 'youtube-player'
    frame.title = t('Player do YouTube:') + ' ' + card.title
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'
    frame.allowFullscreen = true
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups')
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    const url = new URL(playerOrigin + '/player.html')
    url.searchParams.set('video', card.videoId)
    url.searchParams.set('start', String(Math.floor(seconds)))
    if (card.muted) url.searchParams.set('muted', '1')
    if (card.volume !== undefined) url.searchParams.set('volume', String(card.volume))
    // Ask for playback only after the SDK is ready. The window may be
    // minimized or the user may pause while the two frames are loading.
    url.searchParams.set('autoplay', '0')
    frame.src = url.href
    return frame
  }

  private start(card: VideoCard, autoplay: boolean, { focus = autoplay, from }: { focus?: boolean; from?: number } = {}) {
    const key = card.key()
    if (!this.active || document.hidden || !key) return
    if (autoplay) YoutubePlayback.floating?.close()
    this.visibility?.disconnect()
    this.close()
    this.rememberExpanded(key)
    const seconds = from ?? this.seconds(card)
    const frame = this.createFrame(card, seconds)
    card.error.hidden = true
    card.poster.hidden = true
    card.collapse.hidden = false
    if (card.restart) card.restart.hidden = false
    card.dom.setAttribute('data-player-open', '')
    card.poster.after(frame)
    card.precision.opened(frame, seconds)
    this.current = { card, frame, key, seconds, saveProgress: card.resume, playing: autoplay, ready: false }
    this.watchProgress(this.current)
    liveMediaChanged(card.dom)
    if (focus) frame.focus({ preventScroll: true })
  }

  private stopWatching(current: PlayingCard) {
    window.clearTimeout(current.timeout)
    current.timeout = undefined
    if (!current.problem) return
    current.problem = undefined
    current.card.error.hidden = true
    current.card.error.replaceChildren()
    this.panel?.querySelector('.youtube-error')?.remove()
    liveMediaChanged(current.card.dom)
  }

  private watchProgress(current: PlayingCard) {
    this.stopWatching(current)
    current.timeout = window.setTimeout(() => {
      if (this.current !== current || current.pauseRequested || current.handoff || document.hidden) return
      this.showProblem(current, current.ready ? t('O vídeo não avançou.') :
        t('O player demorou a responder. Tente novamente ou abra o vídeo no YouTube.'))
    }, 10000)
  }

  private showProblem(current: PlayingCard, message: string) {
    this.stopWatching(current)
    current.problem = message
    const notice = this.panel ? this.panel.appendChild(document.createElement('div')) : current.card.error
    notice.className = 'youtube-error'
    notice.setAttribute('role', 'status')
    notice.textContent = message + ' '
    const retry = notice.appendChild(document.createElement('button'))
    retry.type = 'button'
    retry.textContent = t('Tentar novamente')
    retry.onclick = () => this.retry(current, true)
    notice.hidden = false
    liveMediaChanged(current.card.dom)
  }

  private retry(current: PlayingCard, focus = false) {
    if (this.current !== current || !current.problem || current.handoff || document.hidden ||
        (!this.active && !this.panel) || !current.frame.isConnected) return
    this.cancelResume()
    this.stopWatching(current)
    const { card, seconds, key, saveProgress } = current
    // Replace the browsing context so late events from the old SDK cannot
    // confirm the new request or overwrite this occurrence's position.
    const frame = this.createFrame(card, seconds)
    current.frame.replaceWith(frame)
    card.precision.closed()
    card.precision.opened(frame, seconds)
    this.current = { frame, card, key, seconds, saveProgress, playing: true, ready: false }
    this.requestPlay(this.current)
    if (focus) frame.focus({ preventScroll: true })
  }

  private onMessage = (event: MessageEvent) => {
    const current = this.current
    if (!current || event.origin !== playerOrigin || event.source !== current.frame.contentWindow) return
    const data = event.data
    if (!data || typeof data !== 'object') return
    if (data.type === 'folio-youtube-audio') {
      const { card } = current
      const silent = card.muted || card.volume === 0
      if (typeof data.muted === 'boolean') card.muted = data.muted
      if (Number.isInteger(data.volume) && data.volume >= 0 && data.volume <= 100) card.volume = data.volume
      if (silent !== (card.muted || card.volume === 0)) liveMediaChanged(card.dom)
      return
    }
    if (data.type === 'folio-youtube-blocked') {
      if (current.playing && !current.pauseRequested && !current.handoff && !document.hidden) {
        current.playing = false
        this.showProblem(current, t('O YouTube bloqueou a reprodução automática.'))
      }
      return
    }
    current.card.precision.receive(data)
    if (data.type === 'folio-youtube-paused-for-browser') {
      if (!current.handoff || data.request !== current.handoff.request) return
      if (Number.isFinite(data.seconds) && data.seconds >= 0) current.seconds = Math.floor(data.seconds)
      current.playing = false
      this.savePosition(current)
      this.finishHandoff(current)
      liveMediaChanged(current.card.dom)
      return
    }
    if (data.type === 'folio-youtube-error') {
      if (data.code === 101 || data.code === 150) this.failed(t('Este vídeo só pode ser assistido no YouTube.'))
      else {
        current.playing = false
        this.showProblem(current, t('Não foi possível reproduzir o vídeo. Tente novamente ou abra o vídeo no YouTube.'))
      }
      return
    }
    if (data.type === 'folio-youtube-ready') {
      if (current.ready) return
      this.stopWatching(current)
      current.ready = true
      if (current.pauseRequested) {
        current.playing = false
        current.pauseRequested = false
        current.frame.contentWindow?.postMessage({ type: 'folio-youtube-pause' }, playerOrigin)
      } else if (current.playing && !current.handoff && !document.hidden) {
        this.requestPlay(current)
      } else this.resumeWhenVisible(current)
      liveMediaChanged(current.card.dom)
      return
    }
    if (data.type !== 'folio-youtube-progress' || ![0, 1, 2, 3].includes(data.state) ||
        !Number.isFinite(data.seconds) || data.seconds < 0) return
    current.seconds = data.state === 0 ? 0 : Math.floor(data.seconds)
    const wasPlaying = current.playing
    const wasSdkPlaying = current.sdkPlaying
    const wasBuffering = current.buffering
    current.buffering = data.state === 3
    // READY, buffering and repeated PLAYING notifications with a frozen
    // clock are not evidence that the video is advancing.
    if (data.state === 0 || data.state === 2) {
      this.stopWatching(current)
      current.lastTime = undefined
    } else if (data.state === 1 && current.lastTime !== data.seconds &&
        !current.handoff && !current.pauseRequested && !document.hidden) {
      current.lastTime = data.seconds
      this.watchProgress(current)
    }
    const ended = current.ended
    const wasPausedAt = current.pausedAt
    if (data.state !== 3) {
      // Buffering is transient. Only confirmed playback followed by a pause
      // qualifies for batch resume, even if autoplay was originally requested.
      if (data.state !== 2) current.pausedAt = undefined
      else if (current.sdkPlaying) current.pausedAt = performance.now()
      current.sdkPlaying = data.state === 1
      current.ended = data.state === 0
      current.playing = !current.handoff && current.sdkPlaying
      if (!current.playing) current.pauseRequested = false
      // A last progress tick can arrive after restore but before PAUSED.
      // It still belongs to the playback we just asked the SDK to pause.
      const pendingPause = current.pausedForVisibility && wasPlaying
      if (current.ended || (current.playing && !document.hidden && !pendingPause)) {
        current.pausedForVisibility = false
        this.cancelResume()
      }
      // A delayed play notification can arrive after the pause command.
      if (current.playing && (document.hidden || current.pauseRequested))
        current.frame.contentWindow?.postMessage({ type: 'folio-youtube-pause' }, playerOrigin)
    }
    if (current.playing !== wasPlaying || current.pausedAt !== wasPausedAt || current.ended !== ended ||
        wasBuffering !== current.buffering || wasSdkPlaying !== current.sdkPlaying)
      liveMediaChanged(current.card.dom)
    if (current.playing && this.active) YoutubePlayback.floating?.close()
    this.savePosition(current)
  }

  private failed(message: string) {
    const card = this.current?.card
    if (!card) return
    this.rememberExpanded(null)
    this.close()
    card.error.textContent = message
    card.error.hidden = false
  }

  private close() {
    const current = this.current
    if (!current) return
    this.current = undefined
    this.cancelResume()
    this.stopWatching(current)
    current.frame.remove()
    current.card.precision.closed()
    this.removePanel()
    if (!this.active) this.detachListeners()
    current.card.dom.removeAttribute('data-player-open')
    current.card.poster.hidden = false
    current.card.collapse.hidden = true
    this.savePosition(current)
    this.refresh(current.card)
    liveMediaChanged(current.card.dom)
    this.finishHandoff(current)
  }

  destroy() {
    this.setActive(false)
    this.cancelResume()
    for (const card of this.cards.values()) card.precision.destroy()
    this.cards.clear()
  }
}
