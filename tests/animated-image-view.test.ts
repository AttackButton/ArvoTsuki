import { Editor } from '@tiptap/core'
import { liveMedia } from '../src/editor/live-media'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { isLocalAnimation, refreshAnimationPlayback, refreshAnimationViews, type AnimationOptions } from '../src/editor/animated-image-view'
import { precisionAt } from '../src/editor/precision'
import { setSelectedImageInfo } from '../src/editor/image-properties'
import { serializeMarkdown } from '../src/editor/codec'
import type { AnimationMode, DesktopAPI } from '../src/shared/api'

const web = 'https://example.org/ensaios.gif'
const local = '../assets/11111111-1111-1111-1111-111111111111.webp'
const bytes = new Uint8Array([1])
const original = { width: 960, height: 540 }
const preview = { width: 32, height: 32, close: vi.fn() }
let editor: Editor
let host: HTMLElement
let sequence = 0
beforeEach(() => {
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL() { return 'blob:test/' + ++sequence }
    static override revokeObjectURL = vi.fn()
  })
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(preview))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => done(new Blob()))
})
afterEach(() => {
  editor?.destroy()
  host?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function setup(src: string, animated = true, detached = false, keepCopy?: AnimationOptions['keepCopy']) {
  const prefs = { localAnimationMode: 'auto' as AnimationMode, webAnimationMode: 'click' as AnimationMode,
    playAnimationsOnOpen: false, keepAnimationPlaying: true }
  const read = vi.fn<DesktopAPI['readAnimation']>().mockResolvedValue({ bytes, mime: 'image/gif', animated, frameCount: animated ? 3 : 1, ...original })
  let background = false
  const options: AnimationOptions = { preferences: () => prefs, inBackground: () => background,
    read, openLink: vi.fn(), openFile: vi.fn(), keepCopy }
  function setBackground(value: boolean) {
    background = value
    refreshAnimationPlayback(editor.view)
  }
  host = document.createElement('div')
  if (!detached) document.body.append(host)
  editor = new Editor({ element: host, extensions: editorExtensions(undefined, undefined, undefined, options),
    content: { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'image', attrs: { src, alt: 'Ensaio' } },
    ] }] } })
  const card = editor.view.dom.querySelector<HTMLElement>('.animation-card')!
  const img = card.querySelector('img')!
  const button = card.querySelector('button')!
  return { prefs, options, read, card, img, button, setBackground }
}

function supportAnimationFrames() {
  vi.stubGlobal('Blob', class extends Blob {
    override async arrayBuffer() { return new ArrayBuffer(1) }
  })
  vi.stubGlobal('ImageDecoder', class {
    tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: 3, repetitionCount: Infinity } }
    async decode({ frameIndex }: { frameIndex: number }) {
      return { image: { displayWidth: 32, displayHeight: 32, timestamp: [0, 1001000, 1151000][frameIndex],
        duration: [1001000, 150000, 40000][frameIndex], close() {} } }
    }
    close() {}
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.callback([{ isIntersecting: true }]) }
    disconnect() {}
  })
}

it('consultar o quadro não baixa um GIF remoto nem muda o quadro exibido depois de aberto', async () => {
  supportAnimationFrames()
  const { read, card } = setup(web)
  const player = precisionAt(card)!
  const control = player.controller
  expect(await control.frameTrack!()).toBeUndefined()
  player.actions().find(item => item.icon === 'position')!.run({ x: 0, y: 0 })
  expect(read).not.toHaveBeenCalled()
  control.seekFrame!(1)
  const label = card.querySelector('.media-position')!
  await vi.waitFor(() => expect(label.textContent).toBe('Quadro 1 de 3'))
  const track = (await control.frameTrack!())!
  expect(await track.timeAt(3)).toBe(1.151)
  for (const frame of [0, 4, 1.2]) await expect(track.timeAt(frame)).rejects.toThrow('entre 1 e 3')
  expect(control.state()).toMatchObject({ frame: 1, seconds: 0, paused: true })
  control.seekFrame!(3)
  await vi.waitFor(() => expect(label.textContent).toBe('Quadro 3 de 3'))
  expect(read).toHaveBeenCalledOnce()
})

