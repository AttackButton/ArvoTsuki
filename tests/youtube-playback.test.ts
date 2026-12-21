import { Editor } from '@tiptap/core'
import { expect, test, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { YoutubePlayback } from '../src/editor/youtube-playback'

const videoId = 'M7lc1UVf-VE'

async function openCards(settings: { start: number; resume?: boolean }[], values: Map<string, number>, resumeOnReturn = false) {
  const openVideo = vi.fn()
  const setExpandedCard = vi.fn()
  const savePosition = vi.fn((key: string, seconds: number) => { values.set(key, seconds) })
  const playback = new YoutubePlayback({
    position: key => values.get(key) ?? 0, savePosition, openVideo, setExpandedCard, resumeOnReturn: () => resumeOnReturn,
  })
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element, extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: settings.map(attrs => ({ type: 'youtubeCard', attrs: { videoId, title: 'Aula', ...attrs } })) },
  })
  const cards = element.querySelectorAll<HTMLElement>('.youtube-card')
  const play = cards[0].querySelector<HTMLButtonElement>('.youtube-play')!
  const collapse = cards[0].querySelector<HTMLButtonElement>('.youtube-collapse')!
  const label = cards[0].querySelector('.youtube-position')!
  const external = cards[0].querySelector<HTMLAnchorElement>('.youtube-title')!
  const frame = () => cards[0].querySelector<HTMLIFrameElement>('.youtube-player')!
  const start = () => new URL(frame().src).searchParams.get('start')
  const progress = (seconds: number, state = 1) => window.dispatchEvent(new MessageEvent('message', {
    origin: 'folio-player://youtube', source: frame().contentWindow,
    data: { type: 'folio-youtube-progress', seconds, state },
  }))
  await Promise.resolve()
  playback.setActive(true)
  return {
    editor, playback, cards, play, collapse, label, external, frame, start, progress, openVideo, savePosition, setExpandedCard,
    destroy() { editor.destroy(); playback.destroy(); element.remove() },
  }
}

test.each([false, true])('minimizar durante o carregamento impede o áudio em segundo plano (retomar = %s)', async resume => {
  const { frame, play, playback, progress, collapse, destroy } = await openCards([{ start: 12 }], new Map(), resume)
  const hidden = vi.spyOn(document, 'hidden', 'get')
  const hide = (value: boolean) => {
    hidden.mockReturnValue(value)
    document.dispatchEvent(new Event('visibilitychange'))
  }
  let visible: ((ratio: number) => void) | undefined
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { intersectionRatio: number }[], observer: unknown) => void) {}
    observe() { visible = ratio => this.callback([{ intersectionRatio: ratio }], this) }
    disconnect() {}
  })
  try {
    play.click()
    const original = frame()
    expect(new URL(original.src).searchParams.get('autoplay')).toBe('0')
    const source = original.contentWindow!
    const post = vi.spyOn(source, 'postMessage')
    const origin = 'folio-player://youtube'
    hide(true)
    window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-ready' } }))
    expect(post).not.toHaveBeenCalled()
    expect(playback.liveMedia()?.playing).toBe(false)
    hide(false)
    expect(frame()).toBe(original)
    visible?.(0.49)
    expect(post).not.toHaveBeenCalled()
    visible?.(0.5)
    if (resume) expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'folio-youtube-resume' }, origin)
    else expect(post).not.toHaveBeenCalled()

    progress(13)
    playback.liveMedia()!.pause!()
    hide(true)
    progress(14, 2)
    hide(false)
    post.mockClear()
    visible?.(1)
    expect(post).not.toHaveBeenCalled()

    progress(16)
    hide(true)
    progress(17, 2)
    hide(false)
    collapse.click()
    post.mockClear()
    visible?.(1)
    expect(post).not.toHaveBeenCalled()
    expect(frame()).toBeNull()
  } finally {
    hidden.mockRestore()
    vi.unstubAllGlobals()
    destroy()
  }
})

test('o instante do link permanece disponível ao retomar e volta a valer quando o vídeo termina', async () => {
  const values = new Map([[videoId + ':0', 20], [videoId + '@30:0', 43]])
  const { editor, cards, play, collapse, label, external, start, progress, openVideo, destroy } =
    await openCards([{ start: 191 }, { start: 0 }, { start: 30 }], values)
  const restart = cards[0].querySelector<HTMLButtonElement>('.youtube-restart')!
  try {
    expect(cards[1].querySelector('.youtube-restart')).toBeNull()
    expect(cards[1].querySelector('.youtube-position')?.textContent).toBe('Retomar em 0:20')
    expect(cards[2].querySelector('.youtube-position')?.textContent).toBe('Retomar em 0:43')
    expect(label.textContent).toBe('Começar em 3:11')
    expect(play.getAttribute('aria-label')).toBe('Reproduzir na nota: Aula · 3:11')
    expect(restart.hidden).toBe(true)
    external.click()
    expect(openVideo).toHaveBeenCalledExactlyOnceWith(videoId, 191)
    play.click()
    expect(start()).toBe('191')
    expect(restart.hidden).toBe(false)
    expect(restart.textContent).toBe('Voltar a 3:11')
    progress(205)
    collapse.click()
    expect(restart.hidden).toBe(false)
    expect(label.textContent).toBe('Retomar em 3:25')
    external.click()
    expect(openVideo).toHaveBeenLastCalledWith(videoId, 205)
    play.click()
    expect(start()).toBe('205')
    restart.click()
    expect(start()).toBe('191')
    // The viewer may also seek to a point before the original mark.
    progress(42)
    collapse.click()
    expect(label.textContent).toBe('Retomar em 0:42')
    restart.click()
    expect(start()).toBe('191')
    progress(600, 0)
    collapse.click()
    expect(values.get(videoId + '@191:0')).toBe(0)
    expect(label.textContent).toBe('Começar em 3:11')
    expect(restart.hidden).toBe(true)
    play.click()
    expect(start()).toBe('191')
    collapse.click()
    expect(values.get(videoId + '@191:0')).toBe(0)
    expect(editor.state.doc.firstChild?.attrs.start).toBe(191)
  } finally {
    destroy()
  }
})

