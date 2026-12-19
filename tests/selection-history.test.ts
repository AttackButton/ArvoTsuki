import { Editor, type Content } from '@tiptap/core'
import { redoDepth, undoDepth } from '@tiptap/pm/history'
import { afterEach, expect, it, vi } from 'vitest'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { clearNoteSelection, hasPickedMarkers, pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { lastMediaPick, MediaRangeSelection } from '../src/editor/media-range-selection'
import { editorExtensions } from '../src/editor/schema'
import { bookmarkPageCursor, restorePageCursor } from '../src/editor/selection-history'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { pickAxis, selectedAxis, selectTableObject, tablePick } from '../src/editor/table-ranges'
import { TableGroupSelection } from '../src/editor/table-group-selection'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content: Content = '<p>Alfa Beta Gama</p>') {
  editor = new Editor({
    extensions: [...editorExtensions(), EditorShortcuts.configure({ bindings: { undo: 'Ctrl+q', redo: 'Ctrl+j' } })],
    content,
    editorProps: { handleScrollToSelection: () => true },
  })
  return editor.view
}

function reopen() {
  const cursor = bookmarkPageCursor(editor.state)
  const json = editor.getJSON()
  editor.destroy()
  const view = open(json)
  view.dispatch(restorePageCursor(view.state.tr, cursor))
  return view
}

it('reabre a seleção ativa sem adicionar uma etapa ao histórico e permite limpá-la com Esc', () => {
  const view = open()
  const original = DisjointTextSelection.create(view.state.doc, [{ from: 1, to: 5 }, { from: 11, to: 15 }], 1, false)
  view.dispatch(view.state.tr.setSelection(original))
  const next = reopen()
  expect(next.state.selection.toJSON()).toEqual(original.toJSON())
  expect(next.state.selection.$anchor.doc).toBe(next.state.doc)
  expect(editor.can().undo()).toBe(false)
  expect(editor.can().redo()).toBe(false)
  clearNoteSelection(next)
  expect(next.state.selection.empty).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(next.state.selection.toJSON()).toEqual(original.toJSON())
})

it('recupera trechos descontínuos pelos atalhos personalizados sem criar uma edição', () => {
  const view = open()
  const update = vi.fn()
  editor.on('update', update)
  const original = DisjointTextSelection.create(view.state.doc, [{ from: 1, to: 5 }, { from: 11, to: 15 }], 1, false)
  view.dispatch(view.state.tr.setSelection(original))
  const press = (key: string) => view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
  clearNoteSelection(view)
  press('z')
  expect(view.state.selection.empty).toBe(true)
  press('q')
  expect(view.state.selection.eq(original)).toBe(true)
  press('j')
  expect(view.state.selection.empty).toBe(true)
  expect(editor.can().undo()).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.selection.eq(original)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(view.state.selection.empty).toBe(true)
  expect(update).not.toHaveBeenCalled()
  expect([undoDepth(view.state), redoDepth(view.state)]).toEqual([0, 0])
})

it('mantém a edição anterior disponível e não descarta uma edição que ainda pode ser refeita', () => {
  const view = open()
  editor.commands.insertContent('X')
  editor.commands.setTextSelection({ from: 2, to: 6 })
  const original = editor.state.selection
  clearNoteSelection(view)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.selection.eq(original)).toBe(true)
  expect(undoDepth(editor.state)).toBe(1)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.getText()).toBe('Alfa Beta Gama')
  editor.commands.setTextSelection({ from: 1, to: 5 })
  clearNoteSelection(view)
  expect(redoDepth(editor.state)).toBe(1)
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(editor.getText()).toBe('XAlfa Beta Gama')
  expect(editor.state.selection.eq(original)).toBe(true)
  expect(editor.can().redo()).toBe(false)
})