it('um passo abre a animação remota em pausa e mantém o quadro, o foco e a nota ao navegar', async () => {
  supportAnimationFrames()
  const { read, card, img, button, prefs, setBackground } = setup(web)
  const original = editor.state.doc
  const control = precisionAt(card)!.controller
  control.setRate(.1)
  expect(read).not.toHaveBeenCalled()
  control.step!(1)
  control.step!(1)
  await vi.waitFor(() => expect(control.state()).toMatchObject({ frame: 3, total: 3, paused: true, rate: .1, seconds: 1.151 }))
  expect(read).toHaveBeenCalledOnce()
  expect(liveMedia(editor.view)[0]).toMatchObject({ kind: 'animation', paused: true })
  img.click()
  expect(document.activeElement).toBe(img)
  img.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(control.state()).toMatchObject({ frame: 2, paused: true, seconds: 1.001 }))
  refreshAnimationViews(editor.view, true)
  expect(control.state().frame).toBe(2)
  const canvas = card.querySelector('canvas')
  const resume = liveMedia(editor.view)[0].resume!
  prefs.keepAnimationPlaying = false
  setBackground(true)
  expect(liveMedia(editor.view)[0]).toMatchObject({ paused: true, resumeInNote: true, resume: undefined })
  resume()
  expect(control.state()).toMatchObject({ frame: 2, paused: true })
  setBackground(false)
  expect(card.querySelector('canvas')).toBe(canvas)
  expect(control.state()).toMatchObject({ frame: 2, paused: true, seconds: 1.001, rate: .1 })
  liveMedia(editor.view)[0].resume!()
  expect(control.state()).toMatchObject({ frame: 2, paused: false })
  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  expect(card.querySelector('canvas')).toBeNull()
  expect(control.state().frame).toBeUndefined()
  expect(button.textContent).toBe('Abrir link')
  control.seek!(1.001)
  await vi.waitFor(() => expect(control.state()).toMatchObject({ frame: 2, paused: true, seconds: 1.001 }))
  control.toggle()
  expect(control.state().paused).toBe(false)
  button.click()
  expect(card.querySelector('canvas')).toBeNull()
  expect(button.textContent).toBe('Abrir link')
  expect(editor.state.doc).toBe(original)
  expect(editor.can().undo()).toBe(false)
})

it.each([true, false])('pausa a leitura em andamento ao trocar de aba, mesmo se voltar antes da resposta (%s)', async early => {
  supportAnimationFrames()
  const { prefs, read, button, setBackground } = setup(web)
  prefs.keepAnimationPlaying = false
  setBackground(true)
  setBackground(false)
  expect(read).not.toHaveBeenCalled()
  let finish!: (result: Awaited<ReturnType<DesktopAPI['readAnimation']>>) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  button.click()
  setBackground(true)
  if (early) setBackground(false)
  finish({ bytes, animated: true, mime: 'image/gif', ...original })
  await vi.waitFor(() => expect(liveMedia(editor.view)[0]).toMatchObject({ paused: true, resumeInNote: !early }))
  if (!early) setBackground(false)
  liveMedia(editor.view)[0].resume!()
  expect(liveMedia(editor.view)[0].playing).toBe(true)
  expect(read).toHaveBeenCalledOnce()
})

it('reavalia a retomada na aba inativa sem reproduzir automaticamente ao reativar a continuidade', async () => {
  const { prefs, button, setBackground } = setup(local)
  await vi.waitFor(() => expect(button.textContent).toBe('Parar'))
  setBackground(true)
  expect(liveMedia(editor.view)[0].playing).toBe(true)
  prefs.keepAnimationPlaying = false
  refreshAnimationPlayback(editor.view)
  expect(liveMedia(editor.view)[0]).toMatchObject({ paused: true, resumeInNote: true, resume: undefined })
  prefs.keepAnimationPlaying = true
  refreshAnimationPlayback(editor.view)
  expect(liveMedia(editor.view)[0]).toMatchObject({ paused: true, resumeInNote: false })
  liveMedia(editor.view)[0].resume!()
  expect(liveMedia(editor.view)[0].playing).toBe(true)
  setBackground(false)
  expect(liveMedia(editor.view)[0].playing).toBe(true)
})

it('ao descobrir uma imagem estática abandona o passo solicitado e mostra a imagem sem comandos de animação', async () => {
  supportAnimationFrames()
  const { card, img } = setup(web, false)
  const control = precisionAt(card)!.controller
  control.step!(1)
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(control.state().unavailable).toBe(true)
  expect(img.tabIndex).toBe(-1)
  expect(card.querySelector<HTMLButtonElement>('.media-bookmarks-button')!.hidden).toBe(true)
  expect(card.querySelector('canvas')).toBeNull()
})

