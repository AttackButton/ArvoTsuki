import { Editor } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { afterEach, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { ListEditing } from '../src/editor/lists'
import { setPickedLines } from '../src/editor/line-selection'
import { EditorShortcuts } from '../src/editor/shortcuts'
import { TABLE_LIMITS } from '../src/shared/table'
import { measureTablePaste, widthForClipboardTables } from '../src/editor/table-paste-width'
import { createMediaTransfer } from '../src/editor/media-transfer'

let editor: Editor
function open(content: string, notify?: (message: string) => void) {
  editor = new Editor({ extensions: [...editorExtensions(undefined, undefined, notify), ListEditing, EditorShortcuts], content })
}
afterEach(() => editor?.destroy())

function caret(text: string) {
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) editor.commands.setTextSelection(pos + 1)
  })
}
function key(key: string, shiftKey = false, altKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, altKey })
  return editor.view.someProp('handleKeyDown', handle => handle(editor.view, event))
}

it('mede o espaço para a tabela dentro de lista e célula em pixels lógicos, descontando os preenchimentos', () => {
  open('<ul><li><p>Antes</p><table><tr><td>A</td><td>B</td></tr></table></li></ul>')
  const { view } = editor
  const editorDom = view.dom
  const host = editorDom.parentElement!
  document.body.append(host)
  const list = editorDom.querySelector('ul')!
  const wrapper = editorDom.querySelector<HTMLElement>('.tableWrapper')!
  const table = wrapper.querySelector('table')!
  const cell = table.rows[0].cells[1]
  const size = (el: HTMLElement, value: number) => Object.defineProperty(el, 'clientWidth', { value })
  size(editorDom, 500)
  size(list, 460)
  list.style.paddingLeft = '40px'
  editorDom.style.setProperty('--table-wrapper-padding', '2px')
  size(wrapper, 420)
  wrapper.style.padding = '2px'
  size(cell, 96)
  cell.style.padding = '0 9px'
  Object.defineProperty(table, 'currentCSSZoom', { value: 2 })
  vi.spyOn(table, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 400, 50))
  vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(220, 0, 192, 50))
  caret('Antes')
  expect(measureTablePaste(view)).toEqual({ block: 416, grid: undefined })
  caret('B')
  const widths = measureTablePaste(view)
  expect(widths).toEqual({ block: 74, grid: 316 })
  const template = document.createElement('template')
  template.innerHTML = '<div>  <table><tr><td>x</td></tr></table> </div>'
  expect(widthForClipboardTables(template.content, widths)).toBe(316)
  template.content.prepend(document.createElement('p'))
  expect(widthForClipboardTables(template.content, widths)).toBe(74)
  template.content.firstElementChild!.setAttribute('data-pm-slice', '0 0 []')
  expect(widthForClipboardTables(template.content, widths)).toBeUndefined()
  host.remove()
})

it('ao criar ou colar como tabela conserva o recuo da linha e reduz só o deslocamento visual em uma nota estreita', () => {
  open('<p data-indent="8">Antes</p>')
  caret('Antes')
  const { view } = editor
  const host = view.dom.parentElement!
  document.body.append(host)
  Object.defineProperty(view.dom, 'clientWidth', { value: 300 })
  view.dom.style.setProperty('--folio-line-step', '40px')
  view.dom.style.setProperty('--table-wrapper-padding', '2px')
  expect(measureTablePaste(view).block).toBe(156)
  expect(editor.commands.insertTextTable([['A', 'B'], ['C', 'D']])).toBe(true)
  expect(view.dom.querySelector('table')?.dataset.tableIndent).toBe('8')
  expect(editor.commands.undo()).toBe(true)
  caret('Antes')
  expect(editor.commands.insertTable({ rows: 1, cols: 2 })).toBe(true)
  expect(view.dom.querySelector('table')?.dataset.tableIndent).toBe('8')
  host.remove()
})

it.each([
  { format: 'text/html', data: '<table><tr><td>A</td><td>B</td></tr></table>' },
  { format: 'text/markdown', data: '| A | B |\n| -- | -- |\n| C | D |' },
  { format: 'text/plain', data: 'A\tB\nC\tD' },
])('aplica o recuo à tabela colada via $format e mantém o nível estrutural da lista', async ({ format, data }) => {
  const media = createMediaTransfer({ importImage: vi.fn(), preferences: () => ({ includeImageSourceLink: false }), notify: vi.fn() })
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts, media.extension],
    content: '<ul><li><p data-indent="3">Título</p><p data-indent="2">Continuação</p></li></ul>' })
  const paste = async (line: string) => {
    caret(line)
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { types: [format], files: [], getData: (t: string) => t === format ? data : '' } })
    editor.view.dom.dispatchEvent(event)
    await media.flush()
    return editor.view.dom.querySelector('li table')
  }
  // An indented continuation owns its paragraph offset. A head moves its
  // whole list item and must not apply the same offset a second time.
  expect((await paste('Continuação'))?.getAttribute('data-table-indent')).toBe('2')
  expect(editor.commands.undo()).toBe(true)
  expect(await paste('Título')).toBeTruthy()
  expect(editor.view.dom.querySelector('li table')!.hasAttribute('data-table-indent')).toBe(false)
  expect(editor.view.dom.querySelector('li > p')?.getAttribute('data-indent')).toBe('3')
})

