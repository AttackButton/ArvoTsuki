import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { ListEditing } from '../src/editor/lists'
import { changeContextMedia, selectedMedia } from '../src/editor/media-actions'
import { MediaRangeSelection } from '../src/editor/media-range-selection'
import { hasObjectSize } from '../src/editor/object-size'
import { contextSizeActions } from '../src/editor/object-size-menu'
import { mediaRows, resizeSelection } from '../src/editor/page-media-sizes'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
const photo = '../assets/11111111-1111-1111-1111-111111111111.png'
afterEach(() => editor?.destroy())

function open(source: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(source),
    editorProps: { handleScrollToSelection: () => true } })
}

it('respeita os intervalos descontínuos, as extremidades e as ocorrências da mesma imagem', () => {
  const gif = '![Animação](https://exemplo.org/x.gif)'
  open('A ' + gif + ' B ' + gif + '\n\n' + gif + '\n\nB ' + gif)
  const positions: number[] = []
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') positions.push(pos) })
  const spans = [positions[0], positions[3]].map(pos => ({ from: pos - 1, to: pos + 1 }))
  const selection = DisjointTextSelection.create(editor.state.doc, spans, spans[0].from, false)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  expect(selectedMedia(editor.state).map(item => item.pos)).toEqual([positions[0], positions[3]])
  changeContextMedia(editor.view, undefined, { type: 'display', mode: 'file' })
  expect(positions.map(pos => editor.state.doc.nodeAt(pos)?.attrs.playbackMode)).toEqual(['file', null, null, 'file'])
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(positions.map(pos => editor.state.doc.nodeAt(pos)?.attrs.playbackMode)).toEqual([null, null, null, null])
})

it('inclui os cartões nas linhas marcadas de lista sem estender a mudança aos irmãos intercalados', () => {
  const video = (title: string) => '<li><p></p><figure data-notarium="media"><a href="https://exemplo.org/a.webm">' + title + '</a></figure></li>'
  open('<ul>' + ['Um', 'Dois', 'Três'].map(video).join('') + '</ul>')
  const lines: number[] = []
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'paragraph') lines.push(pos) })
  const picks = [lines[0], lines[2]]
  editor.commands.setTextSelection(lines[0] + 1)
  editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
  expect(selectedMedia(editor.state).map(item => item.node.attrs.name)).toEqual(['Um', 'Três'])
  changeContextMedia(editor.view, undefined, { type: 'loop', enabled: false })
  expect(pickedLinePositions(editor.state)).toEqual(picks)
  const loops: boolean[] = []
  editor.state.doc.descendants(node => { if (node.type.name === 'mediaFile') loops.push(node.attrs.loop) })
  expect(loops).toEqual([false, true, false])
  expect(editor.commands.undo()).toBe(true)
  expect(pickedLinePositions(editor.state)).toEqual(picks)
  expect(selectedMedia(editor.state).every(item => item.node.attrs.loop)).toBe(true)
})

