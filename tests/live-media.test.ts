import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { liveMedia } from '../src/editor/live-media'
import { refreshMediaFileViews } from '../src/editor/media-file-view'
import { YoutubePlayback } from '../src/editor/youtube-playback'

const supportsMove = 'moveBefore' in Element.prototype
let editor: Editor
let playback: YoutubePlayback | undefined
afterEach(() => {
  editor?.destroy()
  playback?.destroy()
  playback = undefined
  document.body.replaceChildren()
  if (!supportsMove) Reflect.deleteProperty(Element.prototype, 'moveBefore')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const host = () => document.body.appendChild(document.createElement('div'))
const list = () => liveMedia(editor.view, playback)

it('identifica cada ocorrência, inclusive no fundo, sem iniciar outro arquivo nem modificar a nota', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  let active = true
  const video = { type: 'mediaFile', attrs: { src: 'https://example.org/aula.mp4', name: 'Aula' } }
  const audio = { type: 'mediaFile', attrs: { src: 'https://example.org/audio.mp3', name: 'Som' } }
  editor = new Editor({ element: host(),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, {
      preferences: () => ({ webMediaMode: 'auto' }), isActive: () => active, saveFile() {}, openLink() {},
    }), content: { type: 'doc', content: [video, video, audio] } })
  expect(list()).toHaveLength(0)
  await Promise.resolve()
  const initial = editor.state.doc
  const changed = vi.fn()
  editor.view.dom.addEventListener('live-media-change', changed)
  const first = editor.view.dom.querySelector('video')!
  Object.defineProperty(first, 'paused', { value: false, configurable: true })
  first.dispatchEvent(new Event('play'))
  expect(list()[0]).toMatchObject({ pos: 0, kind: 'video', status: 'Em reprodução', playing: true })
  expect(changed).toHaveBeenCalledOnce()
  Object.defineProperty(first, 'paused', { value: true })
  first.dispatchEvent(new Event('pause'))
  expect(list()[0].status).toBe('Pausado')
  expect(changed).toHaveBeenCalledTimes(2)
  const controls = editor.view.dom.querySelectorAll<HTMLButtonElement>('.media-file-actions button:first-child')
  controls[1].click()
  controls[2].click()
  expect(list().map(item => [item.pos, item.kind])).toEqual([[0, 'video'], [1, 'video'], [2, 'audio']])
  const [, second, last] = list()
  second.close()
  last.close()
  expect(first.isConnected).toBe(true)
  active = false
  refreshMediaFileViews(editor.view)
  editor.view.dom.hidden = true
  list()[0].close()
  expect(list()).toHaveLength(0)
  active = true
  editor.view.dom.hidden = false
  refreshMediaFileViews(editor.view)
  await Promise.resolve()
  expect(list()).toHaveLength(0)
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(3)
  expect(editor.state.doc).toBe(initial)
})

it.each(['mp4', 'mp3'])('pausa e retoma o %s sem substituir o player ou tirar o foco', async format => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { value: false, configurable: true })
    this.dispatchEvent(new Event('play'))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { value: true, configurable: true })
    this.dispatchEvent(new Event('pause'))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  let active = true
  let keepVideoPlaying = true
  editor = new Editor({ element: host(),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, {
      preferences: () => ({ webMediaMode: 'auto', keepVideoPlaying }), isActive: () => active, saveFile() {}, openLink() {},
    }), content: { type: 'doc', content: [
      { type: 'mediaFile', attrs: { src: 'https://example.org/aula.' + format, name: 'Aula' } },
    ] } })
  await Promise.resolve()
  const player = editor.view.dom.querySelector<HTMLMediaElement>('video, audio')!
  player.currentTime = 63
  const button = document.body.appendChild(document.createElement('button'))
  button.focus()
  const clock = vi.spyOn(performance, 'now').mockReturnValue(500)
  expect(list()[0].resume).toBeUndefined()
  list()[0].pause!()
  expect(list()[0]).toMatchObject({ status: 'Pausado', playing: false, pausedAt: 500 })
  const resume = list()[0].resume!
  resume()
  expect(list()[0].playing).toBe(true)
  expect(list()[0].pausedAt).toBeUndefined()
  expect(player.currentTime).toBe(63)
  expect(player.isConnected).toBe(true)
  expect(document.activeElement).toBe(button)
  clock.mockReturnValue(600)
  list()[0].pause!()
  clock.mockReturnValue(700)
  active = false
  refreshMediaFileViews(editor.view)
  if (format === 'mp4') {
    expect(list()[0].pausedAt).toBe(600)
    expect(play).toHaveBeenCalledTimes(2)
    list()[0].resume!()
    expect(list()[0].playing).toBe(true)
    expect(player.currentTime).toBe(63)
    expect(document.activeElement).toBe(button)
    expect(editor.view.dom.querySelector('video')).toBe(player)
    keepVideoPlaying = false
    refreshMediaFileViews(editor.view)
    expect(list()[0].pausedAt).toBe(700)
    expect(list()[0].resumeInNote).toBe(true)
  }
  expect(list()[0]?.resume).toBeUndefined()
  resume()
  expect(play).toHaveBeenCalledTimes(format === 'mp4' ? 3 : 2)
})

