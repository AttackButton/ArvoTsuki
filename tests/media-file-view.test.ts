import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PlaybackMode } from '../src/shared/api'
import { avPlaybackURL } from '../src/shared/av-media'
import { serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { mediaCardTime, refreshMediaFileViews, savePlaybackPositions, seekMediaCard, type MediaPlaybackOptions } from '../src/editor/media-file-view'
import { precisionAt } from '../src/editor/precision'
import type { CopyControls } from '../src/editor/keep-copy-control'

const local = '../assets/11111111-1111-1111-1111-111111111111.mkv'
const web = 'https://example.org/aula.m4a?lang=pt'
const saved = {
  id: '11111111-1111-1111-1111-111111111111', name: 'Aula', createdAt: '', updatedAt: '',
  sourceId: null, suggestedName: '', position: 78, marks: [],
}
let editor: Editor
let host: HTMLElement
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(() => {
  editor?.destroy()
  host?.remove()
  vi.restoreAllMocks()
})

function mount(src: string | string[], mode: PlaybackMode, detached = false, options?: Partial<MediaPlaybackOptions>) {
  const prefs = { webMediaMode: mode, localMediaMode: mode }
  const isActive = vi.fn(() => true)
  const openLink = vi.fn(), saveFile = vi.fn()
  host = document.createElement('div')
  if (!detached) document.body.append(host)
  editor = new Editor({ element: host, extensions: editorExtensions(undefined, undefined, undefined, undefined, {
    preferences: () => prefs, isActive, openLink, saveFile, ...options,
  }), content: { type: 'doc', content: [src].flat().map(value => ({ type: 'mediaFile', attrs: { src: value, name: 'Aula' } })) } })
  const card = host.querySelector<HTMLElement>('figure.media-file')!
  const [action, original] = card.querySelectorAll<HTMLButtonElement>('.media-file-actions button')
  return { card, action, original, isActive, openLink, saveFile, prefs, refresh: () => refreshMediaFileViews(editor.view) }
}

it.each(['click', 'auto', 'file'] as const)('abre marcadores de áudio em modo %s e conserva o instante ao recolher', async mode => {
  const { card, action, isActive } = mount(web, mode)
  const markdown = serializeMarkdown(editor.state.doc)
  expect(card.querySelector('.media-file-actions button[aria-label="Marcadores de tempo"]')?.textContent).toBe('⋯')
  expect(mediaCardTime(card)).toBe(0)
  expect(seekMediaCard(card, -1)).toBe(false)
  expect(seekMediaCard(card, NaN)).toBe(false)
  expect(card.querySelector('audio')).toBeNull()
  expect(seekMediaCard(card, 11.75)).toBe(true)
  await Promise.resolve()
  const audio = card.querySelector('audio')!
  expect(audio.play).toHaveBeenCalledOnce()
  expect(audio.currentTime).toBe(11.75)
  audio.currentTime = 0
  audio.dispatchEvent(new Event('loadedmetadata'))
  expect(mediaCardTime(card)).toBe(11.75)
  audio.currentTime = 19.25
  audio.dispatchEvent(new Event('pause'))
  expect(mediaCardTime(card)).toBe(19.25)
  expect(seekMediaCard(card, 8)).toBe(true)
  expect(card.querySelector('audio')).toBe(audio)
  expect(audio.play).toHaveBeenCalledTimes(2)
  expect(action.hidden).toBe(false)
  action.click()
  expect(action.hidden).toBe(mode === 'file')
  expect(card.querySelector('audio')).toBeNull()
  expect(mediaCardTime(card)).toBe(8)
  expect(serializeMarkdown(editor.state.doc)).toBe(markdown)
  isActive.mockReturnValue(false)
  expect(seekMediaCard(card, 5)).toBe(false)
  editor.destroy()
  expect(mediaCardTime(card)).toBe(0)
  expect(seekMediaCard(card, 5)).toBe(false)
})

it('o marcador zero prevalece sobre uma retomada pendente sem interferir nas próximas aberturas normais', async () => {
  const attachmentDocument = vi.fn<NonNullable<MediaPlaybackOptions['attachmentDocument']>>(async () => saved)
  const { card, action } = mount(local, 'click', false, { attachmentDocument })
  const open = () => {
    action.click()
    const video = card.querySelector('video')!
    Object.defineProperty(video, 'duration', { value: 240 })
    Object.defineProperty(video, 'readyState', { value: video.HAVE_METADATA })
    video.dispatchEvent(new Event('loadedmetadata'))
    return video
  }
  const first = open()
  expect(seekMediaCard(card, 0)).toBe(true)
  await vi.waitFor(() => expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 0 }))
  expect(first.currentTime).toBe(0)
  action.click()
  const second = open()
  await vi.waitFor(() => expect(second.currentTime).toBe(78))
})

