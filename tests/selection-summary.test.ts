import { Editor } from '@tiptap/core'
import { AllSelection, EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { expect, it } from 'vitest'
import { parseDocument, parseMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { setPickedLines } from '../src/editor/line-selection'
import { MediaRangeSelection } from '../src/editor/media-range-selection'
import { editorExtensions } from '../src/editor/schema'
import { selectionSummary } from '../src/editor/selection-summary'

const photo = '![Foto](../assets/11111111-1111-1111-1111-111111111111.png)'
const movie = '<figure data-notarium="media"><a href="https://example.org/a.webm">Trecho</a></figure>'
const youtube = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'

it('uma seleção de trás para a frente conta só as ocorrências, mesmo com o mesmo arquivo e texto intercalado', () => {
  const doc = parseDocument([photo, 'Trecho A\nTrecho B', movie, 'Texto', photo].join('\n\n'))
  const last = doc.content.size - 2
  const selection = MediaRangeSelection.create(doc, last + 1, 1)
  const summary = selectionSummary(EditorState.create({ doc, selection }))
  expect(summary).toMatchObject({ kind: 'objects', count: 3, label: '3 objetos selecionados', start: 1, end: last, last: 1 })
  expect(summary?.objects.map(o => o.node.type.name)).toEqual(['image', 'mediaFile', 'image'])
})

it('distingue o último objeto escolhido da ordem da nota nas seleções descontínuas', () => {
  const doc = parseDocument([photo, movie, photo, 'Entre', photo].join('\n\n'))
  const spans: { from: number; to: number }[] = []
  doc.descendants((node, pos) => { if (node.type.name === 'image') spans.push({ from: pos, to: pos + 1 }) })
  const selection = DisjointTextSelection.create(doc, spans, spans[1].to, true)
  const state = EditorState.create({ doc, selection })
  expect(selectionSummary(state)).toMatchObject({
    label: '3 imagens selecionadas', start: spans[0].from, end: spans[2].from, last: spans[1].from,
  })
  expect(selectionSummary(state.apply(state.tr.deleteSelection()))).toBeUndefined()
})

it('mantém a posição do último Ctrl+clique em vídeos adjacentes quando as faixas são unidas', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(['Antes', movie, youtube].join('\n\n')),
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const { doc } = editor.state
    const start = doc.firstChild!.nodeSize
    for (const pos of [start + 1, start]) {
      const target = editor.view.nodeDOM(pos)!
      for (const type of ['mousedown', 'mouseup', 'click']) {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ctrlKey: true, detail: 1 }))
      }
    }
    expect(selectionSummary(editor.state)).toMatchObject({
      label: '2 vídeos selecionados', start, end: start + 1, last: start,
    })
  } finally { editor.destroy() }
})

it('usa os cartões dos marcadores escolhidos e ignora os parágrafos estruturais de recuo', () => {
  const doc = parseDocument('<ul>' + ('<li><p></p>' + movie + '</li>').repeat(3) + '</ul>')
  const heads: number[] = []
  doc.descendants((node, pos) => { if (node.type.name === 'paragraph') heads.push(pos) })
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, heads[0] + 1) })
  const picked = state.apply(setPickedLines(state.tr, [heads[0], heads[2]], true))
  expect(selectionSummary(picked)).toMatchObject({
    label: '2 vídeos selecionados', start: heads[0] + 2, end: heads[2] + 2, last: heads[0] + 2,
  })
})

it('um único objeto, mesmo com recuo e parágrafo vazio final, não gera indicação', () => {
  const doc = parseDocument('<ul><li><p></p>' + movie + '</li></ul>\n\n<p></p>')
  expect(selectionSummary(EditorState.create({ doc, selection: new AllSelection(doc) }))).toBeUndefined()
  expect(selectionSummary(EditorState.create({ doc, selection: NodeSelection.create(doc, 4) }))).toBeUndefined()
})

it('com marcadores, localiza a imagem da última linha escolhida mesmo se outra estiver mais próxima do cursor', () => {
  const doc = parseDocument('- ' + photo + '\n- Uma linha muito mais extensa ' + photo)
  const heads: number[] = []
  const images: number[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph') heads.push(pos)
    if (node.type.name === 'image') images.push(pos)
  })
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, heads[1] + 1) })
  const picked = state.apply(setPickedLines(state.tr, heads, true))
  expect(selectionSummary(picked)).toMatchObject({ label: '2 imagens selecionadas', last: images[1] })
})

it('conta linhas lógicas com quebras Markdown e explícitas, excluindo a linha que começa no fim da seleção', () => {
  const doc = parseDocument('abc\ndef  \nghi\n\nxyz')
  const summary = (anchor: number, head: number) => selectionSummary(EditorState.create({
    doc, selection: TextSelection.create(doc, anchor, head),
  }))
  expect(summary(1, 1)).toBeUndefined()
  expect(summary(1, 5)).toBeUndefined()
  expect(summary(2, 9)).toMatchObject({ kind: 'lines', label: '2 linhas selecionadas', start: 2, end: 8, last: 8 })
  expect(summary(14, 2)).toMatchObject({ label: '3 linhas selecionadas', start: 2, end: 12, last: 2 })
})

it('conta uma linha por posição lógica mesmo com várias palavras selecionadas por Ctrl', () => {
  const doc = parseDocument('abc def\n\nUma\n\nÚltima')
  const ranges = [{ from: 1, to: 4 }, { from: 5, to: 8 }]
  const summary = () => selectionSummary(EditorState.create({ doc, selection: DisjointTextSelection.create(doc, ranges, 4, true) }))
  expect(summary()).toBeUndefined()
  ranges.push({ from: 15, to: 21 })
  expect(summary()).toMatchObject({ label: '2 linhas selecionadas', start: 1, end: 21, last: 4 })
})

it('conta os marcadores escolhidos e acompanha a linha ativa mesmo com cursor na última coluna', () => {
  const doc = parseDocument('Uma linha muito longa\n\nOutra\n\nÚltima')
  const firstEnd = doc.firstChild!.nodeSize - 1
  const end = doc.content.size - doc.lastChild!.nodeSize
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, firstEnd) })
  const picked = state.apply(setPickedLines(state.tr, [end, 0], true))
  expect(selectionSummary(picked)).toMatchObject({
    label: '2 linhas selecionadas', start: 1, end: doc.content.size - 1, last: firstEnd,
  })
})

it('não confunde células selecionadas com linhas de texto', () => {
  const doc = parseDocument('| A | B |\n|---|---|\n| C | D |')
  const cells: number[] = []
  doc.descendants((node, pos) => { if (node.type.spec.tableRole === 'cell') cells.push(pos) })
  const selection = CellSelection.create(doc, cells[0], cells[1])
  expect(selectionSummary(EditorState.create({ doc, selection }))).toBeUndefined()
})