it('recolhe a leitura pendente individualmente e ignora comandos de uma leitura antiga', async () => {
  const url = 'https://example.org/livro.pdf?token=privado'
  const read = vi.fn(() => new Promise<never>(() => {}))
  const cancelRead = vi.fn().mockResolvedValue(undefined)
  editor = new Editor({ element: host(), extensions: editorExtensions(undefined, undefined, undefined, undefined, undefined,
    { read, cancelRead, preferences: () => ({}), saveFile() {}, openLink() {} }),
    content: { type: 'doc', content: [
      { type: 'documentFile', attrs: { src: url, name: url } },
      { type: 'documentFile', attrs: { src: 'https://example.org/arquivo.txt', name: 'Texto' } },
    ] } })
  expect(list()).toEqual([])
  expect(read).not.toHaveBeenCalled()
  const controls = editor.view.dom.querySelectorAll<HTMLButtonElement>('.media-file-actions button:first-child')
  controls[0].click()
  controls[1].click()
  const [pdf, text] = list()
  expect(pdf).toMatchObject({ kind: 'pdf', title: 'example.org', playing: false, status: 'Carregando…' })
  expect(text).toMatchObject({ kind: 'document', title: 'Texto' })
  pdf.close()
  expect(cancelRead).toHaveBeenCalledOnce()
  expect(list().map(row => row.kind)).toEqual(['document'])
  controls[0].click()
  pdf.close()
  expect(list()).toHaveLength(2)
  expect(editor.can().undo()).toBe(false)
})

it('mostra uma única ocorrência do YouTube flutuante e não a reabre ao retornar', async () => {
  const expanded = vi.fn()
  playback = new YoutubePlayback({
    position: () => 0, savePosition() {}, resumeOnReturn: () => true, setExpandedCard: expanded,
    openVideo() {}, showPage() {},
  })
  editor = new Editor({ element: host(), extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: [
      { type: 'youtubeCard', attrs: { videoId: 'dQw4w9WgXcQ', title: 'Apresentação' } },
    ] } })
  if (!document.body.moveBefore) {
    Object.defineProperty(Element.prototype, 'moveBefore', { value: Element.prototype.insertBefore, configurable: true })
  }
  await Promise.resolve()
  playback.setActive(true)
  expect(list()).toEqual([])
  editor.view.dom.querySelector<HTMLButtonElement>('.youtube-play')!.click()
  playback.setActive(false, true)
  expect(list()).toHaveLength(1)
  const [row] = list()
  expect(row).toMatchObject({ kind: 'youtube', title: 'Apresentação', playing: false, status: 'Carregando… · flutuante' })
  const source = document.querySelector('iframe')!.contentWindow!
  const post = vi.spyOn(source, 'postMessage')
  const origin = 'folio-player://youtube'
  row.pause!()
  window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-ready' } }))
  expect(post).toHaveBeenCalledWith({ type: 'folio-youtube-pause' }, origin)
  window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-progress', state: 2, seconds: 49 } }))
  expect(list()[0].status).toBe('Pausado · flutuante')
  expect(list()[0].pausedAt).toBeUndefined()
  list()[0].resume!()
  expect(post).toHaveBeenCalledWith({ type: 'folio-youtube-resume' }, origin)
  expect(list()[0].status).toBe('Carregando… · flutuante')
  window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-progress', state: 1, seconds: 49 } }))
  expect(list()[0].status).toBe('Em reprodução · flutuante')
  window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-progress', state: 2, seconds: 49 } }))
  playback.setActive(true)
  const button = document.body.appendChild(document.createElement('button'))
  button.focus()
  const restored = document.querySelector('iframe')!.contentWindow!
  const resume = vi.spyOn(restored, 'postMessage')
  list()[0].resume!()
  expect(resume).toHaveBeenCalledWith({ type: 'folio-youtube-resume' }, origin)
  expect(document.activeElement).toBe(button)
  window.dispatchEvent(new MessageEvent('message', { source: restored, origin, data: { type: 'folio-youtube-progress', state: 1, seconds: 50 } }))
  playback.setActive(false, true)
  row.close()
  expect(expanded).toHaveBeenLastCalledWith(null)
  expect(document.querySelector('.floating-youtube, iframe')).toBeNull()
  playback.setActive(true)
  expect(list()).toHaveLength(0)
  expect(document.querySelector('iframe')).toBeNull()
})