it('uma leitura tardia aplica a posição sem ligar o som depois de sair da nota', async () => {
  let finish!: () => void
  const read = new Promise<void>(resolve => { finish = resolve })
  const { card, action, isActive, refresh } = mount(local, 'click', false, {
    attachmentDocument: async () => { await read; return saved },
    isTabOpen: () => false,
  })
  action.click()
  const video = card.querySelector('video')!
  Object.defineProperty(video, 'duration', { value: 240 })
  video.dispatchEvent(new Event('loadedmetadata'))
  expect(video.play).not.toHaveBeenCalled()
  isActive.mockReturnValue(false)
  refresh()
  expect(video.pause).toHaveBeenCalledOnce()
  finish()
  await vi.waitFor(() => expect(video.currentTime).toBe(saved.position))
  expect(video.play).not.toHaveBeenCalled()
})

it('ao sair durante um salto, o flush espera a gravação já iniciada sem duplicá-la', async () => {
  let finish!: () => void
  const writing = new Promise<void>(resolve => { finish = resolve })
  const attachmentDocument = vi.fn<NonNullable<MediaPlaybackOptions['attachmentDocument']>>(async (_, action) => {
    if (action) await writing
    return saved
  })
  const { card, action } = mount(local, 'click', false, { attachmentDocument })
  action.click()
  const video = card.querySelector('video')!
  Object.defineProperty(video, 'duration', { value: 240 })
  video.dispatchEvent(new Event('loadedmetadata'))
  await vi.waitFor(() => expect(video.play).toHaveBeenCalledOnce())
  Object.defineProperty(video, 'seeking', { value: true })
  video.currentTime = 8.75
  video.dispatchEvent(new Event('pause'))
  const flushed = vi.fn()
  const done = savePlaybackPositions(editor.view).then(flushed)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(flushed).not.toHaveBeenCalled()
  expect(attachmentDocument).toHaveBeenCalledTimes(2)
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 8.75 })
  finish()
  await done
  expect(flushed).toHaveBeenCalledOnce()
})

async function switchCards(independent = false) {
  let finish!: () => void, fail!: (error: Error) => void
  const writing = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject })
  let position = 12
  const notify = vi.fn()
  const attachmentDocument = vi.fn<NonNullable<MediaPlaybackOptions['attachmentDocument']>>(async (ref, action) => {
    if (action?.type === 'position') {
      await writing
      position = action.position
    }
    return { ...saved, position: ref.documentId ? 3 : position }
  })
  mount([local, local], 'click', false, { attachmentDocument, notify })
  if (independent) {
    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'documentId', '22222222-2222-2222-2222-222222222222'))
  }
  const [a, b] = host.querySelectorAll<HTMLElement>('figure.media-file')
  const toggle = (card: HTMLElement) => card.querySelector<HTMLButtonElement>('.media-file-actions button')!.click()
  const open = (card: HTMLElement) => {
    toggle(card)
    const video = card.querySelector('video')!
    Object.defineProperty(video, 'duration', { value: 60 })
    Object.defineProperty(video, 'readyState', { value: video.HAVE_METADATA })
    video.dispatchEvent(new Event('loadedmetadata'))
    return video
  }
  const first = open(a)
  await vi.waitFor(() => expect(first.currentTime).toBe(12))
  first.currentTime = 15.75
  // Native pause changes paused synchronously but queues the pause event.
  let paused = false
  Object.defineProperty(first, 'paused', { get: () => paused })
  vi.spyOn(first, 'pause').mockImplementation(() => { paused = true })
  return { first, b, open: () => open(b), close: () => toggle(b), attachmentDocument, notify, finish, fail }
}