test.each([0, 191])('com retomada desligada inicia sempre em %i e preserva o progresso anterior', async mark => {
  const key = videoId + (mark ? '@191' : '') + ':0'
  const values = new Map([[key, 412]])
  const { play, collapse, label, external, frame, start, progress, openVideo, savePosition, destroy } =
    await openCards([{ start: mark, resume: false }], values)
  try {
    expect(label.textContent).toBe(mark ? 'Começar em 3:11' : 'Começar em 0:00')
    external.click()
    expect(openVideo).toHaveBeenCalledExactlyOnceWith(videoId, mark)
    play.click()
    expect(start()).toBe(String(mark))
    progress(231)
    const requests = vi.spyOn(frame().contentWindow!, 'postMessage')
    external.click()
    const { request } = requests.mock.calls[0][0]
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'folio-player://youtube', source: frame().contentWindow,
      data: { type: 'folio-youtube-paused-for-browser', request, seconds: 235 },
    }))
    expect(openVideo).toHaveBeenLastCalledWith(videoId, 235)
    collapse.click()
    external.click()
    expect(openVideo).toHaveBeenLastCalledWith(videoId, mark)
    play.click()
    expect(start()).toBe(String(mark))
    progress(600, 0)
    collapse.click()
    expect(savePosition).not.toHaveBeenCalled()
    expect(values.get(key)).toBe(412)
  } finally {
    destroy()
  }
})

test('mudar a marca ou o modo mantém o player aberto sem sobrescrever o progresso da próxima abertura', async () => {
  const values = new Map([[videoId + '@191:0', 205], [videoId + '@30:0', 45], [videoId + '@30:1', 51], [videoId + ':0', 22]])
  const { editor, playback, cards, play, collapse, label, frame, start, progress, savePosition, setExpandedCard, destroy } =
    await openCards([{ start: 191 }, { start: 30 }], values)
  const update = (attribute: string, value: number | boolean) =>
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, attribute, value))
  const restart = () => cards[0].querySelector<HTMLButtonElement>('.youtube-restart')
  try {
    play.click()
    expect(start()).toBe('205')
    progress(209)
    const original = frame()
    update('start', 30)
    expect(frame()).toBe(original)
    expect(setExpandedCard).toHaveBeenLastCalledWith(videoId + '@30:0')
    expect(restart()?.textContent).toBe('Voltar a 0:30')
    expect(cards[1].querySelector('.youtube-position')?.textContent).toBe('Retomar em 0:51')
    progress(235)
    collapse.click()
    expect(label.textContent).toBe('Retomar em 0:45')
    expect(values.get(videoId + '@191:0')).toBe(209)
    play.click()
    expect(start()).toBe('45')
    const resumed = frame()
    update('resume', false)
    expect(frame()).toBe(resumed)
    progress(52)
    collapse.click()
    expect(label.textContent).toBe('Começar em 0:30')
    play.click()
    expect(start()).toBe('30')
    update('resume', true)
    progress(37)
    collapse.click()
    expect(label.textContent).toBe('Retomar em 0:45')
    expect(savePosition).toHaveBeenCalledExactlyOnceWith(videoId + '@191:0', 209)
    update('start', 0)
    expect(restart()).toBeNull()
    expect(label.textContent).toBe('Retomar em 0:22')
    playback.restartCard(cards[0])
    expect(start()).toBe('0')
    update('start', 61)
    expect(restart()?.hidden).toBe(false)
    restart()!.click()
    expect(start()).toBe('61')
    progress(66)
    expect(values.get(videoId + '@61:0')).toBe(66)
  } finally {
    destroy()
  }
})