it('aguarda o clique para acessar a web, repete após erro e mantém o Markdown ao parar', async () => {
  const { prefs, options, read, img, button } = setup(web)
  const markdown = serializeMarkdown(editor.state.doc)
  expect(read).not.toHaveBeenCalled()
  expect(img.hasAttribute('src')).toBe(false)
  read.mockRejectedValueOnce(Error('Rede indisponível'))
  button.click()
  await vi.waitFor(() => expect(button.textContent).toBe('Tentar novamente'))
  button.click()
  await vi.waitFor(() => expect(button.textContent).toBe('Parar'))
  const playing = img.src
  button.click()
  await vi.waitFor(() => expect(img.src).toMatch(/^blob:/))
  expect(img.src).not.toBe(playing)
  expect(serializeMarkdown(editor.state.doc)).toBe(markdown)
  expect(editor.can().undo()).toBe(false)

  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  expect(img.hasAttribute('src')).toBe(false)
  button.click()
  expect(options.openLink).toHaveBeenCalledWith(web)
  expect(read).toHaveBeenCalledTimes(2)
})

it('a reprodução de todos os GIFs afeta apenas a entrada na nota e respeita o modo arquivo', async () => {
  const { prefs, read, img, button } = setup(web)
  prefs.playAnimationsOnOpen = true
  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view, true)
  await Promise.resolve()
  expect(read).not.toHaveBeenCalled()
  prefs.webAnimationMode = 'click'
  refreshAnimationViews(editor.view, true)
  await vi.waitFor(() => expect(button.textContent).toBe('Parar'))
  const original = img.src
  button.click()
  refreshAnimationViews(editor.view)
  await vi.waitFor(() => expect(button.textContent).toBe('Reproduzir'))
  expect(img.src).not.toBe(original)
  refreshAnimationViews(editor.view, true)
  expect(button.textContent).toBe('Parar')
  expect(read).toHaveBeenCalledOnce()
})

it('mostra a prévia local em modo manual e exporta o original no modo arquivo', async () => {
  const { prefs, options, img, button, read } = setup(local)
  await vi.waitFor(() => expect(button.textContent).toBe('Parar'))
  const playing = img.src
  prefs.localAnimationMode = 'click'
  refreshAnimationViews(editor.view)
  await vi.waitFor(() => expect(img.src).toMatch(/^blob:/))
  expect(img.src).not.toBe(playing)
  expect(button.textContent).toBe('Reproduzir')
  prefs.localAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  button.click()
  expect(button.getAttribute('aria-label')).toContain('Ensaio.webp')
  expect(options.openFile).toHaveBeenCalledWith(local, 'Ensaio.webp')
  expect(read).toHaveBeenCalledTimes(1)
})

it.each([true, false])('a cópia verifica a faixa local no modo arquivo sem reproduzir (animada: %s)', async animated => {
  const { card, img, read } = setup(local, animated)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', 'file'))
  expect(read).not.toHaveBeenCalled()
  expect(await isLocalAnimation(card)).toBe(animated)
  expect(read).toHaveBeenCalledOnce()
  expect(img.hidden).toBe(true)
  expect(liveMedia(editor.view)).toHaveLength(0)
})

it('a verificação para cópia reaproveita a leitura local e não carrega imagens da web', async () => {
  const { card, read, img } = setup(local)
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(await isLocalAnimation(card)).toBe(true)
  expect(read).toHaveBeenCalledOnce()
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'src', web))
  expect(await isLocalAnimation(editor.view.nodeDOM(1))).toBe(false)
  expect(read).toHaveBeenCalledOnce()
})

it('preserva a exibição de WebP estático ao mudar para arquivos', async () => {
  const { prefs, card, img } = setup(local, false)
  prefs.localAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(card.querySelector<HTMLElement>('.animation-toolbar')!.hidden).toBe(true)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', 'file'))
  expect(img.hidden).toBe(true)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', null))
  expect(img.hidden).toBe(false)
})

