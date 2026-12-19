import { Editor } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import { afterEach, expect, it, vi } from 'vitest'
import { defaults } from '../electron/preferences'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import {
  allObjectKinds, matchNoteSize, matchObjectSize, measureMedia, mediaRows, mediaSizeTransaction, referenceSize, sizeCurrentPage,
} from '../src/editor/page-media-sizes'
import { measurePageMedia } from '../src/ui/measure-page-media'

const photo = '../assets/11111111-1111-1111-1111-111111111111.png'
const youtube = '<figure data-video-id="dQw4w9WgXcQ"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">' +
  '<img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" alt="Aula" width="400"></a></figure>'
const video = '<figure data-notarium="media" data-width-percent="75"><a href="https://example.com/video.mkv">Vídeo</a></figure>'
const pdf = '<figure data-notarium="document" data-width="600" data-height="450"><a href="https://example.com/nota.pdf">PDF</a></figure>'
const site = '<figure data-notarium="website" data-half-size="true"><a href="https://example.com/">Site</a></figure>'
const audio = '<figure data-notarium="media"><a href="https://example.com/audio.mp3">Áudio</a></figure>'
const text = '<figure data-notarium="document"><a href="https://example.com/nota.txt">Texto</a></figure>'
const mixed = [youtube, video, pdf, site, audio, text].join('\n\n')
let editor: Editor
afterEach(() => { editor?.destroy() })

function open(markdown: string) {
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown),
    editorProps: { handleScrollToSelection: () => true } })
}

it('combina tipos e preserva o outro eixo das janelas, sem editar áudios nem documentos de texto', () => {
  const state = EditorState.create({ doc: parseDocument(mixed) })
  expect(mediaRows(state.doc, allObjectKinds).map(row => row.kind))
    .toEqual(['youtubeCard', 'mediaFile', 'documentFile', 'websiteCard'])
  expect(mediaRows(state.doc, 'videos')).toHaveLength(2)
  const tr = mediaSizeTransaction(state, allObjectKinds, 'maxHeight', 270)
  const [yt, mkv, document, website] = mediaRows(tr.doc, allObjectKinds).map(({ node }) => node.attrs)
  expect(yt).toMatchObject({ width: 480, height: null })
  expect(mkv).toMatchObject({ widthPercent: null, height: 270 })
  expect(document).toMatchObject({ width: 600, height: 270 })
  expect(website).toMatchObject({ widthPercent: 50, height: 270, halfSize: false })
  expect(parseDocument(serializeMarkdown(tr.doc)).eq(tr.doc)).toBe(true)

  const reset = mediaSizeTransaction(state.apply(tr), ['documentFile', 'mediaFile', 'websiteCard'], 'auto')
  expect(reset.doc.firstChild?.attrs.width).toBe(480)
  expect(serializeMarkdown(reset.doc)).not.toMatch(/data-(width|height|half-size)/)
})

it('compara a altura do player em 16:9 e ignora a legenda e os links recolhidos', () => {
  open(mixed)
  const [{ pos }] = mediaRows(editor.state.doc, 'youtubeCard')
  const yt = editor.view.nodeDOM(pos) as HTMLElement
  vi.spyOn(yt, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 640, 500))
  const sizes = measureMedia(editor.view, allObjectKinds)
  expect(referenceSize(sizes, 'minHeight')).toBe(360)
  expect(referenceSize(sizes, 'maxHeight')).toBe(360)
  sizeCurrentPage(editor, allObjectKinds, 'maxHeight')
  expect(mediaRows(editor.state.doc, 'websiteCard')[0].node.attrs).toMatchObject({ widthPercent: 50, height: 360 })
  expect(editor.commands.undo()).toBe(true)
  expect(mediaRows(editor.state.doc, 'websiteCard')[0].node.attrs).toMatchObject({ halfSize: true, height: null })
})