test('duas ocorrências lembram tempos separados e somente o player aberto pode atualizar a sua posição', async () => {
  const video = 'dQw4w9WgXcQ'
  const origin = 'folio-player://youtube'
  const values = new Map([[video + ':0', 18], [video + ':1', 74]])
  const savePosition = vi.fn((key: string, seconds: number) => { values.set(key, seconds) })
  const openVideo = vi.fn()
  const setExpandedCard = vi.fn()
  const playback = new YoutubePlayback({
    position: key => values.get(key) ?? 0, savePosition, openVideo, resumeOnReturn: () => false, setExpandedCard,
  })
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element, extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: ['Primeiro', 'Outro'].map(title => ({ type: 'youtubeCard', attrs: { videoId: video, title } })) },
  })
  const cards = element.querySelectorAll<HTMLElement>('.youtube-card')
  const play = (index: number) => cards[index].querySelector<HTMLButtonElement>('.youtube-play')!.click()
  const player = () => element.querySelector<HTMLIFrameElement>('.youtube-player')!
  const progress = (seconds: number, state: number, source: Window | null = player().contentWindow, from = origin) => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: from, source, data: { type: 'folio-youtube-progress', seconds, state },
    }))
  }
  try {
    await Promise.resolve()
    playback.setActive(true)
    expect(cards[1].querySelector('.youtube-position')?.textContent).toBe('Retomar em 1:14')
    play(0)
    const previous = player().contentWindow
    expect(new URL(player().src).searchParams.get('start')).toBe('18')
    progress(25, 1)
    play(1)
    expect(new URL(player().src).searchParams.get('start')).toBe('74')
    progress(99, 1, previous)
    progress(88, 1, player().contentWindow, 'https://www.youtube.com')
    expect(values.get(video + ':1')).toBe(74)
    progress(78, 3)
    const requests = vi.spyOn(player().contentWindow!, 'postMessage')
    cards[1].querySelector<HTMLAnchorElement>('.youtube-title')!.click()
    const handoff = requests.mock.calls[0][0]
    expect(handoff.type).toBe('folio-youtube-pause-for-browser')
    expect(playback.openPlayingVideo(video)).toBe(true)
    expect(requests).toHaveBeenCalledTimes(1)
    expect(openVideo).not.toHaveBeenCalled()
    window.dispatchEvent(new MessageEvent('message', {
      origin, source: previous, data: { type: 'folio-youtube-paused-for-browser', request: handoff.request, seconds: 99 },
    }))
    expect(openVideo).not.toHaveBeenCalled()
    window.dispatchEvent(new MessageEvent('message', {
      origin, source: player().contentWindow, data: { type: 'folio-youtube-paused-for-browser', request: handoff.request, seconds: 81.6 },
    }))
    expect(openVideo).toHaveBeenCalledExactlyOnceWith(video, 81)
    playback.setActive(false)
    expect(player()).toBeNull()
    playback.setActive(true)
    expect(new URL(player().src).searchParams.get('autoplay')).toBe('0')
    expect(new URL(player().src).searchParams.get('start')).toBe('81')
    expect(values.get(video + ':0')).toBe(25)
    play(1)
    progress(160, 0)
    playback.setActive(false)
    expect(values.get(video + ':1')).toBe(0)
    expect(cards[1].querySelector('.youtube-play')?.getAttribute('aria-label')).toBe('Reproduzir na nota: Outro')
    expect(editor.state.doc.childCount).toBe(2)
    editor.view.dispatch(editor.state.tr.delete(0, 1))
    const remaining = element.querySelector<HTMLElement>('.youtube-card')!
    expect(remaining.dataset.title).toBe('Outro')
    expect(remaining.querySelector('.youtube-position')?.textContent).toBe('Retomar em 0:25')
    playback.setActive(true)
    const button = remaining.querySelector<HTMLButtonElement>('.youtube-play')!
    button.click()
    progress(31, 1)
    remaining.querySelector<HTMLButtonElement>('.youtube-collapse')!.click()
    expect(player()).toBeNull()
    expect(setExpandedCard).toHaveBeenLastCalledWith(null)
    expect(values.get(video + ':0')).toBe(31)
    expect(document.activeElement).toBe(button)
  } finally {
    editor.destroy()
    playback.destroy()
    element.remove()
  }
})

test('restaura o cartão aberto em pausa e usa o tempo salvo se a ponte ainda não está pronta', async () => {
  vi.useFakeTimers()
  const id = 'M7lc1UVf-VE'
  const openVideo = vi.fn()
  const playback = new YoutubePlayback({
    position: () => 103, savePosition: vi.fn(), openVideo, resumeOnReturn: () => true,
    expandedCard: () => id + ':0',
  })
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element, extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: [{ type: 'youtubeCard', attrs: { videoId: id, title: 'Aula' } }] },
  })
  try {
    playback.setActive(true)
    const frame = element.querySelector<HTMLIFrameElement>('.youtube-player')!
    expect(new URL(frame.src).searchParams.get('autoplay')).toBe('0')
    expect(new URL(frame.src).searchParams.get('start')).toBe('103')
    expect(playback.openPlayingVideo('dQw4w9WgXcQ')).toBe(false)
    expect(playback.openPlayingVideo(id)).toBe(true)
    await vi.advanceTimersByTimeAsync(1300)
    expect(frame.isConnected).toBe(false)
    expect(openVideo).toHaveBeenCalledExactlyOnceWith(id, 103)
  } finally {
    editor.destroy()
    playback.destroy()
    element.remove()
    vi.useRealTimers()
  }
})