it('separa a digitação antes e depois de Esc até em posições consecutivas', () => {
  const view = open()
  editor.commands.insertContent('X')
  editor.commands.setTextSelection({ from: 1, to: 2 })
  clearNoteSelection(view)
  editor.commands.insertContent('Y')
  expect(editor.getText()).toBe('XYAlfa Beta Gama')
  editor.commands.undo()
  expect(editor.getText()).toBe('XAlfa Beta Gama')
  expect(editor.state.selection.empty).toBe(true)
  editor.commands.undo()
  expect(editor.getText()).toBe('Alfa Beta Gama')
})

it('aceita desfazer e refazer nativos e preserva a memória durante o clique comum', () => {
  const view = open()
  editor.commands.setTextSelection({ from: 6, to: 10 })
  const original = editor.state.selection
  clearNoteSelection(view)
  const input = (inputType: string) => view.dom.dispatchEvent(new InputEvent('beforeinput', { inputType, cancelable: true }))
  input('historyUndo')
  expect(editor.state.selection.eq(original)).toBe(true)
  input('historyRedo')
  expect(editor.state.selection.empty).toBe(true)
  view.dom.dispatchEvent(new MouseEvent('pointerdown', { button: 0 }))
  expect(editor.can().undo()).toBe(true)
  editor.commands.setTextSelection(3)
  input('historyUndo')
  expect(editor.state.selection.eq(original)).toBe(true)
  input('historyRedo')
  expect(editor.state.selection.head).toBe(3)
  editor.commands.setTextSelection({ from: 6, to: 10 })
  clearNoteSelection(view, false)
  expect(editor.can().undo()).toBe(false)
})

it('descarta a recuperação ao mudar a formatação de digitação, mesmo sem mudar o documento', () => {
  const view = open()
  editor.commands.setTextSelection({ from: 1, to: 5 })
  clearNoteSelection(view)
  editor.commands.setTextSelection(7)
  expect(editor.can().undo()).toBe(true)
  editor.commands.toggleBold()
  expect(editor.can().undo()).toBe(false)
})

it('reabre no novo ponto de escrita e recupera as linhas marcadas, inclusive após refazer', () => {
  const view = open('<ol><li>Um</li><li>Dois</li><li>Três</li></ol><p>Fim</p>')
  const picks = [0, 2].map(i => view.posAtDOM(view.dom.querySelectorAll('li p')[i], 0) - 1)
  view.dispatch(setPickedLines(view.state.tr, picks, true))
  clearNoteSelection(view)
  const end = view.state.doc.content.size - 1
  editor.commands.setTextSelection(end)
  const second = reopen()
  expect(second.state.selection.head).toBe(end)
  expect(editor.commands.undo()).toBe(true)
  expect(pickedLinePositions(second.state)).toEqual(picks)
  expect(hasPickedMarkers(second.state)).toBe(true)
  const third = reopen()
  expect(pickedLinePositions(third.state)).toEqual(picks)
  expect(editor.commands.redo()).toBe(true)
  expect(pickedLinePositions(third.state)).toEqual([])
  expect(third.state.selection.head).toBe(end)
})

it('reconstrói as colunas alternadas no esquema da nota reaberta', () => {
  const view = open('<table><tr><td>A</td><td>B</td><td>C</td></tr></table><p>Fim</p>')
  pickAxis(view, { tablePos: 0, row: 0, column: 0 }, 'column', [0, 2])
  clearNoteSelection(view)
  editor.commands.setTextSelection(view.state.doc.content.size - 1)
  const next = reopen()
  expect(editor.commands.undo()).toBe(true)
  expect(selectedAxis(next.state, 0, 'column')).toEqual([0, 2])
  expect(editor.commands.redo()).toBe(true)
  expect(next.state.selection.$head.parent.textContent).toBe('Fim')
})

const grid = '<table><tr><td>A</td><td>B</td><td>C</td></tr><tr><td>D</td><td>E</td><td>F</td></tr></table>'
const first = { tablePos: 0, row: 0, column: 0 }