it('iguala à dimensão de uma imagem sem alterar a referência percentual e desfaz em um passo', () => {
  open('<img src="' + photo + '" alt="A" data-width-percent="50">\n\n![B](' + photo + ')')
  const [source, target] = mediaRows(editor.state.doc, 'image')
  const image = editor.view.nodeDOM(source.pos) as HTMLImageElement
  Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 200 }, currentCSSZoom: { value: 2 } })
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 250))
  const original = editor.state.doc
  expect(matchObjectSize(editor.view, source.pos, 'height')).toBe(true)
  expect(editor.state.doc.nodeAt(source.pos)).toBe(source.node)
  expect(editor.state.doc.nodeAt(target.pos)?.attrs.height).toBe(125)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('iguala um eixo do PDF à maior medida sem alterar o outro eixo ou a referência percentual', () => {
  open('<img src="' + photo + '" alt="A" data-width-percent="75">\n\n' + pdf)
  const [source, target] = mediaRows(editor.state.doc, allObjectKinds)
  const image = editor.view.nodeDOM(source.pos) as HTMLImageElement
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 }, currentCSSZoom: { value: 2 } })
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1300, 650))
  matchNoteSize(editor.view, source.pos, 'maxWidth')
  expect(editor.can().undo()).toBe(false)
  matchNoteSize(editor.view, target.pos, 'maxWidth')
  expect(editor.state.doc.nodeAt(target.pos)?.attrs).toMatchObject({ width: 650, height: 450 })
  matchNoteSize(editor.view, target.pos, 'maxHeight')
  expect(editor.state.doc.nodeAt(target.pos)?.attrs).toMatchObject({ width: 650, height: 325 })
  expect(editor.state.doc.nodeAt(source.pos)).toBe(source.node)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.nodeAt(target.pos)?.attrs).toMatchObject({ width: 650, height: 450 })
})

it('aplica a menor medida a um PDF recolhido até o limite de cada eixo e mantém o ícone original', () => {
  open('![Ícone](' + photo + ')\n\n' + pdf)
  const [icon, target] = mediaRows(editor.state.doc, allObjectKinds)
  const image = editor.view.nodeDOM(icon.pos) as HTMLImageElement
  Object.defineProperties(image, { naturalWidth: { value: 16 }, naturalHeight: { value: 16 } })
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 16, 16))
  const before = editor.state.doc
  matchNoteSize(editor.view, target.pos, 'minWidth')
  expect(editor.state.doc.nodeAt(target.pos)?.attrs).toMatchObject({ width: 320, height: 450 })
  matchNoteSize(editor.view, target.pos, 'minHeight')
  expect(editor.state.doc.nodeAt(target.pos)?.attrs).toMatchObject({ width: 320, height: 240 })
  expect(editor.state.doc.nodeAt(icon.pos)).toBe(icon.node)
  expect(parseDocument(serializeMarkdown(editor.state.doc), editor.schema).eq(editor.state.doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('o aviso de lote conta uma vez cada ocorrência alterada e ignora as que já têm o ajuste', () => {
  open('<img src="' + photo + '" alt="A" width="400">\n\n' + mixed)
  const [source] = mediaRows(editor.state.doc, 'image')
  const image = editor.view.nodeDOM(source.pos) as HTMLImageElement
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 } })
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 200))
  const counts: number[] = []
  editor.view.dom.addEventListener('resized-objects', event => counts.push((event as CustomEvent).detail))
  const before = editor.state.doc
  expect(matchObjectSize(editor.view, source.pos, 'width', allObjectKinds)).toBe(true)
  expect(matchObjectSize(editor.view, source.pos, 'width', allObjectKinds)).toBe(false)
  expect(counts).toEqual([3])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('impede que uma imagem de 1 pixel reduza toda a nota e protege ícones pequenos', () => {
  open('<img src="' + photo + '" alt="A" width="1">\n\n![B](' + photo + ')\n\n![C](' + photo + ')')
  const rows = mediaRows(editor.state.doc, 'image')
  for (const [index, { pos }] of rows.entries()) {
    const [width, height] = [[800, 400], [200, 400], [16, 16]][index]
    const element = editor.view.nodeDOM(pos) as HTMLImageElement
    Object.defineProperties(element, { naturalWidth: { value: width }, naturalHeight: { value: height } })
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(index ? new DOMRect(0, 0, width, height) : new DOMRect(0, 0, 1, .5))
  }
  sizeCurrentPage(editor, 'image', 'minWidth')
  expect(rows.map(row => editor.state.doc.nodeAt(row.pos)?.attrs.width)).toEqual([64, 32, 16])
})

it('mede dimensões gravadas em notas fechadas sem iniciar players ou solicitar objetos externos', async () => {
  const state = EditorState.create({ doc: parseDocument(mixed + '\n\n![Foto](https://example.com/foto.gif)') })
  const createElement = vi.spyOn(document, 'createElement')
  const readAnimation = vi.fn()
  try {
    const measured = await measurePageMedia(state, allObjectKinds, 'maxWidth', document.body, defaults, 'nota', readAnimation)
    expect(measured?.reference).toBe(600)
    expect(readAnimation).not.toHaveBeenCalled()
    expect(createElement.mock.calls.some(([tag]) => ['img', 'iframe', 'video', 'audio', 'webview'].includes(String(tag)))).toBe(false)
  } finally {
    createElement.mockRestore()
  }
})