it('a coleta para o backup informa a falha de gravação e tenta novamente sem pausar', async () => {
  const { first, attachmentDocument, fail, notify } = await switchCards()
  const saving = savePlaybackPositions(editor.view, 'backup')
  fail(Error('Falha ao gravar'))
  expect(await saving).toBe(false)
  expect(notify).not.toHaveBeenCalled()
  expect(first.paused).toBe(false)
  first.currentTime = 17.125
  attachmentDocument.mockResolvedValueOnce({ ...saved, position: 17.125 })
  expect(await savePlaybackPositions(editor.view, 'backup')).toBe(true)
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 17.125 })
  expect(first.paused).toBe(false)
})

it.each(['automática', 'manual'])('aguarda a gravação da pausa %s antes de ler o ponto do cartão vinculado', async method => {
  const { first, open, attachmentDocument, finish } = await switchCards()
  if (method === 'manual') first.pause()
  const next = open()
  expect(first.paused).toBe(true)
  first.dispatchEvent(new Event('pause'))
  expect(attachmentDocument).toHaveBeenCalledTimes(2)
  expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 15.75 })
  expect(next.currentTime).toBe(0)
  finish()
  await vi.waitFor(() => expect(next.currentTime).toBe(15.75))
  expect(attachmentDocument).toHaveBeenCalledTimes(3)
})

it('o marcador zero escolhido durante a troca prevalece sobre a posição do cartão anterior', async () => {
  const { b, open, attachmentDocument, finish } = await switchCards()
  const next = open()
  expect(seekMediaCard(b, 0)).toBe(true)
  finish()
  await vi.waitFor(() => expect(attachmentDocument).toHaveBeenLastCalledWith(expect.anything(), { type: 'position', position: 0 }))
  expect(next.currentTime).toBe(0)
})

it('a cópia independente abre com seu próprio tempo mesmo durante a gravação do original', async () => {
  const { first, open, finish } = await switchCards(true)
  const next = open()
  first.dispatchEvent(new Event('pause'))
  await vi.waitFor(() => expect(next.currentTime).toBe(3))
  finish()
  await savePlaybackPositions(editor.view)
  expect(first.currentTime).toBe(15.75)
  expect(next.currentTime).toBe(3)
})

it('recolher o cartão de destino durante a gravação cancela a retomada', async () => {
  const { open, close, finish, attachmentDocument } = await switchCards()
  const next = open()
  const play = vi.spyOn(next, 'play')
  play.mockClear()
  close()
  finish()
  await savePlaybackPositions(editor.view)
  expect(attachmentDocument).toHaveBeenCalledTimes(2)
  expect(next.isConnected).toBe(false)
  expect(play).not.toHaveBeenCalled()
})

it('uma falha de gravação interrompe a troca e permite repetir sem reproduzir o instante antigo', async () => {
  const { b, first, open, fail, attachmentDocument, notify } = await switchCards()
  const next = open()
  const error = Error('Falha ao gravar')
  fail(error)
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(error))
  expect(next.isConnected).toBe(false)
  expect(b.textContent).toContain('Tentar novamente')
  expect(first.currentTime).toBe(15.75)
  expect(attachmentDocument).toHaveBeenCalledTimes(2)
  attachmentDocument.mockImplementation(async () => ({ ...saved, position: 15.75 }))
  const retry = open()
  await vi.waitFor(() => expect(retry.currentTime).toBe(15.75))
  expect(attachmentDocument.mock.calls[2][1]).toEqual({ type: 'position', position: 15.75 })
})

