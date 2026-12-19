import { Editor } from '@tiptap/core'
import { TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { tableExpandAt } from '../src/editor/table-expand'
import { pickAxis, selectedAxis, selectTableObject } from '../src/editor/table-ranges'
import { tableReference } from '../src/editor/table-structure'
import { TABLE_LIMITS } from '../src/shared/table'

const grid = '<table>' + '<tr><td>A</td><td>B</td><td>C</td></tr>'.repeat(3) + '</table>'
let editor: Editor
function open(content: string) {
  editor = new Editor({ extensions: editorExtensions(), content })
  return editor.view
}
afterEach(() => editor?.destroy())

it('o controle de outra tabela usa a primeira célula, move o foco e fica fora do documento', () => {
  const view = open(grid + '<p>Entre</p>' + grid)
  const firstTable = editor.state.doc.firstChild!
  const secondPos = firstTable.nodeSize + editor.state.doc.child(1).nodeSize
  editor.commands.setTextSelection(TableMap.get(firstTable).map[4] + 3)
  const wrappers = () => view.dom.querySelectorAll('.tableWrapper')
  expect(wrappers()[0].hasAttribute('data-table-active')).toBe(true)
  wrappers()[1].querySelector<HTMLButtonElement>('.table-expand-column')!.click()
  expect(tableReference(editor.state)).toEqual({ tablePos: secondPos, row: 0, column: 3 })
  expect(wrappers()[0].hasAttribute('data-table-active')).toBe(false)
  expect(wrappers()[1].hasAttribute('data-table-active')).toBe(true)
  expect(editor.state.doc.firstChild!.eq(firstTable)).toBe(true)
  expect(editor.getHTML()).not.toContain('button')
  expect(serializeMarkdown(editor.state.doc)).not.toContain('+')
})

it('conta as colunas das células mescladas e reabilita a expansão depois de desfazer', () => {
  const view = open('<table><tr><td colspan="' + (TABLE_LIMITS.columns - 1) + '">A</td></tr></table>')
  const column = view.dom.querySelector<HTMLButtonElement>('.table-expand-column')!
  const row = view.dom.querySelector<HTMLButtonElement>('.table-expand-row')!
  expect(column.disabled).toBe(false)
  column.click()
  expect(column.disabled).toBe(true)
  expect(row.disabled).toBe(false)
  const limit = editor.state.doc
  column.click()
  expect(editor.state.doc).toBe(limit)
  editor.commands.undo()
  expect(column.disabled).toBe(false)
})

it('Shift insere depois de toda a célula mesclada e desfazer preserva a mesclagem', () => {
  const view = open('<table><tr><td colspan="2" rowspan="2">A</td><td>B</td></tr>' +
    '<tr><td>C</td></tr><tr><td>D</td><td>E</td><td>F</td></tr></table>')
  const original = view.state.doc
  editor.commands.setTextSelection(TableMap.get(original.firstChild!).map[0] + 3)
  for (const axis of ['row', 'column'] as const) {
    const button = view.dom.querySelector<HTMLButtonElement>('.table-expand-' + axis)!
    button.dispatchEvent(new MouseEvent('click', { shiftKey: true }))
    expect(tableReference(view.state)).toEqual({ tablePos: 0, row: 0, column: 0, [axis]: 2 })
    expect(view.state.doc.firstChild!.firstChild!.firstChild!.attrs).toMatchObject({ colspan: 2, rowspan: 2 })
    editor.commands.undo()
    expect(view.state.doc.eq(original)).toBe(true)
  }
})

it('o menu diferencia texto selecionado em uma célula de uma seleção de linhas e descarta uma ação antiga', () => {
  const view = open(grid)
  const start = TableMap.get(view.state.doc.firstChild!).map[4] + 3
  editor.commands.setTextSelection({ from: start, to: start + 1 })
  const glyph = view.dom.querySelector('.table-expand-row span')!
  const menu = tableExpandAt(glyph)!
  expect(menu.hasCursor).toBe(true)
  pickAxis(view, { tablePos: 0, row: 1, column: 1 }, 'row', [0, 1])
  const original = view.state.doc
  menu.insert('after')
  expect(view.state.doc).toBe(original)
  const updated = tableExpandAt(glyph)!
  expect(updated.hasCursor).toBe(false)
  updated.insert('before')
  expect(tableReference(view.state)?.row).toBe(3)
})

it('a seleção para arraste distingue o eixo intercalado do contorno e sobrevive à mudança de altura', () => {
  const view = open(grid)
  const ref = { tablePos: 0, row: 1, column: 1 }
  pickAxis(view, ref, 'row', [0, 2])
  expect(selectedAxis(editor.state, 0, 'row')).toEqual([0, 2])
  expect(selectedAxis(editor.state, 0, 'column')).toBeUndefined()
  view.dispatch(editor.state.tr.setNodeAttribute(1, 'rowHeight', 62))
  expect(selectedAxis(editor.state, 0, 'row')).toEqual([0, 2])
  expect(view.dom.querySelectorAll('.selectedCell')).toHaveLength(6)
  selectTableObject(view, 0)
  expect(selectedAxis(editor.state, 0, 'row')).toEqual([0, 1, 2])
  expect(selectedAxis(editor.state, 0, 'column')).toEqual([0, 1, 2])
  view.dom.querySelector<HTMLButtonElement>('.table-expand-row')!.click()
  expect(tableReference(editor.state)).toEqual({ ...ref, row: 3, column: 0 })
  expect(selectedAxis(editor.state, 0, 'row')).toBeUndefined()
})