it('conserva a exibição escolhida ao guardar um PNG offline e ao voltar para as preferências', async () => {
  const source = 'https://exemplo.org/gráfico.png'
  const { read } = setup(source, false)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', 'file'))
  const img = editor.state.doc.nodeAt(1)!
  editor.view.dispatch(editor.state.tr.setNodeMarkup(1, undefined, { ...img.attrs, src: local.replace('webp', 'png'), sourceUrl: source }))
  expect(editor.view.dom.querySelector('button')?.textContent).toBe('Salvar arquivo')
  expect(read).not.toHaveBeenCalled()
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', 'click'))
  const picture = editor.view.dom.querySelector<HTMLImageElement>('img[data-page-image]')!
  const button = editor.view.dom.querySelector('button')!
  await vi.waitFor(() => {
    expect(read).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)
    expect(button.textContent).toBe('Mostrar imagem')
  })
  expect(picture.hidden).toBe(true)
  button.click()
  expect(picture.hidden).toBe(false)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', null))
  expect(editor.view.dom.querySelector('.animation-card')).toBeNull()
  expect(editor.view.dom.querySelector<HTMLImageElement>('img[data-page-image]')?.src).toMatch(/^folio-asset:/)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'playbackMode', 'file'))
  expect(editor.view.dom.querySelector('button')?.textContent).toBe('Salvar arquivo')
})

it('mantém o botão de guardar uma imagem PNG da web depois de mostrá-la', async () => {
  const keepCopy = vi.fn(() => ({ done: Promise.resolve(), cancel: vi.fn() }))
  const { read, card, img, button } = setup('https://example.org/ensaio.png', false, false, keepCopy)
  read.mockResolvedValueOnce({ bytes, mime: 'image/png', animated: false, ...original })
  expect(button.textContent).toBe('Mostrar imagem')
  expect(read).not.toHaveBeenCalled()
  button.click()
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(keepCopy).not.toHaveBeenCalled()
  const copy = card.querySelector<HTMLButtonElement>('button[aria-label^="Guardar cópia"]')!
  expect(copy.closest('[hidden]')).toBeNull()
  copy.click()
  expect(keepCopy).toHaveBeenCalledWith(1, editor.state.doc.firstChild!.firstChild)
})

it('uma resposta atrasada não reinicia a animação depois de mudar para links', async () => {
  const { read, prefs, img, button } = setup(web)
  let finish!: (result: Awaited<ReturnType<DesktopAPI['readAnimation']>>) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  button.click()
  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  finish({ bytes, animated: true, mime: 'image/gif', ...original })
  await Promise.resolve()
  await Promise.resolve()
  expect(img.hasAttribute('src')).toBe(false)
  expect(button.textContent).toBe('Abrir link')
})

it('carrega apenas a instância montada ao abrir a nota em modo automático', async () => {
  const { read, prefs, img } = setup(web, true, true)
  prefs.webAnimationMode = 'auto'
  refreshAnimationViews(editor.view)
  await Promise.resolve()
  expect(read).not.toHaveBeenCalled()
  expect(img.hasAttribute('src')).toBe(false)
  document.body.append(host)
  refreshAnimationViews(editor.view)
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(read).toHaveBeenCalledTimes(1)
})

it('mantém o endereço externo fora do DOM entre a montagem e a desmontagem da aba', () => {
  const src = 'https://i.ytimg.com/exemplo.gif'
  const attributes = vi.spyOn(Element.prototype, 'setAttribute')
  const { read } = setup(src)
  editor.view.setProps({ nodeViews: {} })
  expect(editor.view.dom.querySelector('.animation-card')).not.toBeNull()
  expect(attributes.mock.calls.some(([name, value]) => name === 'src' && value === src)).toBe(false)
  expect(read).not.toHaveBeenCalled()
})

it.each([true, false])('mostra o tipo real de um .gifv e as dimensões após carregar (animado: %s)', async animated => {
  const { read, img, button } = setup('https://64.media.tumblr.com/amostra/foto.gifv')
  read.mockResolvedValueOnce({ bytes, mime: 'image/webp', animated, ...original })
  const markdown = serializeMarkdown(editor.state.doc)
  const properties = () => editor.view.dom.querySelector<HTMLElement>('.image-properties')
  setSelectedImageInfo(editor.view, true)
  editor.commands.setNodeSelection(1)
  expect(properties()?.hidden).toBe(true)
  expect(read).not.toHaveBeenCalled()
  editor.commands.setTextSelection(1)
  button.click()
  await vi.waitFor(() => expect(properties()?.textContent).toBe('WebP · 960 × 540 px'))
  expect(properties()?.hidden).toBe(false)
  if (animated) {
    Object.defineProperties(img, { naturalWidth: { value: 32 }, naturalHeight: { value: 32 } })
    const playback = img.src
    button.click()
    await vi.waitFor(() => {
      expect(img.src).not.toBe(playback)
      expect(properties()?.textContent).toBe('WebP · 960 × 540 px')
    })
  }
  expect(read).toHaveBeenCalledTimes(1)
  expect(serializeMarkdown(editor.state.doc)).toBe(markdown)
  expect(editor.can().undo()).toBe(false)
  editor.commands.setTextSelection(1)
  expect(properties()).toBeNull()
})