it('se a leitura falhar depois da pausa, a troca não recomeça do zero nem apaga o ponto salvo', async () => {
  const { first, open, finish, attachmentDocument, notify } = await switchCards()
  const next = open()
  const error = Error('Falha ao consultar a posição')
  attachmentDocument.mockRejectedValueOnce(error)
  finish()
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(error))
  expect(next.isConnected).toBe(false)
  expect(first.currentTime).toBe(15.75)
  expect(attachmentDocument).toHaveBeenCalledTimes(3)
  const retry = open()
  await vi.waitFor(() => expect(retry.currentTime).toBe(15.75))
})

it('a conversão MKV respeita a pausa solicitada ao trocar de aba, mesmo se o usuário já voltou', async () => {
  let finish!: (url: string) => void
  const conversion = new Promise<string>(resolve => { finish = resolve })
  const { card, action, refresh, isActive } = mount(local, 'click', false, {
    preferences: () => ({ keepVideoPlaying: false }), prepareCompatibleVideo: () => conversion,
  })
  action.click()
  const video = card.querySelector('video')!
  video.dispatchEvent(new Event('loadeddata'))
  isActive.mockReturnValue(false)
  refresh()
  isActive.mockReturnValue(true)
  refresh()
  finish('folio-media://compatible/teste')
  await vi.waitFor(() => expect(video.src).toBe('folio-media://compatible/teste'))
  expect(video.play).toHaveBeenCalledOnce()
})

it('o último marcador escolhido durante a conversão MKV acompanha a mudança de bloco e a troca de fonte', async () => {
  let resolve!: (value: string) => void
  const prepareCompatibleVideo = vi.fn(() => new Promise<string>(finish => { resolve = finish }))
  const { card, action } = mount(local, 'file', false, { prepareCompatibleVideo })
  expect(seekMediaCard(card, 240)).toBe(true)
  const video = card.querySelector('video')!
  video.dispatchEvent(new Event('loadeddata'))
  expect(prepareCompatibleVideo).toHaveBeenCalledOnce()
  expect(seekMediaCard(card, 120)).toBe(true)
  const { tr, doc, schema } = editor.state
  editor.view.dispatch(tr.replaceWith(0, 1, schema.nodes.blockquote.create(null, doc.firstChild!)))
  const next = host.querySelector<HTMLElement>('blockquote .media-file')!
  const options = vi.fn()
  next.addEventListener('media-options', options)
  next.querySelector<HTMLButtonElement>('.media-bookmarks-button')!.click()
  expect(options).toHaveBeenCalledOnce()
  expect(seekMediaCard(card, 49)).toBe(false)
  expect(mediaCardTime(next)).toBe(120)
  expect(seekMediaCard(next, 191)).toBe(true)
  expect(video.play).toHaveBeenCalledOnce()
  resolve('folio-media://compatible/teste')
  await vi.waitFor(() => expect(video.play).toHaveBeenCalledTimes(2))
  expect(video.currentTime).toBe(191)
  video.currentTime = 0
  video.dispatchEvent(new Event('loadedmetadata'))
  expect(video.currentTime).toBe(191)
  action.click()
  expect(mediaCardTime(next)).toBe(191)
})