it('permite fechar um YouTube pausado em outra aba sem recarregar o iframe', async () => {
  const expanded = vi.fn()
  const videoId = 'dQw4w9WgXcQ'
  playback = new YoutubePlayback({
    position: () => 20, savePosition() {}, resumeOnReturn: () => true, setExpandedCard: expanded,
    expandedCard: () => videoId + ':1', openVideo() {}, showPage() {},
  })
  editor = new Editor({ element: host(), extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: ['Primeiro', 'Segundo'].map(title => ({ type: 'youtubeCard', attrs: { videoId, title } })) } })
  playback.setActive(true)
  await Promise.resolve()
  const source = document.querySelector('iframe')!.contentWindow!
  const progress = (state: number) => window.dispatchEvent(new MessageEvent('message', {
    source, origin: 'folio-player://youtube', data: { type: 'folio-youtube-progress', state, seconds: 20 },
  }))
  const clock = vi.spyOn(performance, 'now').mockReturnValue(80)
  window.dispatchEvent(new MessageEvent('message', {
    source, origin: 'folio-player://youtube', data: { type: 'folio-youtube-ready' },
  }))
  progress(2)
  expect(list()[0].pausedAt).toBeUndefined()
  progress(1)
  progress(3)
  progress(2)
  expect(list()[0].pausedAt).toBe(80)
  clock.mockReturnValue(99)
  progress(2)
  expect(list()[0].pausedAt).toBe(80)
  progress(1)
  expect(list()[0].pausedAt).toBeUndefined()
  progress(2)
  expect(list()[0].pausedAt).toBe(99)
  progress(0)
  expect(list()[0].pausedAt).toBeUndefined()
  expect(list()[0]).toMatchObject({ status: 'Encerrado', paused: false })
  playback.setActive(false, true)
  expect(playback.hasExpandedCard).toBe(true)
  expect(list()).toMatchObject([{ kind: 'youtube', title: 'Segundo', pos: 1, playing: false, status: 'Pausado' }])
  expect(document.querySelector('iframe')).toBeNull()
  list()[0].close()
  expect(expanded).toHaveBeenLastCalledWith(null)
  expect(playback.hasExpandedCard).toBe(false)
  expect(list()).toEqual([])
  playback.setActive(true)
  expect(document.querySelector('iframe')).toBeNull()
})

it('retoma só o cartão suspenso escolhido e respeita uma pausa antes de o SDK ficar pronto', async () => {
  const videoId = 'dQw4w9WgXcQ'
  playback = new YoutubePlayback({
    position: () => 20, savePosition() {}, resumeOnReturn: () => true,
    expandedCard: () => videoId + ':1', openVideo() {}, showPage() {},
  })
  editor = new Editor({ element: host(), extensions: editorExtensions(undefined, playback),
    content: { type: 'doc', content: ['Primeiro', 'Segundo'].map(title => ({ type: 'youtubeCard', attrs: { videoId, title } })) } })
  await Promise.resolve()
  const [row] = list()
  expect(row).toMatchObject({ title: 'Segundo', resumeInNote: true })
  expect(row.resume).toBeUndefined()
  playback.resumeInNote(row.element)
  expect(document.querySelector('iframe')).toBeNull()

  playback.setActive(true)
  const frame = row.element.querySelector('iframe')!
  const source = frame.contentWindow!
  const post = vi.spyOn(source, 'postMessage')
  const origin = 'folio-player://youtube'
  const ready = () => window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type: 'folio-youtube-ready' } }))
  playback.resumeInNote(editor.view.dom.querySelector<HTMLElement>('.youtube-card')!)
  expect(list()[0]).toMatchObject({ playing: false, resumeInNote: false })
  playback.resumeInNote(row.element)
  expect(list()[0]).toMatchObject({ playing: false, status: 'Carregando…', pause: expect.any(Function) })
  expect(row.element.querySelector('iframe')).toBe(frame)
  expect(post).not.toHaveBeenCalled()
  list()[0].pause!()
  ready()
  expect(post).toHaveBeenCalledWith({ type: 'folio-youtube-pause' }, origin)
  expect(post).not.toHaveBeenCalledWith({ type: 'folio-youtube-resume' }, origin)
  expect(list()[0].playing).toBe(false)
  playback.resumeInNote(row.element)
  expect(post).toHaveBeenCalledWith({ type: 'folio-youtube-resume' }, origin)
})

it('o site mantém o alias e indica somente o domínio atual sem mostrar parâmetros de navegação', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const url = 'https://example.org/path?secret=x'
  editor = new Editor({ element: host(),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, undefined, undefined, undefined, { openLink() {} }),
    content: { type: 'doc', content: [
      { type: 'websiteCard', attrs: { src: url, name: 'Manual' } },
      { type: 'websiteCard', attrs: { src: url, name: url } },
    ] } })
  expect(list()).toEqual([])
  expect(document.querySelector('webview')).toBeNull()
  for (const card of editor.view.dom.querySelectorAll('.website-card')) card.dispatchEvent(new Event('open-preview'))
  const guest = document.querySelector('webview')!
  Object.assign(guest, { canGoBack: () => true, canGoForward: () => false })
  guest.dispatchEvent(Object.assign(new Event('did-navigate'), { url: 'https://notes.example.org/index?a=private' }))
  expect(list().map(row => [row.title, row.status])).toEqual([
    ['Manual', 'Aberto · notes.example.org'], ['example.org', 'Aberto'],
  ])
  list()[0].close()
  expect(list().map(row => row.title)).toEqual(['example.org'])
  expect(guest.isConnected).toBe(false)
})