it('restaura dimensões só das ocorrências selecionadas e preserva o grupo e o histórico', () => {
  const video = '<figure data-notarium="media" data-width-percent="80" data-loop="false"><a href="https://example.org/video.mp4">Vídeo</a></figure>'
  const site = '<figure data-notarium="website" data-half-size="true"><a href="https://example.org/">Site</a></figure>'
  const pdf = '<figure data-notarium="document" data-width="400" data-height="300"><a href="https://example.org/a.pdf">PDF</a></figure>'
  const image = '<img src="https://example.org/a.gif" alt="Animação" data-width-percent="75">'
  open([video, site, 'Texto', image, pdf, site].join('\n\n'))
  const original = editor.state.doc
  const end = original.content.size - original.lastChild!.nodeSize
  const selection = MediaRangeSelection.create(original, 0, end)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const sizes = () => selectedMedia(editor.state).map(({ node }) => hasObjectSize(node.attrs))
  expect(sizes()).toEqual([true, true, true, true])
  expect(resizeSelection(editor.view, selectedMedia(editor.state), {})).toBe(true)
  expect(sizes()).toEqual([false, false, false, false])
  expect(editor.state.doc.firstChild!.attrs.loop).toBe(false)
  expect(editor.state.doc.lastChild!.attrs.halfSize).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('redimensiona ocorrências descontínuas e descarta operações de uma seleção desatualizada', () => {
  const gif = '![A](https://exemplo.org/x.gif)'
  open('A ' + gif + ' B ' + gif + '\n\nC ' + gif)
  const positions: number[] = []
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') positions.push(pos) })
  const ranges = [positions[0], positions[2]].map(pos => ({ from: pos - 1, to: pos + 1 }))
  const selection = DisjointTextSelection.create(editor.state.doc, ranges, ranges[0].from, false)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const cards = selectedMedia(editor.state)
  expect(resizeSelection(editor.view, cards, { widthPercent: 101 })).toBe(false)
  expect(resizeSelection(editor.view, cards, { width: 250 })).toBe(true)
  expect(positions.map(pos => editor.state.doc.nodeAt(pos)?.attrs.width)).toEqual([250, null, 250])
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(resizeSelection(editor.view, cards, { height: 120 })).toBe(false)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(selection.$from.doc)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('usa a menor largura dos trechos selecionados e preserva os empates e as dimensões automáticas', () => {
  open(['<img src="' + photo + '" alt="A" data-width-percent="50">',
    ...['B', 'C', 'D', 'E'].map(label => '![' + label + '](' + photo + ')')].join('\n\n'))
  const doc = editor.state.doc
  const images = mediaRows(doc, 'image')
  const widths = [180, 32, 180, 320, 450]
  for (const [index, { pos }] of images.entries()) {
    const image = editor.view.nodeDOM(pos) as HTMLImageElement
    Object.defineProperties(image, { naturalWidth: { value: 600 }, naturalHeight: { value: 300 } })
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, widths[index], widths[index] / 2))
  }
  const ranges = [0, 2, 3, 4].map(i => ({ from: images[i].pos, to: images[i].pos + 1 }))
  const selection = DisjointTextSelection.create(doc, ranges, ranges[0].from, false)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  expect(resizeSelection(editor.view, selectedMedia(editor.state), 'minWidth')).toBe(true)
  expect(images.map(({ pos }) => editor.state.doc.nodeAt(pos)?.attrs.width)).toEqual([null, null, null, 180, 180])
  for (const { pos, node } of images.slice(0, 3)) expect(editor.state.doc.nodeAt(pos)).toBe(node)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('desativa os ajustes menores quando a imagem já está no limite e o cartão já tem as medidas salvas', () => {
  const pdf = '<figure data-notarium="document" data-width="320" data-height="240"><a href="https://example.org/a.pdf">PDF</a></figure>'
  open('![Ícone](' + photo + ')\n\n![Imagem](' + photo + ')\n\n' + pdf)
  const doc = editor.state.doc
  for (const [i, { pos }] of mediaRows(doc, 'image').entries()) {
    const image = editor.view.nodeDOM(pos) as HTMLImageElement
    Object.defineProperties(image, { naturalWidth: { value: i ? 600 : 16 }, naturalHeight: { value: i ? 300 : 16 } })
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, i ? 64 : 16, i ? 32 : 16))
  }
  editor.view.dispatch(editor.state.tr.setSelection(MediaRangeSelection.create(doc, 0, doc.content.size)))
  const actions = contextSizeActions(editor.view).filter(a => a.label.includes('desta seleção'))
  expect(actions.map(a => a.disabled)).toEqual([false, true, false, true])
  expect(actions.map(a => a.separator)).toEqual([true, false, true, false])
  expect(resizeSelection(editor.view, selectedMedia(editor.state), 'minHeight')).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('ignora áudio e texto ao decidir o alcance do menu e conserva a altura explícita das prévias', () => {
  const audio = '<figure data-notarium="media"><a href="https://example.org/a.mp3">Voz</a></figure>'
  const pdf = '<figure data-notarium="document" data-height="410"><a href="https://example.org/a.pdf">PDF</a></figure>'
  const site = '<figure data-notarium="website" data-height="350"><a href="https://example.org/">Site</a></figure>'
  open([audio, 'Texto', pdf, site].join('\n\n'))
  const { view } = editor
  const doc = editor.state.doc
  const selectTo = (end: number) => view.dispatch(view.state.tr.setSelection(MediaRangeSelection.create(doc, 0, end)))
  selectTo(doc.content.size - doc.lastChild!.nodeSize)
  expect(contextSizeActions(view)[0].label).toBe('Tamanho do objeto…')
  selectTo(doc.content.size)
  const actions = contextSizeActions(view)
  expect(actions[0].label).toBe('Tamanho dos objetos…')
  expect(actions.filter(a => a.label.includes('desta seleção')).map(a => a.disabled)).toEqual([true, true, true, true])
  const [, first, second] = selectedMedia(editor.state)
  expect(resizeSelection(view, [first, second], { widthPercent: 75 })).toBe(true)
  expect(editor.state.doc.nodeAt(first.pos)?.attrs).toMatchObject({ widthPercent: 75, height: 410 })
  expect(editor.state.doc.nodeAt(second.pos)?.attrs).toMatchObject({ widthPercent: 75, height: 350 })
  expect(editor.state.doc.firstChild).toBe(doc.firstChild)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})
