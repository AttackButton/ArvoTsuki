import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { createDragMovement } from '../src/editor/drag-movement'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { ListEditing } from '../src/editor/lists'
import { selectedMedia } from '../src/editor/media-actions'
import { isMedia, toggleMediaSelection } from '../src/editor/media-range-selection'
import { moveHistory, recordMove } from '../src/editor/move-history'
import { moveLayout, objectTarget, selectedRange } from '../src/editor/move-layout'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runDocumentHistory, runEditorAction } from '../src/editor/shortcuts'

const photo = '![Foto](../assets/11111111-1111-1111-1111-111111111111.png)'
const pdf = (name: string) => '<figure data-notarium="document"><a href="../assets/22222222-2222-2222-2222-222222222222.pdf">' + name + '</a></figure>'
let editor: Editor
afterEach(() => editor?.destroy())

function open(...blocks: string[]) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown(['Antes', ...blocks, 'Depois'].join('\n\n')), editorProps: { handleScrollToSelection: () => true } })
  const positions: number[] = []
  editor.state.doc.descendants((node, pos) => { if (isMedia(node)) positions.push(pos) })
  return positions
}

function toggle(...positions: number[]) {
  for (const pos of positions) {
    const { selection, doc, tr } = editor.state
    const spans = selection instanceof DisjointTextSelection ? selection.spans :
      selection instanceof NodeSelection ? [{ from: selection.from, to: selection.to, wholeBlock: selection.node.isBlock }] : []
    editor.view.dispatch(tr.setSelection(toggleMediaSelection(NodeSelection.create(doc, pos), spans)))
  }
}
const names = () => selectedMedia(editor.state).map(({ node }) => node.attrs.alt ?? node.attrs.name)

it('mantém só os cartões selecionados ao arrastar além do fim e descer novamente pelo teclado', () => {
  toggle(...open(pdf('A'), pdf('B')).toReversed())
  const range = selectedRange(editor.view)!
  const drag = createDragMovement(editor, range.selection, true, { minRows: -1, maxRows: 5, extraRows: 4 })
  drag.plan(2, 0)
  const plan = drag.plan(4, 0)
  expect(plan.rows).toBe(4)
  recordMove(editor, range.selection, plan.transaction)
  for (const count of [3, 4]) {
    if (count === 4) expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
    const { doc, selection } = editor.state
    expect(doc.content.content.map(n => n.attrs.name ?? n.textContent))
      .toEqual(['Antes', 'Depois', ...Array(count).fill(''), 'A', 'B'])
    expect(selection.from).toBe(doc.content.size - 2)
    expect(selectedRange(editor.view)?.separated).toBe(false)
    expect(names()).toEqual(['A', 'B'])
  }
})

it('reconhece os cartões contíguos mesmo quando Ctrl produz um só intervalo', () => {
  const positions = open(pdf('A'), pdf('B'), pdf('C'))
  toggle(...positions.toReversed())
  expect(editor.state.selection.ranges).toHaveLength(1)
  expect(selectedRange(editor.view)).toMatchObject({ separated: false, label: 'Mover seleção' })
  for (const pos of positions)
    expect(objectTarget(editor.view, editor.view.nodeDOM(pos) as HTMLElement)).toBeUndefined()
  toggle(positions[1])
  expect(names()).toEqual(['A', 'C'])
  const skipped = selectedRange(editor.view)!
  expect(skipped.separated).toBe(true)
  expect(moveLayout(editor.view, skipped)).toBeUndefined()
  toggle(positions[1])
  expect(selectedRange(editor.view)?.separated).toBe(false)
})

it.each(['<p></p>', 'Texto', photo, pdf('Fora')])('uma linha não escolhida impede o arraste parcial · %s', gap => {
  const positions = open(photo, gap, pdf('A'))
  toggle(positions.at(-1)!, positions[0])
  const range = selectedRange(editor.view)!
  expect(range.separated).toBe(true)
  expect(range.media).toHaveLength(2)
  expect(moveLayout(editor.view, range)).toBeUndefined()
})

it('Ctrl não leva uma legenda fora da seleção junto com a imagem', () => {
  toggle(...open(photo + ' Legenda', pdf('A')))
  expect(selectedRange(editor.view)?.separated).toBe(true)
})

it('volta à posição original depois de dois arrastes do mesmo grupo de três objetos', () => {
  const [a, b, c] = open(pdf('A'), pdf('B'), photo, 'Um', 'Dois', 'Três', 'Quatro', 'Cinco')
  toggle(c, a, b)
  const before = editor.state
  for (const distance of [5, -2]) {
    const range = selectedRange(editor.view)!
    expect(range.separated).toBe(false)
    const plan = createDragMovement(editor, range.selection, true).plan(distance, 0)
    expect(plan.rows).toBe(distance)
    recordMove(editor, range.selection, plan.transaction)
    expect(names()).toEqual(['A', 'B', 'Foto'])
  }
  expect(editor.state.doc.child(4).attrs.name).toBe('A')
  const history = moveHistory(editor, editor.state.selection)!
  expect(history.count).toBe(2)
  history.restore()
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('arrasta imagem e PDF em ordem inversa de seleção, recua e desfaz uma vez', () => {
  const [a, b] = open(photo, pdf('A'))
  toggle(b, a)
  const before = editor.state
  expect(before.selection.ranges).toHaveLength(2)
  const range = selectedRange(editor.view)!
  expect(range.separated).toBe(false)
  const plan = createDragMovement(editor, range.selection, true).plan(1, 1)
  expect([plan.rows, plan.indent]).toEqual([1, 1])
  recordMove(editor, range.selection, plan.transaction)
  expect(names()).toEqual(['Foto', 'A'])
  expect(editor.state.doc.child(1).textContent).toBe('Depois')
  expect(selectedRange(editor.view)?.separated).toBe(false)
  expect(runDocumentHistory(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(runDocumentHistory(editor, 'redo')).toBe(true)
  expect(names()).toEqual(['Foto', 'A'])
})

it('Alt+↑ desloca cada linha escolhida uma vez sem capturar o intervalo', () => {
  toggle(...open(photo, 'Entre', pdf('A')))
  const before = editor.state
  runEditorAction(editor, 'moveLineUp')
  expect(editor.state.doc.content.content.map(n => n.firstChild?.attrs.alt ?? n.attrs.name ?? n.textContent))
    .toEqual(['Foto', 'Antes', 'A', 'Entre', 'Depois'])
  expect(names()).toEqual(['Foto', 'A'])
  expect(runDocumentHistory(editor, 'undo')).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('um leitor reaproveitado sem seleção perde o contorno da ocorrência antiga', () => {
  const [a, b] = open(pdf('A'), pdf('B'))
  toggle(a, b)
  const dom = editor.view.nodeDOM(a) as HTMLElement
  expect(dom.classList.contains('media-range-selected')).toBe(true)
  const { doc, tr } = editor.state
  tr.replaceWith(0, doc.content.size, [doc.child(0), doc.child(2), doc.child(3), doc.child(1)])
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)))
  expect(editor.view.nodeDOM(editor.state.doc.content.size - 1)).toBe(dom)
  expect(names()).toEqual([])
  expect(editor.view.dom.querySelectorAll('.media-range-selected,.ProseMirror-selectednode')).toHaveLength(0)
})