it('recusa a tabela vazia sobre um trecho sem alterar a seleção, a nota ou o histórico', () => {
  open('<p>Antes</p><p>Depois</p>')
  editor.commands.setTextSelection({ from: 3, to: 11 })
  const { doc, selection } = editor.state
  const options = { rows: 2, cols: 2, withHeaderRow: true }
  expect(editor.can().insertTable(options)).toBe(false)
  expect(editor.commands.insertTable(options)).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it.each([false, true])('bloqueia a tabela rápida com linhas escolhidas e cursor recolhido (marcadores: %s)', markers => {
  open('<p>Um</p><p>Dois</p><p>Três</p>')
  const { doc, tr } = editor.state
  editor.view.dispatch(setPickedLines(tr, [0, doc.child(0).nodeSize + doc.child(1).nodeSize], markers))
  const { selection } = editor.state
  expect(selection.empty).toBe(true)
  expect(editor.can().insertTable({ rows: 1, cols: 1 })).toBe(false)
  expect(editor.commands.insertTable({ rows: 1, cols: 1 })).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection).toBe(selection)
})

it('insere no meio do parágrafo e a navegação pelas células chega aos dois lados', () => {
  open('<p>antesdepois</p>')
  editor.commands.setTextSelection(6)
  expect(editor.commands.insertTable({ rows: 1, cols: 2 })).toBe(true)
  expect(editor.state.doc.firstChild?.textContent).toBe('antes')
  expect(editor.state.doc.lastChild?.textContent).toBe('depois')
  expect(editor.isActive('tableCell')).toBe(true)
  expect(editor.commands.insertTable({ rows: 1, cols: 1 })).toBe(false)
  expect(key('Tab', true)).toBe(true)
  expect(editor.state.selection.$head.parent.textContent).toBe('antes')
  expect(editor.state.selection.$head.parentOffset).toBe(5)
  const cell = editor.view.dom.querySelector('td')!
  editor.commands.setTextSelection(editor.view.posAtDOM(cell, 0) + 1)
  expect(key('Tab')).toBe(true)
  expect(editor.state.selection.$head.index(2)).toBe(1)
  const original = editor.state.doc
  expect(key('ArrowRight')).toBe(true)
  expect(editor.state.selection.$head.parent.textContent).toBe('depois')
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  expect(editor.state.doc).toBe(original)
  editor.commands.setTextSelection(editor.view.posAtDOM(cell, 0) + 1)
  expect(key('Enter', false, true)).toBe(true)
  expect(editor.state.doc.childCount).toBe(4)
  expect(editor.state.selection.$head.parent).toBe(editor.state.doc.child(2))
  expect(editor.state.selection.$head.parent.textContent).toBe('')
  expect(editor.state.doc.lastChild?.textContent).toBe('depois')
})

it('Backspace cruza a borda entre duas células sem retirar o texto de nenhuma delas', () => {
  open('<table><tr><td>A</td><td><p>B</p><p>C</p></td></tr></table><p>D</p>')
  const before = editor.state.doc
  for (const [text, previous] of [['D', 'C'], ['B', 'A']]) {
    caret(text)
    expect(key('Backspace')).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.state.selection.$head.parent.textContent).toBe(previous)
    expect(editor.state.selection.$head.parentOffset).toBe(1)
  }
})

it('aplica o limite também ao estender uma tabela existente por colagem', () => {
  const notice = vi.fn()
  open('<p>Texto</p>', notice)
  expect(editor.commands.insertTable({ rows: 1, cols: TABLE_LIMITS.columns + 1 })).toBe(false)
  expect(editor.commands.insertTable({ rows: 1, cols: TABLE_LIMITS.columns })).toBe(true)
  expect(editor.can().addColumnAfter()).toBe(false)
  const cells = editor.view.dom.querySelectorAll('td')
  editor.commands.setTextSelection(editor.view.posAtDOM(cells[cells.length - 1], 0) + 1)
  const before = editor.state.doc
  const { nodes } = editor.schema
  const cell = nodes.tableCell.createAndFill()!
  const pasted = new Slice(Fragment.from(nodes.table.create(null, nodes.tableRow.create(null, [cell, cell]))), 0, 0)
  expect(editor.view.someProp('handlePaste', handle => handle(editor.view, new Event('paste') as ClipboardEvent, pasted))).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(notice).toHaveBeenCalledOnce()
})