it('monta o áudio remoto ao clicar e cancela a requisição ao recolher ou ao escolher link', async () => {
  const { card, action, original, prefs, refresh, openLink } = mount(web, 'click')
  const markdown = serializeMarkdown(editor.state.doc)
  expect(card.querySelector('audio')).toBeNull()
  action.click()
  const audio = card.querySelector('audio')!
  expect(audio.controls).toBe(true)
  expect(audio.getAttribute('src')).toBe(avPlaybackURL(web))
  expect(audio.play).toHaveBeenCalledOnce()
  action.click()
  expect(audio.hasAttribute('src')).toBe(false)
  expect(audio.load).toHaveBeenCalledOnce()
  action.click()
  prefs.webMediaMode = 'file'
  refresh()
  expect(card.querySelector('audio')).toBeNull()
  expect(action.hidden).toBe(true)
  original.click()
  expect(openLink).toHaveBeenCalledWith(web)
  expect(serializeMarkdown(editor.state.doc)).toBe(markdown)
  expect(editor.can().undo()).toBe(false)
})

it('permite cancelar, repetir e ver o erro de uma cópia no modo link sem acionar o player', async () => {
  let finish!: () => void
  const cancel = vi.fn(() => finish())
  const keepCopy = vi.fn<NonNullable<CopyControls['keepCopy']>>(() => ({
    done: new Promise<void>(resolve => { finish = resolve }), cancel,
  }))
  const { card } = mount(web, 'file', false, { keepCopy })
  const button = card.querySelector<HTMLButtonElement>('button[aria-label^="Guardar cópia"]')!
  button.click()
  expect(keepCopy).toHaveBeenCalledWith(0, editor.state.doc.firstChild)
  expect(button.textContent).toBe('Cancelar cópia')
  button.click()
  await vi.waitFor(() => expect(button.textContent).toBe('Guardar cópia na nota'))
  expect(cancel).toHaveBeenCalledOnce()
  keepCopy.mockImplementationOnce(() => ({ done: Promise.reject(Error('Arquivo ausente')), cancel }))
  button.click()
  await vi.waitFor(() => expect(card.querySelector('.media-copy-status')?.textContent).toBe('Arquivo ausente'))
  expect(button.disabled).toBe(false)
  expect(card.querySelector('audio')).toBeNull()
})

it('retoma o controle do download em andamento ao remontar o cartão, sem cancelá-lo ao destruir a view', async () => {
  const task = { done: new Promise<void>(() => {}), cancel: vi.fn() }
  const keepCopy = vi.fn(() => task)
  const { card } = mount(web, 'click', true, { keepCopy, pendingCopy: () => task })
  await vi.waitFor(() => expect(card.querySelector('button[aria-label^="Cancelar cópia"]')).not.toBeNull())
  document.body.append(host)
  expect(keepCopy).not.toHaveBeenCalled()
  editor.destroy()
  expect(task.cancel).not.toHaveBeenCalled()
})

it('mantém o arquivo MKV acessível após erro de decodificação e permite tentar novamente', () => {
  const { card, action, original, saveFile, prefs, refresh } = mount(local, 'file')
  expect(action.hidden).toBe(true)
  original.click()
  expect(saveFile).toHaveBeenCalledWith(local, 'Aula')
  prefs.localMediaMode = 'click'
  refresh()
  action.click()
  const video = card.querySelector('video')!
  expect(video.controls).toBe(true)
  video.dispatchEvent(new Event('error'))
  expect(card.querySelector('[role="status"]')?.textContent).toContain('codec')
  expect(action.textContent).toBe('Tentar novamente')
  expect(card.querySelector('video')).toBeNull()
  original.click()
  expect(saveFile).toHaveBeenCalledTimes(2)
  action.click()
  expect(card.querySelector('video')).not.toBe(video)
})