it('desfaz a seleção mista por etapa mesmo com a mesma âncora e restaura as duas pilhas na aba', () => {
  const view = open(grid)
  const original = editor.state.selection.head
  const changed = vi.fn()
  editor.on('update', changed)
  pickAxis(view, first, 'row', [0])
  const row = view.state.selection
  pickAxis(view, first, 'column', [0], [0])
  pickAxis(view, first, 'column', [0, 2], [0])
  expect(view.state.selection.eq(row)).toBe(true)
  expect([undoDepth(view.state), redoDepth(view.state)]).toEqual([0, 0])
  const press = (key: string) => view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
  press('q')
  expect(selectedAxis(view.state, 0, 'column')).toEqual([0])
  expect(changed).not.toHaveBeenCalled()
  const next = reopen()
  expect(editor.can().redo()).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(selectedAxis(next.state, 0, 'column')).toEqual([0, 2])
  clearNoteSelection(next)
  for (const columns of [[0, 2], [0], undefined]) {
    expect(editor.commands.undo()).toBe(true)
    expect(selectedAxis(next.state, 0, 'row')).toEqual([0])
    expect(selectedAxis(next.state, 0, 'column')).toEqual(columns)
  }
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.selection.head).toBe(original)
  expect(editor.can().undo()).toBe(false)
  const input = (inputType: string) => next.dom.dispatchEvent(new InputEvent('beforeinput', { inputType, cancelable: true }))
  input('historyRedo')
  expect(selectedAxis(next.state, 0, 'row')).toEqual([0])
  pickAxis(next, first, 'row', [1])
  expect(editor.can().redo()).toBe(false)
  expect(undoDepth(next.state)).toBe(0)
})

it('preserva a ordem em um grupo de tabelas e volta à tabela inteira sem selecionar o texto entre elas', () => {
  const view = open(grid + '<p>Texto</p>' + grid + grid)
  const { doc } = view.state
  const last = doc.content.size - doc.lastChild!.nodeSize
  const second = last - doc.child(2).nodeSize
  selectTableObject(view, last)
  selectTableObject(view, 0, true)
  selectTableObject(view, second, true)
  selectTableObject(view, 0, true)
  for (const positions of [[last, 0, second], [last, 0]]) {
    expect(editor.commands.undo()).toBe(true)
    expect((view.state.selection as TableGroupSelection).positions).toEqual(positions)
  }
  expect(editor.commands.undo()).toBe(true)
  expect(tablePick.getState(view.state)).toEqual({ axis: 'table', tablePos: last })
  expect(editor.commands.redo()).toBe(true)
  expect((view.state.selection as TableGroupSelection).positions).toEqual([last, 0])
  expect(view.state.doc).toBe(doc)
})

it('um gesto intermediário ou repetido não acrescenta passos e a edição anterior continua disponível', () => {
  const view = open(grid)
  editor.commands.insertContent('X')
  const { doc, selection } = view.state
  const drag = {}
  for (const ids of [[0], [0, 1], [0, 1, 2], [0, 1]]) pickAxis(view, first, 'column', ids, [], drag)
  pickAxis(view, first, 'column', [0, 1])
  expect(undoDepth(view.state)).toBe(1)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(view.state.doc).toBe(doc)
  expect(view.state.selection.eq(selection)).toBe(true)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.textContent).toBe('ABCDEF')
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.can().redo()).toBe(false)
})

it('reabre uma nota só de vídeos sem ativar o primeiro cartão e lembra o último escolhido', () => {
  const card = '<figure data-notarium="media"><a href="https://example.org/a.webm">Trecho</a></figure>'
  const view = open(card.repeat(3))
  view.dispatch(view.state.tr.setSelection(MediaRangeSelection.create(view.state.doc, 0, 3)).setMeta(lastMediaPick, 1))
  const active = reopen()
  expect(active.state.selection).toBeInstanceOf(MediaRangeSelection)
  expect(lastMediaPick.getState(active.state)).toBe(1)
  clearNoteSelection(active)
  const next = reopen()
  expect(next.state.selection.empty).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(next.state.selection).toBeInstanceOf(MediaRangeSelection)
  expect(lastMediaPick.getState(next.state)).toBe(1)
  expect(editor.commands.redo()).toBe(true)
  expect(next.state.selection.empty).toBe(true)
})
