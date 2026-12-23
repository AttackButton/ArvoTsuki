import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { createDragMovement } from '../src/editor/drag-movement'
import { lineDepth, MAX_INDENT_LEVEL } from '../src/editor/list-depth'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runDocumentHistory, runEditorAction } from '../src/editor/shortcuts'
import type { OutlineGesture } from '../src/editor/outline-movement'

let editor: Editor
const photo = '<img src="../assets/11111111-1111-1111-1111-111111111111.png" alt="Mapa" width="180">'
const card = '<figure data-notarium="media" data-loop="false"><a href="https://example.org/aula.webm">Aula</a></figure>'
const table = '<table data-table-indent="2"><tr><td data-colwidth="150">A</td><td>B</td></tr></table>'
function open(content: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content, editorProps: { handleScrollToSelection: () => true } })
}
afterEach(() => editor.destroy())
function pos(name: string) {
  let at = -1
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === name || node.isText && node.text === name) at = position
  })
  expect(at).toBeGreaterThanOrEqual(0)
  return at
}
const pick = (name: string) => NodeSelection.create(editor.state.doc, pos(name))

it('atravessa as linhas reais em um salto e cria só a distância restante ao soltar a imagem', () => {
  open('<p>Legenda ' + photo + '</p>' + '<p>Texto</p>'.repeat(7) + '<p></p>')
  const source = pick('image')
  const before = editor.state.doc
  const drag = createDragMovement(editor, source, true, { minRows: 0, maxRows: 13, extraRows: 5 })
  for (const [requested, distance, added] of [[50, 13, 5], [8, 8, 0], [10, 10, 2], [11, 11, 3], [1, 1, 0]]) {
    const { transaction, rows } = drag.plan(requested, 0)
    expect(rows).toBe(distance)
    expect(transaction.doc.childCount).toBe(before.childCount + added)
    expect(transaction.doc.child(rows)).toBe(before.firstChild)
    expect((transaction.selection as NodeSelection).node).toBe(source.node)
    expect(editor.state.doc).toBe(before)
  }
  const { transaction } = drag.plan(11, 2)
  editor.view.dispatch(transaction)
  expect(editor.state.doc.lastChild!.attrs.indent).toBe(2)
  expect(editor.state.doc.lastChild!.lastChild).toBe(source.node)
  expect(runDocumentHistory(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('preserva o número ao abrir espaço antes do último item e mantém o subitem no mesmo ramo', () => {
  open('<ol start="7"><li><p>A</p></li><li><p>B</p><ul><li><p>C</p></li></ul></li></ol>')
  const before = editor.state.doc
  editor.commands.setTextSelection(pos('B'))
  expect(runEditorAction(editor, 'moveLineDown')).toBe(true)
  const { doc, selection } = editor.state
  expect(doc.childCount).toBe(3)
  expect(doc.firstChild!.attrs.start).toBe(7)
  expect(doc.child(1).eq(editor.schema.nodes.paragraph.create())).toBe(true)
  expect(doc.lastChild!.attrs.start).toBe(8)
  expect(doc.lastChild!.firstChild!.eq(before.firstChild!.lastChild!)).toBe(true)
  expect(selection.$from.parent.textContent).toBe('B')
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
  expect(runDocumentHistory(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('abre espaço para uma mídia no fim de um item sem deslocar sua legenda ou criar marcadores', () => {
  open('<ul><li><p>Legenda</p>' + card + '</li></ul>')
  const source = pick('mediaFile')
  const drag = createDragMovement(editor, source, true, { minRows: -1, maxRows: 3, extraRows: 3 })
  const { transaction, rows } = drag.plan(2, 0)
  expect(rows).toBe(2)
  const item = transaction.doc.firstChild!.firstChild!
  expect(item.content.content.map(child => child.type.name)).toEqual(['paragraph', 'paragraph', 'paragraph', 'mediaFile'])
  expect(item.firstChild!.textContent).toBe('Legenda')
  expect(item.lastChild).toBe(source.node)
  expect(parseDocument(serializeMarkdown(transaction.doc), editor.schema).eq(transaction.doc)).toBe(true)
})

it('prevê sem emitir transações e confirma um arraste diagonal em uma única ação de histórico', () => {
  open('<p>Antes</p>' + card + '<p>Depois</p><p>Fim</p>')
  const before = editor.state
  const source = pick('mediaFile')
  const events = vi.fn()
  editor.on('transaction', events)
  const drag = createDragMovement(editor, source, true)
  expect(drag.plan(-500, -1)).toMatchObject({ rows: -1, indent: 0 })
  expect(drag.plan(0, 0).transaction.docChanged).toBe(false)
  const { transaction, rows, indent } = drag.plan(5, 2)
  expect([rows, indent]).toEqual([2, 2])
  expect(editor.state).toBe(before)
  expect(events).not.toHaveBeenCalled()
  editor.view.dispatch(transaction)
  const moved = editor.state
  expect(moved.doc.lastChild!.attrs.itemIndent).toBe(2)
  expect(moved.doc.lastChild!.lastChild).toBe(source.node)
  expect((moved.selection as NodeSelection).node).toBe(source.node)
  expect(drag.plan(-1, 0).transaction.docChanged).toBe(false)
  expect(runDocumentHistory(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(runDocumentHistory(editor, 'redo')).toBe(true)
  expect(editor.state.doc.eq(moved.doc)).toBe(true)
  expect(editor.state.selection.eq(moved.selection)).toBe(true)
})

it('a imagem viaja com o texto da mesma linha, preserva a largura e respeita o limite do recuo', () => {
  open('<p>Antes</p><p>Aqui ' + photo + ' legenda</p><p>Fim</p>')
  const source = pick('image')
  const drag = createDragMovement(editor, source, true)
  const { transaction, rows, indent } = drag.plan(-3, 200)
  expect([rows, indent]).toEqual([-1, MAX_INDENT_LEVEL])
  expect(transaction.doc.firstChild!.textContent).toBe('Aqui  legenda')
  expect(transaction.doc.firstChild!.child(1)).toBe(source.node)
  expect(transaction.doc.firstChild!.attrs.indent).toBe(MAX_INDENT_LEVEL)
  expect(drag.plan(0, -1).transaction.docChanged).toBe(false)
})

it.each([true, false])('arrastar a primeira imagem preserva as linhas seguintes e seus recuos (mover subitens %s)', include => {
  const photos = ['A', 'B', 'C', 'D', 'E', 'F'].map(name =>
    (name === 'C' ? '<p data-indent="3">' : '<p>') + photo.replace('Mapa', name) + '</p>')
  open('<p>Antes</p><div data-notarium="unmarked-item">' + photos.join('') + '</div><p>Fim</p>')
  const source = NodeSelection.create(editor.state.doc, editor.state.doc.firstChild!.nodeSize + 2)
  const drag = createDragMovement(editor, source, include)
  for (const [distance, steps] of [[0, 2], [1, 0], [5, 1], [-1, 1], [2, 0], [0, 1]]) {
    const { transaction, rows, indent } = drag.plan(distance, steps)
    expect([rows, indent]).toEqual([distance, steps])
    const { doc, selection } = transaction
    expect(selection).toBeInstanceOf(NodeSelection)
    expect((selection as NodeSelection).node).toBe(source.node)
    const order: string[] = []
    doc.descendants((node, pos) => {
      if (node.type.name !== 'paragraph') return
      const name = node.firstChild?.attrs.alt ?? node.textContent
      order.push(name)
      expect(lineDepth(doc.resolve(pos), node)).toBe(name === 'C' ? 3 : name === 'A' ? steps : 0)
    })
    const expected = ['Antes', 'B', 'C', 'D', 'E', 'F', 'Fim']
    expected.splice(1 + distance, 0, 'A')
    expect(order).toEqual(expected)
    expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
  }
})

it('mede o ramo irmão como duas linhas, em ambos os sentidos', () => {
  open('<ul><li><p>Raiz</p><ul><li><p>Filha</p></li></ul></li>' +
    '<li><p>Outra</p><ul><li><p>Mais</p></li></ul></li></ul>')
  for (const [label, direction] of [['Raiz', 1], ['Outra', -1]] as const) {
    const selection = TextSelection.create(editor.state.doc, pos(label))
    const drag = createDragMovement(editor, selection, true)
    for (const distance of [1, 2, 20, 1]) {
      const { transaction, rows } = drag.plan(direction * distance, 0)
      expect(rows).toBe(2 * direction)
      expect(transaction.doc.textContent).toBe('OutraMaisRaizFilha')
    }
  }
})

it('para no último ponto permitido antes de um ramo inteiro que ultrapassaria o limite', () => {
  open('<ul><li><p>Origem</p><ul><li><p>Subitem</p></li></ul></li><li><p>Livre</p></li>' +
    '<li><p>Raiz</p><ul><li><p>Filha</p></li></ul></li></ul>')
  const selection = TextSelection.create(editor.state.doc, pos('Origem'))
  const drag = createDragMovement(editor, selection, true, { minRows: 0, maxRows: 2 })
  const { transaction, rows } = drag.plan(20, 0)
  expect(rows).toBe(1)
  expect(transaction.doc.textContent).toBe('LivreOrigemSubitemRaizFilha')
})

it('preserva o sentido da seleção de texto e não adota descendentes novos durante o trajeto', () => {
  open('<p>Início</p><ol start="4"><li><p>Um</p></li><li><p>Dois</p></li></ol>' +
    '<p>Vizinhança</p><p data-indent="2">Filho</p><p>Fim</p>')
  const range = TextSelection.create(editor.state.doc, pos('Dois') + 2, pos('Um') + 1)
  editor.view.dispatch(editor.state.tr.setSelection(range))
  const drag = createDragMovement(editor, range, true)
  drag.plan(1, 1)
  drag.plan(-1, 0)
  const result = drag.plan(2, 1)
  expect(result.transaction.selection.head).toBeLessThan(result.transaction.selection.anchor)
  const gesture: OutlineGesture = {}
  for (const action of ['moveLineDown', 'moveLineDown', 'indent'] as const)
    runEditorAction(editor, action, {}, gesture)
  expect(result.transaction.doc.eq(editor.state.doc)).toBe(true)
  expect(result.transaction.selection.eq(editor.state.selection)).toBe(true)
})

it('mantém a estrutura da tabela, respeita as bordas e ignora uma seleção parcial da grade', () => {
  open('<p>Início</p>' + table + '<p>Fim</p>')
  const node = pick('table')
  const { map } = TableMap.get(node.node)
  const left = node.from + 1 + map[0]
  const right = node.from + 1 + map[1]
  for (const selection of [node, CellSelection.create(editor.state.doc, right, left)]) {
    const drag = createDragMovement(editor, selection, true)
    const { transaction, rows, indent } = drag.plan(10, -6)
    expect([rows, indent]).toEqual([1, -2])
    expect(transaction.doc.lastChild!.content.eq(node.node.content)).toBe(true)
    expect(transaction.doc.lastChild!.attrs.tableIndent).toBe(0)
    expect(transaction.selection.constructor).toBe(selection.constructor)
  }
  const partial = CellSelection.create(editor.state.doc, left)
  expect(createDragMovement(editor, partial, true).plan(-1, 1).transaction.docChanged).toBe(false)
})

it('move uma linha por centenas de itens sem emitir edições intermediárias ou alterar o início da numeração', () => {
  open('<ol start="12">' + Array.from({ length: 500 }, (_, i) => '<li><p>A' + i + '</p></li>').join('') + '</ol>')
  const drag = createDragMovement(editor, TextSelection.create(editor.state.doc, pos('A0')), true)
  const { transaction, rows } = drag.plan(486, 0)
  expect(rows).toBe(486)
  expect(transaction.steps).toHaveLength(1)
  expect(transaction.doc.firstChild!.attrs.start).toBe(12)
  expect(transaction.doc.firstChild!.child(486).textContent).toBe('A0')
  expect(transaction.selection.$from.parent.textContent).toBe('A0')
  expect(drag.plan(4999, 0).rows).toBe(499)
  expect(drag.plan(4, 0).transaction.doc.firstChild!.child(4).textContent).toBe('A0')
})

it.each([-1, 1] as const)('saltos longos e recuos preservam a seleção e reproduzem os comandos de teclado na direção %s', direction => {
  open(Array.from({ length: 30 }, (_, i) => '<p>Texto ' + i + '</p>').join(''))
  const selection = TextSelection.create(editor.state.doc, pos('Texto 15') + 4, pos('Texto 14') + 2)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const result = createDragMovement(editor, selection, true).plan(direction * 9, 2)
  const gesture = {}
  for (let i = 0; i < 9; i++) runEditorAction(editor, direction > 0 ? 'moveLineDown' : 'moveLineUp', {}, gesture)
  for (let i = 0; i < 2; i++) runEditorAction(editor, 'indent', {}, gesture)
  expect(result.transaction.doc.eq(editor.state.doc)).toBe(true)
  expect(result.transaction.selection.eq(editor.state.selection)).toBe(true)
})

it('bloqueia a saída de uma célula, mas permite mover a imagem dentro da célula', () => {
  open('<p>Antes</p><table><tr><td><p>Topo</p><p>' + photo + '</p><p>Fundo</p></td><td>Outra célula</td></tr></table><p>Depois</p>')
  const drag = createDragMovement(editor, pick('image'), true)
  for (const direction of [-1, 1]) {
    const { transaction, rows } = drag.plan(direction * 8, 0)
    expect(rows).toBe(direction)
    expect(transaction.selection.$from.node(-1).type.name).toBe('tableCell')
    expect(transaction.doc.textContent).toBe('AntesTopoFundoOutra célulaDepois')
  }
})