it('a reprodução automática exige aba ativa e efetivamente montada, e a troca encerra o stream', async () => {
  const { card, refresh, isActive } = mount(web, 'auto', true)
  await Promise.resolve()
  expect(card.querySelector('audio')).toBeNull()
  isActive.mockReturnValue(false)
  document.body.append(host)
  refresh()
  await Promise.resolve()
  expect(card.querySelector('audio')).toBeNull()
  isActive.mockReturnValue(true)
  refresh()
  await Promise.resolve()
  const audio = card.querySelector('audio')!
  expect(audio.src).toBe(avPlaybackURL(web))
  isActive.mockReturnValue(false)
  refresh()
  expect(audio.pause).toHaveBeenCalledOnce()
  expect(card.querySelector('audio')).toBeNull()
  expect(audio.hasAttribute('src')).toBe(false)
})

it('mantém o mesmo vídeo entre abas e só pausa se a continuidade for desativada', () => {
  const prefs = { keepVideoPlaying: true }
  const { card, action, isActive, refresh } = mount(local, 'click', false, { preferences: () => prefs })
  action.click()
  const video = card.querySelector('video')!
  video.currentTime = 3
  isActive.mockReturnValue(false)
  refresh()
  expect(video.pause).not.toHaveBeenCalled()
  expect(card.querySelector('video')).toBe(video)
  prefs.keepVideoPlaying = false
  refresh()
  expect(video.pause).toHaveBeenCalledOnce()
  isActive.mockReturnValue(true)
  refresh()
  expect(video.currentTime).toBe(3)
  expect(card.querySelector('video')).toBe(video)
  expect(video.play).toHaveBeenCalledOnce()
})

it('oferece reprodução manual quando Chromium bloqueia o áudio automático', async () => {
  vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Clique necessário', 'NotAllowedError'))
  const { card, action } = mount(web, 'auto')
  await vi.waitFor(() => expect(card.querySelector('[role="status"]')?.textContent).toContain('Clique'))
  const audio = card.querySelector('audio')
  action.click()
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
  expect(card.querySelector('audio')).toBe(audio)
})

it('inicia só o primeiro arquivo elegível e pausa quando outro começa pelos controles da nota', async () => {
  const { prefs, refresh } = mount([web, local, local], 'auto')
  prefs.webMediaMode = 'click'
  refresh()
  await Promise.resolve()
  const [first, second, last] = host.querySelectorAll<HTMLElement>('figure.media-file')
  expect(first.querySelector('audio')).toBeNull()
  const video = second.querySelector('video')!
  expect(video.src).toBe(avPlaybackURL(local))
  expect(last.querySelector('video')).toBeNull()
  Object.defineProperty(video, 'paused', { value: false })
  const pause = vi.spyOn(video, 'pause')
  first.querySelector('button')!.click()
  expect(pause).toHaveBeenCalledOnce()
  expect(first.querySelector('audio')?.src).toBe(avPlaybackURL(web))
  expect(last.querySelector('video')).toBeNull()
})

it('mantém o player de cada ocorrência ao trocar dois anexos iguais e encerra apenas o que foi removido', () => {
  mount([web, web], 'click')
  const cards = () => host.querySelectorAll<HTMLElement>('figure.media-file')
  for (const card of cards()) card.querySelector('button')!.click()
  const [a, b] = [...cards()].map(card => card.querySelector('audio')!)
  a.currentTime = 5
  b.currentTime = 9
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.replaceWith(0, 2, [doc.child(1), doc.child(0)]))
  expect(cards()[0].querySelector('audio')).toBe(b)
  expect(cards()[1].querySelector('audio')).toBe(a)
  expect(a.currentTime).toBe(5)
  expect(b.currentTime).toBe(9)
  editor.view.dispatch(editor.state.tr.delete(0, 1))
  expect(b.hasAttribute('src')).toBe(false)
  expect(cards()[0].querySelector('audio')).toBe(a)
  expect(a.src).toBe(avPlaybackURL(web))
})