it('mostra as dimensões originais do JPEG só quando a opção está ativa, preservando a seleção e a nota', () => {
  host = document.createElement('div')
  document.body.append(host)
  editor = new Editor({ element: host, extensions: editorExtensions(), content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'image', attrs: { src: local.replace('.webp', '.jpg'), width: 35 } }] },
  ] } })
  editor.commands.setNodeSelection(1)
  const original = editor.state
  expect(editor.view.dom.querySelector('.image-properties')).toBeNull()
  setSelectedImageInfo(editor.view, true)
  const properties = editor.view.dom.querySelector<HTMLElement>('.image-properties')!
  expect(properties.hidden).toBe(true)
  const img = editor.view.dom.querySelector<HTMLImageElement>('img[data-page-image]')!
  Object.defineProperties(img, { naturalWidth: { value: 123 }, naturalHeight: { value: 456 } })
  img.dispatchEvent(new Event('load'))
  expect(properties.hidden).toBe(false)
  expect(properties.textContent).toBe('JPEG · 123 × 456 px')
  setSelectedImageInfo(editor.view, false)
  img.dispatchEvent(new Event('load'))
  expect(editor.view.dom.querySelector('.image-properties')).toBeNull()
  setSelectedImageInfo(editor.view, true)
  expect(editor.view.dom.querySelector('.image-properties')?.textContent).toBe('JPEG · 123 × 456 px')
  expect(editor.state.selection.eq(original.selection)).toBe(true)
  expect(editor.state.doc).toBe(original.doc)
  expect(editor.can().undo()).toBe(false)
  expect(serializeMarkdown(editor.state.doc)).not.toContain('123')
})

it.each([
  ['https://cdn.example/capa.png', 'image/png', 'PNG'],
  ['https://cdn.example/foto?format=jpg', 'image/jpeg', 'JPEG'],
] as const)('carrega %s apenas por ação ou preferência, mostra as propriedades e permite voltar a link', async (src, mime, label) => {
  const { prefs, options, read, img, button } = setup(src, false)
  read.mockResolvedValue({ bytes, mime, animated: false, ...original })
  expect(button.textContent).toBe('Mostrar imagem')
  expect(img.hasAttribute('src')).toBe(false)
  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  button.click()
  expect(options.openLink).toHaveBeenCalledWith(src)
  expect(read).not.toHaveBeenCalled()
  prefs.webAnimationMode = 'auto'
  refreshAnimationViews(editor.view)
  await vi.waitFor(() => expect(img.hidden).toBe(false))
  expect(img.getAttribute('src')).toMatch(/^blob:/)
  expect(read).toHaveBeenCalledOnce()
  editor.commands.setNodeSelection(1)
  expect(editor.view.dom.querySelector('.image-properties')).toBeNull()
  setSelectedImageInfo(editor.view, true)
  expect(editor.view.dom.querySelector('.image-properties')?.textContent).toBe(label + ' · 960 × 540 px')
  prefs.webAnimationMode = 'file'
  refreshAnimationViews(editor.view)
  expect(img.hasAttribute('src')).toBe(false)
  expect(editor.view.dom.querySelector<HTMLElement>('.image-properties')?.hidden).toBe(true)
})

it('a lista de mídias só inclui a animação em reprodução e pode pará-la sem mudar a seleção', async () => {
  const { button, read } = setup(web)
  const open = () => liveMedia(editor.view)
  expect(open()).toEqual([])
  expect(read).not.toHaveBeenCalled()
  button.click()
  await vi.waitFor(() => expect(open()).toHaveLength(1))
  const [animation] = open()
  expect(animation).toMatchObject({ kind: 'animation', pos: 1, title: 'Ensaio', playing: true })
  editor.commands.setTextSelection(2)
  const previous = editor.state.selection
  animation.close()
  expect(open()).toHaveLength(0)
  expect(button.textContent).toBe('Reproduzir')
  expect(editor.state.selection).toBe(previous)
})

it('imagens estáticas continuam fora da lista mesmo que a URL termine em GIF', async () => {
  const { button } = setup(web, false)
  button.click()
  await vi.waitFor(() => expect(button.hidden).toBe(true))
  expect(liveMedia(editor.view)).toEqual([])
})