it('termina a conversão MKV no mesmo player após reparentear e libera a cópia somente ao recolher', async () => {
  let resolve!: (value: string) => void
  const prepareCompatibleVideo = vi.fn(() => new Promise<string>(finish => { resolve = finish }))
  const releaseCompatibleVideo = vi.fn(async () => {})
  const { card, action } = mount(local, 'click', false, { prepareCompatibleVideo, releaseCompatibleVideo })
  action.click()
  const video = card.querySelector('video')!
  video.dispatchEvent(new Event('loadeddata'))
  expect(prepareCompatibleVideo).toHaveBeenCalledOnce()
  const { tr, doc, schema } = editor.state
  editor.view.dispatch(tr.replaceWith(0, 1, schema.nodes.blockquote.create(null, doc.firstChild!)))
  const next = host.querySelector('blockquote .media-file')!
  expect(next.querySelector('video')).toBe(video)
  expect(next.contains(action)).toBe(true)
  expect(releaseCompatibleVideo).not.toHaveBeenCalled()
  resolve('folio-media://compatible/teste')
  await vi.waitFor(() => expect(video.src).toBe('folio-media://compatible/teste'))
  action.click()
  expect(releaseCompatibleVideo).toHaveBeenCalledOnce()
})

it('abre o MKV em pausa e mantém velocidade e passos ao mover o cartão durante a conversão', async () => {
  const compatible = 'folio-media://compatible/22222222-2222-2222-2222-222222222222.mp4'
  const videoFrameTimes = vi.fn(async () => [0, .04, .085, .125])
  const mediaSpeed = vi.fn(async () => null)
  let finish!: (url: string) => void
  const prepareCompatibleVideo = vi.fn(() => new Promise<string>(resolve => { finish = resolve }))
  const { card, action } = mount(local, 'click', false, {
    prepareCompatibleVideo, precisionApi: { mediaSpeed, videoFrameTimes },
  })
  const player = precisionAt(card)!
  player.setRate(.5)
  expect(card.querySelector('video')).toBeNull()
  player.controller.step!(1)
  const video = card.querySelector('video')!
  Object.defineProperty(video, 'readyState', { value: video.HAVE_CURRENT_DATA })
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('loadeddata'))
  expect(prepareCompatibleVideo).toHaveBeenCalledOnce()
  expect(videoFrameTimes).not.toHaveBeenCalled()
  const { tr, doc, schema } = editor.state
  editor.view.dispatch(tr.replaceWith(0, 1, schema.nodes.blockquote.create(null, doc.firstChild!)))
  const next = host.querySelector<HTMLElement>('blockquote .media-file')!
  expect(precisionAt(card)).toBeUndefined()
  expect(precisionAt(next)).toBe(player)
  video.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ']' }))
  finish(compatible)
  await vi.waitFor(() => expect(video.src).toBe(compatible))
  Object.defineProperty(video, 'videoWidth', { value: 64 })
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('loadeddata'))
  await vi.waitFor(() => expect(mediaCardTime(next)).toBe(.085))
  expect(videoFrameTimes).toHaveBeenCalledExactlyOnceWith(compatible, 0)
  expect(video.play).not.toHaveBeenCalled()
  expect(video.playbackRate).toBe(.5)
  expect(mediaSpeed).toHaveBeenCalledExactlyOnceWith(local, .5)
  action.click()
  expect(player.controller.state()).toMatchObject({ paused: true, rate: .5, seconds: .085 })
})

it('guardar cópia usa a nova posição do cartão remoto depois da movimentação', () => {
  const keepCopy = vi.fn(() => ({ done: Promise.resolve(), cancel: vi.fn() }))
  const { card, action } = mount(web, 'click', false, { keepCopy })
  action.click()
  const button = card.querySelectorAll<HTMLButtonElement>('button')[2]
  const { tr, doc, schema } = editor.state
  editor.view.dispatch(tr.replaceWith(0, 1, schema.nodes.blockquote.create(null, doc.firstChild!)))
  expect(host.querySelector('blockquote .media-file')!.contains(button)).toBe(true)
  button.click()
  expect(keepCopy).toHaveBeenCalledWith(1, editor.state.doc.nodeAt(1))
})
