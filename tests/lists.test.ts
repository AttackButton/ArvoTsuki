import { afterEach, describe, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { MediaRangeSelection } from '../src/editor/media-range-selection'
import { applyListFormat, applyMarkerStyle, changeIndent, cycleTaskState, hasTaskAtSelection, ListEditing, listKindAtSelection, moveLine, removeLineMarkers, selectedMarkerStyle } from '../src/editor/lists'
import type { OutlineGesture } from '../src/editor/outline-movement'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { encodeListFormat, LEGAL_LIST_FORMAT } from '../src/shared/list-format'
import { lineDepth, MAX_INDENT_LEVEL, outlineDepthBounds } from '../src/editor/list-depth'
import { decodeMarkerGutter } from '../src/editor/marker-gutter'
import { setPickedLines } from '../src/editor/line-selection'
import {
  EditorShortcuts,
  keyboardAction,
  runEditorAction,
  type ShortcutOptions,
} from '../src/editor/shortcuts'
import { editorExtensions } from '../src/editor/schema'
import { beginOutlinePaste, pending } from '../src/editor/pending-list'

const p = (value = ''): JSONContent =>
  value ? { type: 'paragraph', content: [{ type: 'text', text: value }] } : { type: 'paragraph' }
const item = (text: string, ...sub: JSONContent[]): JSONContent => ({
  type: 'listItem',
  content: [p(text), ...sub],
})
const numbered = (...items: JSONContent[]): JSONContent => ({ type: 'orderedList', content: items })
const bullets = (...items: JSONContent[]): JSONContent => ({ type: 'bulletList', content: items })

let editor: Editor
function open(...content: JSONContent[]) {
  openWithShortcuts({}, ...content)
}
function openWithShortcuts(shortcuts: ShortcutOptions & { autoRenumberFollowing?: () => boolean }, ...content: JSONContent[]) {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions(), ListEditing.configure({ includeListDescendants: shortcuts.includeListDescendants,
      autoRenumberFollowing: shortcuts.autoRenumberFollowing }),
      EditorShortcuts.configure(shortcuts)],
    content: { type: 'doc', content },
  })
}
afterEach(() => editor?.destroy())

function caret(text: string, offset = 0) {
  let anchor = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text && anchor === -1) anchor = pos + 1 + offset
  })
  if (anchor === -1) throw new Error('Texto ausente: ' + text)
  editor.commands.setTextSelection(anchor)
}
function checkCaret(text: string, offset: number) {
  const pos = editor.state.selection.$from
  expect([pos.parent.textContent, pos.parentOffset]).toEqual([text, offset])
}
function keys(key: string, modifiers: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}
const ctrl = (key: string) => keys(key, { ctrlKey: true })
function nodes(): JSONContent[] {
  return (editor.getJSON() as JSONContent).content!
}
function itemText(el: JSONContent) {
  return el.content!.map((item) => item.content![0].content?.[0]?.text ?? '')
}
function textColumns() {
  const rows: [string, number][] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) rows.push([node.textContent, lineDepth(editor.state.doc.resolve(pos), node)])
  })
  return rows
}

describe('atalhos e listas semânticas', () => {
  it('Ctrl+setas percorre o topo dos ramos, pulando linhas vazias, sublistas e recuos visuais', () => {
    open(p('Primeiro'), { ...p('Recuado'), attrs: { indent: 1 } }, p('  '),
      numbered(item('Pai', bullets(item('Filho', numbered(item('Neto'))))), item('Irmão')), p(), p('Último'))
    const doc = editor.state.doc
    caret('Neto', 2)
    expect(ctrl('ArrowUp')).toBe(true)
    checkCaret('Pai', 0)
    for (const text of ['Irmão', 'Último', 'Último']) {
      expect(ctrl('ArrowDown')).toBe(true)
      checkCaret(text, 0)
    }
    for (const text of ['Irmão', 'Pai', 'Primeiro', 'Primeiro']) {
      ctrl('ArrowUp')
      checkCaret(text, 0)
    }
    expect(editor.state.doc).toBe(doc)
  })
  it('Ctrl+setas não abre seções recolhidas nem entra em células', () => {
    open(...parseMarkdown('# Título\n\nTexto oculto\n\n# Outro\n\n<table><tr><td>A</td></tr></table>\n\nFim').content!)
    restoreHeadingFolds(editor.view, [0])
    caret('Título')
    ctrl('ArrowDown')
    checkCaret('Outro', 0)
    ctrl('ArrowDown')
    checkCaret('Fim', 0)
    caret('A')
    ctrl('ArrowUp')
    checkCaret('Outro', 0)
    ctrl('ArrowUp')
    checkCaret('Título', 0)
    expect(readHeadingFolds(editor.state)).toEqual([0])
  })
  it.each([numbered, bullets])('percorre os três estados sem alterar o marcador, texto, filhos ou caret', list => {
    open(list(item('Primeira'), item('Segunda', bullets(item('Filha')))))
    if (list === bullets) editor.view.dom.dataset.taskMarkerReplacement = 'none'
    caret('Segunda', 3)
    const initial = editor.state.doc
    const snapshots = [initial]
    for (const checked of [false, true, null]) {
      expect(cycleTaskState(editor)).toBe(true)
      const current = editor.state.doc
      expect(current.firstChild!.sameMarkup(initial.firstChild!)).toBe(true)
      expect(current.firstChild!.firstChild!.eq(initial.firstChild!.firstChild!)).toBe(true)
      expect(current.firstChild!.lastChild!.attrs.taskChecked).toBe(checked)
      expect(current.firstChild!.lastChild!.content.eq(initial.firstChild!.lastChild!.content)).toBe(true)
      checkCaret('Segunda', 3)
      snapshots.push(current)
    }
    for (const previous of snapshots.slice(0, 3).reverse()) {
      expect(runEditorAction(editor, 'undo')).toBe(true)
      expect(editor.state.doc.eq(previous)).toBe(true)
      checkCaret('Segunda', 3)
    }
  })

  it.each(['bullets', 'all'])('em %s a caixa substitui o bullet e o terceiro acionamento deixa a linha sem marcador', mode => {
    open(bullets(...[item('Antes'), item('Alvo', numbered(item('Filha'))), item('Depois')]
      .map(row => ({ ...row, attrs: { itemIndent: 2 } }))))
    editor.view.dom.dataset.taskMarkerReplacement = mode
    caret('Alvo', 2)
    const original = editor.state.doc
    const snapshots = [original]
    for (const [kind, checked] of [['taskList', false], ['taskList', true], [null, undefined]] as const) {
      expect(runEditorAction(editor, 'taskList')).toBe(true)
      expect(listKindAtSelection(editor.state)).toBe(kind)
      const line = editor.state.selection.$from.node(-1)
      expect(line.attrs.checked).toBe(checked)
      expect(line.attrs.itemIndent).toBe(2)
      expect(line.content.eq(original.firstChild!.child(1).content)).toBe(true)
      checkCaret('Alvo', 2)
      snapshots.push(editor.state.doc)
    }
    for (const previous of snapshots.slice(0, 3).reverse()) {
      expect(runEditorAction(editor, 'undo')).toBe(true)
      expect(editor.state.doc.eq(previous)).toBe(true)
    }
    cycleTaskState(editor)
    expect(runEditorAction(editor, 'bulletList')).toBe(true)
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBeNull()
    expect(editor.state.selection.$from.node(-1).content.eq(original.firstChild!.child(1).content)).toBe(true)
    checkCaret('Alvo', 2)
  })

  it.each(['glifo', 'largura', 'modelo', 'recuos diferentes'])('volta ao mesmo bullet com %s, mesmo após salvar e reabrir a caixa', what => {
    const attrs = what === 'largura' ? { markerWidth: 8 } : what === 'modelo'
      ? { listFormat: encodeListFormat({ ...LEGAL_LIST_FORMAT, gapCm: 1 }) } : {}
    const selected = { ...item('Alvo', numbered(item('Filha'))),
      attrs: what === 'glifo' ? { markerStyle: 'hollow-square' } : what === 'recuos diferentes' ? { itemIndent: 1 } : {} }
    open({ ...bullets(item('Vizinha'), selected), attrs })
    caret('Alvo', 1)
    const initial = editor.state.doc
    cycleTaskState(editor)
    expect(listKindAtSelection(editor.state, true)).toBeNull()
    const withBox = editor.state.doc
    expect(withBox.firstChild!.lastChild!.attrs.taskChecked).toBe(false)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(withBox)))
    expect(editor.state.doc.eq(withBox)).toBe(true)
    caret('Alvo', 1)
    cycleTaskState(editor)
    expect(editor.state.doc.firstChild!.lastChild!.attrs.taskChecked).toBe(true)
    runEditorAction(editor, 'bulletList')
    expect(editor.state.doc.eq(initial)).toBe(true)
    expect(listKindAtSelection(editor.state, true)).toBe('bulletList')
    checkCaret('Alvo', 1)
  })

  it.each(['Backspace', 'ciclo'])('%s retira tanto a caixa visível quanto o bullet oculto e conserva uma coluna larga', method => {
    open({ ...bullets({ ...item('Alvo', numbered(item('Filha'))), attrs: { itemIndent: 1, markerStyle: 'square', taskChecked: true } },
      item('Outra')), attrs: { markerWidth: 8 } })
    caret('Alvo')
    const original = editor.state.doc
    if (method === 'Backspace') keys('Backspace')
    else cycleTaskState(editor)
    const plain = editor.state.doc.firstChild!
    expect(plain.type.name).toBe('unmarkedItem')
    expect(plain.attrs.itemIndent).toBe(1)
    expect(decodeMarkerGutter(plain.attrs.markerGutter)?.widthEm).toBe(8)
    expect(plain.content.eq(original.firstChild!.firstChild!.content)).toBe(true)
    expect(editor.state.doc.lastChild!.lastChild!.eq(original.firstChild!.lastChild!)).toBe(true)
    checkCaret('Alvo', 0)
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('uma caixa substitui visualmente um numeral no modo todos e preserva sua sequência', () => {
    open({ ...numbered(item('Um'), item('Dois'), item('Três')), attrs: { start: 8 } })
    editor.view.dom.dataset.taskMarkerReplacement = 'all'
    caret('Dois')
    for (const checked of [false, true, null]) {
      cycleTaskState(editor)
      const list = editor.state.doc.firstChild!
      expect(list.attrs.start).toBe(8)
      expect(list.childCount).toBe(3)
      expect(list.child(1).attrs.taskChecked).toBe(checked)
    }
  })

  it('mantém o recuo e as filhas quando conclui e remove a tarefa isolada', () => {
    open({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false, itemIndent: 2 },
      content: [p('Tarefa'), bullets(item('Filha'))] }] })
    caret('Tarefa', 4)
    const original = editor.state.doc
    expect(cycleTaskState(editor)).toBe(true)
    const complete = editor.state.doc
    expect(complete.firstChild!.firstChild!.attrs.checked).toBe(true)
    expect(cycleTaskState(editor)).toBe(true)
    const plain = editor.state.doc.firstChild!
    expect(plain.type.name).toBe('unmarkedItem')
    expect(plain.attrs.itemIndent).toBe(2)
    expect(plain.content.eq(original.firstChild!.firstChild!.content)).toBe(true)
    checkCaret('Tarefa', 4)
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(complete)).toBe(true)
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    cycleTaskState(editor)
    cycleTaskState(editor)
    cycleTaskState(editor)
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('a seleção de células completa suas tarefas e remove só as caixas quando todas estão concluídas', () => {
    const cell = (block: JSONContent) => ({ type: 'tableCell', content: [block] })
    const marked = { ...item('Concluída'), attrs: { taskChecked: true } }
    open({ type: 'table', content: [{ type: 'tableRow', content: [
      cell(p('Livre')), cell(numbered(marked)), cell(p('Fora')),
    ] }] })
    const positions: number[] = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') positions.push(pos) })
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, positions[1], positions[0])))
    const initial = editor.state.doc
    for (const checked of [false, true, null]) {
      expect(cycleTaskState(editor)).toBe(true)
      const cells = editor.state.doc.firstChild!.firstChild!
      const task = cells.child(0).firstChild!
      if (checked == null) expect(task.eq(initial.firstChild!.firstChild!.child(0).firstChild!)).toBe(true)
      else expect(task.firstChild!.attrs.checked).toBe(checked)
      expect(cells.child(1).firstChild!.type.name).toBe('orderedList')
      expect(cells.child(1).firstChild!.firstChild!.attrs.taskChecked).toBe(checked == null ? null : true)
      expect(cells.lastChild!.eq(initial.firstChild!.firstChild!.lastChild!)).toBe(true)
      expect(editor.state.selection).toBeInstanceOf(CellSelection)
    }
  })
  it('alterna a caixa independentemente do marcador e conserva sua conclusão ao trocar ou remover o marcador', () => {
    open({ ...numbered(item('Antes'), item('Atual'), item('Depois')), attrs: { start: 7 } })
    editor.view.dom.dataset.taskMarkerReplacement = 'none'
    editor.view.dom.parentElement!.dataset.taskCheckboxPosition = 'before'
    caret('Atual', 2)
    runEditorAction(editor, 'taskList')
    expect(editor.state.doc.firstChild!.attrs.start).toBe(7)
    expect(editor.state.doc.firstChild!.childCount).toBe(3)
    expect(editor.state.doc.firstChild!.child(1).attrs.taskChecked).toBe(false)
    expect(hasTaskAtSelection(editor.state)).toBe(true)
    checkCaret('Atual', 2)
    runEditorAction(editor, 'taskList')
    expect(editor.state.doc.firstChild!.child(1).attrs.taskChecked).toBe(true)
    runEditorAction(editor, 'taskList')
    expect(editor.state.doc.firstChild!.child(1).attrs.taskChecked).toBeNull()
    runEditorAction(editor, 'taskList')
    editor.view.dispatch(editor.state.tr.setNodeAttribute(editor.state.selection.$from.before(-1), 'taskChecked', true))
    ctrl('.')
    expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBe(true)
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    caret('Atual')
    keys('Backspace')
    expect(listKindAtSelection(editor.state)).toBe('taskList')
    expect(editor.state.selection.$from.node(-1).attrs.checked).toBe(true)
    ctrl(';')
    expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBe(true)
  })
  it.each([['number', numbered], ['bullet', bullets]] as const)('identifica o marcador %s da prévia pendente e preserva a conclusão da original', (marker, listOf) => {
    open(listOf({ ...item('Concluída'), attrs: { taskChecked: true } }), p('Vizinha'))
    caret('Concluída', 9)
    keys('Enter')
    expect(editor.view.dom.querySelector('[data-pending-task]')?.getAttribute('data-pending-task')).toBe(marker)
    editor.commands.insertContent('Seguinte')
    const list = editor.state.doc.firstChild!
    expect(list.childCount).toBe(2)
    expect(list.child(0).attrs.taskChecked).toBe(true)
    expect(list.child(1).attrs.taskChecked).toBe(false)
  })
  it('a continuação sem tarefa conserva a margem de uma linha sem caixa', () => {
    open(numbered({ ...item('Tarefa'), attrs: { taskChecked: false } }, item('Comum')))
    caret('Comum', 5)
    keys('Enter')
    const preview = editor.view.dom.querySelector('[data-pending-marker]')!
    expect(preview.getAttribute('data-pending-marker')).toBe('3.')
    expect(preview.hasAttribute('data-pending-task')).toBe(false)
    editor.commands.insertContent('Seguinte')
    expect(editor.state.doc.firstChild!.child(2).attrs.taskChecked).toBeNull()
  })
  it('aplica e remove tarefas de seleções mistas sem modificar as células e a seleção retangular', () => {
    const cell = (block: JSONContent) => ({ type: 'tableCell', content: [block] })
    open({ type: 'table', content: [{ type: 'tableRow', content: [
      cell(p('Simples')), cell(numbered({ ...item('Com número'), attrs: { taskChecked: true } })), cell(p('Excluída')),
    ] }] })
    const positions: number[] = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') positions.push(pos) })
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, positions[1], positions[0])))
    runEditorAction(editor, 'taskList')
    expect(hasTaskAtSelection(editor.state)).toBe(true)
    let row = editor.state.doc.firstChild!.firstChild!
    expect(row.child(0).firstChild!.type.name).toBe('taskList')
    expect(row.child(1).firstChild!.firstChild!.attrs.taskChecked).toBe(true)
    expect(row.child(2).firstChild!.type.name).toBe('paragraph')
    expect(editor.state.selection).toBeInstanceOf(CellSelection)
    runEditorAction(editor, 'taskList')
    expect(editor.state.doc.firstChild!.firstChild!.child(0).firstChild!.firstChild!.attrs.checked).toBe(true)
    runEditorAction(editor, 'taskList')
    row = editor.state.doc.firstChild!.firstChild!
    expect(row.child(0).firstChild!.type.name).toBe('paragraph')
    expect(row.child(1).firstChild!.type.name).toBe('orderedList')
    expect(row.child(1).firstChild!.firstChild!.attrs.taskChecked).toBeNull()
  })
  it.each([0, 2, 5])('alterna o item e preserva o caret em %i', (offset) => {
    open(p('alpha'))
    caret('alpha', offset)
    for (const [key, type] of [
      ['.', 'bulletList'],
      [';', 'orderedList'],
      [';', null],
    ] as const) {
      expect(ctrl(key)).toBe(true)
      expect(listKindAtSelection(editor.state)).toBe(type)
      checkCaret('alpha', offset)
    }
    expect(editor.getText()).toBe('alpha')
  })
  it('converte apenas o item atual, transporta sua sublista e recompõe a sequência', () => {
    open(numbered(item('um'), item('dois', bullets(item('filho'))), item('três')))
    caret('dois', 1)
    ctrl('.')
    expect(nodes().map((n) => n.type)).toEqual(['orderedList', 'bulletList', 'orderedList'])
    expect(nodes()[2].attrs!.start).toBe(3)
    expect(nodes()[1].content![0].content![1].type).toBe('bulletList')
    checkCaret('dois', 1)
    ctrl(';')
    expect(nodes()).toHaveLength(1)
    expect(itemText(nodes()[0])).toEqual(['um', 'dois', 'três'])
    checkCaret('dois', 1)
  })
  it('preserva atributos de parágrafo e não recomeça as listas isoladas', () => {
    open({ ...numbered(item('pre')), attrs: { start: 10 } }, p(''), {
      ...p('linha'),
      attrs: { indent: 2 },
    })
    caret('linha', 3)
    ctrl(';')
    ctrl(';')
    expect(nodes()[0].attrs!.start).toBe(10)
    expect(nodes()[2].attrs!.indent).toBe(2)
    checkCaret('linha', 3)
  })
  it('Delete no fim da linha apaga uma linha em branco por toque e mantém o cursor e a lista', () => {
    const current = { ...numbered(item('Origem')), attrs: { start: 17 } }
    const blanks = [
      { ...p(), attrs: { indent: 4 } },
      { ...p(' \t\u00a0 '), attrs: { indent: 2 } },
      p(),
      { type: 'unmarkedItem', attrs: { itemIndent: 2, markerGutter: '3.57 0.2' }, content: [p()] },
    ]
    const next = { ...p('Depois'), attrs: { indent: 3 } }
    open(current, ...blanks, next)
    caret('Origem', 6)
    editor.commands.setMark('italic')
    const initial = editor.state.doc
    const history = [initial]
    for (let removed = 1; removed <= blanks.length; removed++) {
      expect(keys('Delete', { repeat: removed > 1 })).toBe(true)
      const doc = editor.state.doc
      expect(doc.content.content).toEqual([initial.firstChild, ...initial.content.content.slice(removed + 1)])
      expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
      expect(editor.state.storedMarks?.map(mark => mark.type.name)).toContain('italic')
      checkCaret('Origem', 6)
      history.push(doc)
    }
    const final = editor.state.doc
    for (const previous of history.slice(0, -1).reverse()) {
      ctrl('z')
      expect(editor.state.doc.eq(previous)).toBe(true)
      checkCaret('Origem', 6)
      expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    }
    for (const following of history.slice(1)) {
      ctrl('y')
      expect(editor.state.doc.eq(following)).toBe(true)
      checkCaret('Origem', 6)
    }
    editor.commands.setContent(parseMarkdown(serializeMarkdown(final)))
    expect(editor.state.doc.eq(final)).toBe(true)
  })

  it('Delete remove a continuação em branco de um item sem alterar o recuo e o marcador da filha', () => {
    open(numbered(item('Pai', { ...p('  '), attrs: { indent: 4 } }, bullets(item('Filha'))), item('Seguinte')))
    caret('Pai', 3)
    const original = editor.state.doc
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', 2], ['Seguinte', 1]])
    const list = editor.state.doc.firstChild!
    expect(list.firstChild!.lastChild!.eq(original.firstChild!.firstChild!.lastChild!)).toBe(true)
    expect(list.lastChild!.eq(original.firstChild!.lastChild!)).toBe(true)
    checkCaret('Pai', 3)
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
  })

  it('Delete remove a cabeça vazia de um grupo e conserva a coluna dos descendentes', () => {
    const group = { type: 'unmarkedItem', attrs: { itemIndent: 2 }, content: [
      p(), p('Continuação'), bullets(item('Filha')),
    ] }
    open(p('Origem'), group, p('Fim'))
    caret('Origem', 6)
    const before = textColumns()
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual(before.filter(([text]) => text !== ''))
    checkCaret('Origem', 6)
    expect(editor.view.dom.querySelector('li > p')?.textContent).toBe('Filha')
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it.each([true, false])('Delete retira um item numerado vazio e respeita a atualização da contagem (%s)', enabled => {
    openWithShortcuts({ autoRenumberFollowing: () => enabled },
      { ...numbered(item('Antes'), item(' \u00a0'), item('Depois')), attrs: { start: 7 } },
      p('Separação'), { ...numbered(item('Independente')), attrs: { start: 23 } })
    caret('Antes', 5)
    const before = editor.state.doc
    const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(row => row.dataset.listMarker)
    expect(labels()).toEqual(['7.', '8.', '9.', '23.'])
    expect(keys('Delete')).toBe(true)
    checkCaret('Antes', 5)
    expect(textColumns()).toEqual([['Antes', 1], ['Depois', 1], ['Separação', 0], ['Independente', 1]])
    expect(labels()).toEqual(['7.', enabled ? '8.' : '9.', '23.'])
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    const deleted = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(deleted))).eq(deleted)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('Antes', 5)
  })

  it('Delete na sequência decimal conserva o ordinal de uma sequência romana posterior', () => {
    open({ ...numbered(item('Antes'), item(''), item('Mesma sequência'),
      { ...item('Romano'), attrs: { markerStyle: 'upper-roman' } }, item('Nova sequência')), attrs: { start: 7 } })
    caret('Antes', 5)
    const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(row => row.dataset.listMarker)
    expect(labels()).toEqual(['7.', '8.', '9.', 'X.', '11.'])
    expect(keys('Delete')).toBe(true)
    expect(labels()).toEqual(['7.', '8.', 'X.', '11.'])
    checkCaret('Antes', 5)
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('Delete apaga uma tarefa vazia e conserva os itens que estavam abaixo dela', () => {
    const task = (text: string, checked: boolean, ...children: JSONContent[]) =>
      ({ type: 'taskItem', attrs: { checked }, content: [p(text), ...children] })
    open({ type: 'taskList', content: [
      task('Feita', true), task(' ', false, bullets(item('Filha'))), task('Próxima', false),
    ] })
    caret('Feita', 5)
    const before = textColumns()
    expect(keys('Delete')).toBe(true)
    checkCaret('Feita', 5)
    expect(textColumns()).toEqual(before.filter(([text]) => text !== ' '))
    expect([...editor.view.dom.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].map(el => el.checked))
      .toEqual([true, false])
    expect(editor.view.dom.querySelector('li[data-list-marker] > p')?.textContent).toBe('Filha')
  })

  it('Delete remove só a próxima linha em branco entre quebras de Shift+Enter', () => {
    const br = { type: 'hardBreak' }
    const text = (value: string) => ({ type: 'text', text: value })
    open({ type: 'paragraph', attrs: { indent: 2 }, content: [
      text('Origem'), br, text(' \u00a0'), br, br, { ...text('Seguinte'), marks: [{ type: 'bold' }] },
    ] })
    editor.commands.setTextSelection(7)
    for (const count of [2, 1]) {
      expect(keys('Delete')).toBe(true)
      const { $from } = editor.state.selection
      expect($from.parentOffset).toBe(6)
      expect($from.parent.attrs.indent).toBe(2)
      expect($from.parent.content.content.map(node => node.type.name)).toEqual(['text', ...Array(count).fill('hardBreak'), 'text'])
      expect($from.parent.textContent).toBe('OrigemSeguinte')
      expect($from.parent.lastChild!.marks[0].type.name).toBe('bold')
      expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    }
  })

  it('Delete antes de um parágrafo com a primeira linha em branco conserva a linha preenchida e seu recuo', () => {
    const rest = { type: 'text', text: 'Seguinte', marks: [{ type: 'italic' }] }
    open(p('Origem'), { type: 'paragraph', attrs: { indent: 3 }, content: [
      { type: 'text', text: ' \t ' }, { type: 'hardBreak' }, rest,
    ] })
    caret('Origem', 6)
    expect(keys('Delete')).toBe(true)
    checkCaret('Origem', 6)
    expect(textColumns()).toEqual([['Origem', 0], ['Seguinte', 3]])
    expect(editor.state.doc.lastChild!.content.toJSON()).toEqual([rest])
  })

  it('Delete em uma linha vazia mantém o recuo dessa linha quando apaga a última linha da nota', () => {
    open({ ...p(), attrs: { indent: 2 } }, { ...p('  '), attrs: { indent: 5 } })
    caret('')
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['', 2]])
    checkCaret('', 0)
    keys('Delete')
    expect(textColumns()).toEqual([['', 2]])
  })

  it('Delete dentro do texto ou sobre uma seleção não apaga o parágrafo vazio abaixo', () => {
    open(p('Antes'), { ...p(), attrs: { indent: 2 } }, p('Depois'))
    const original = editor.state.doc
    caret('Antes', 2)
    expect(keys('Delete')).toBe(false)
    expect(editor.state.doc.eq(original)).toBe(true)
    editor.commands.setTextSelection({ from: 2, to: 6 })
    keys('Delete')
    expect(textColumns()).toEqual([['A', 0], ['', 2], ['Depois', 0]])
  })

  it.each(['Delete', 'Backspace'])('%s remove linhas completas e preserva uma continuação vazia fora da seleção', key => {
    open(bullets(item('Antes'), item('Pai', bullets(item('Filha')), p())), p('Fim'))
    const before = editor.state.doc
    caret('Pai')
    const from = editor.state.selection.from
    caret('Filha', 5)
    editor.commands.setTextSelection({ from, to: editor.state.selection.from })
    expect(keys(key)).toBe(true)
    expect(textColumns()).toEqual([['Antes', 1], ['', 1], ['Fim', 0]])
    checkCaret('', 0)
    expect(editor.view.dom.querySelectorAll('li')).toHaveLength(1)
    const after = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(after))).eq(after)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(after)).toBe(true)
    checkCaret('', 0)
  })

  it.each([true, false])('apagar um trecho preserva o subitem fora da seleção e respeita a renumeração = %s', auto => {
    openWithShortcuts({ autoRenumberFollowing: () => auto }, numbered(item('Antes'),
      item('Pai', bullets(item('Filha', bullets(item('Neta'))))), item('Depois')))
    caret('Pai')
    const from = editor.state.selection.from
    caret('Neta')
    editor.commands.setTextSelection({ from, to: editor.state.selection.from })
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['Antes', 1], ['Neta', 3], ['Depois', 1]])
    expect([...editor.view.dom.querySelectorAll('li')].map(el => el.getAttribute('data-list-marker')))
      .toEqual(['1.', '▪', auto ? '2.' : '3.'])
    checkCaret('Neta', 0)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
  })

  it('o intervalo do fim de uma linha até o início da próxima preserva ambas as pontas e os recuos', () => {
    open(bullets(item('Antes', bullets(item('Excluir', p('Continuação'), bullets(item('Depois')))))))
    caret('Antes', 5)
    const from = editor.state.selection.from
    caret('Depois')
    editor.commands.setTextSelection({ from, to: editor.state.selection.from })
    expect(keys('Backspace')).toBe(true)
    expect(textColumns()).toEqual([['Antes', 1], ['Depois', 3]])
    checkCaret('Antes', 5)
  })

  it('uma seleção parcial em duas linhas mantém o prefixo e o sufixo fora da seleção', () => {
    open(bullets(item('abc', bullets(item('def')), p('Continuação'))))
    caret('abc', 2)
    const from = editor.state.selection.from
    caret('def', 1)
    editor.commands.setTextSelection({ from, to: editor.state.selection.from })
    keys('Delete')
    expect(editor.state.doc.textContent).toBe('abefContinuação')
  })

  it.each([
    [0, 3], [2, 4], [4, 0], [2, 1],
  ])('Delete em linha vazia no nível %i traz o item com recuo local %i e conserva o marcador visível', (indent, itemIndent) => {
    open({ ...p(), attrs: { indent } }, { ...numbered(
      { ...item('Alvo', bullets(item('Filha'))), attrs: { itemIndent, taskChecked: true } },
      item('Seguinte'),
    ), attrs: { start: 8 } })
    caret('')
    const before = editor.state.doc
    const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
      .map(li => li.dataset.listMarker)
    const [targetLabel, , followingLabel] = labels()
    expect(keys('Delete')).toBe(true)
    checkCaret('Alvo', 0)
    expect(textColumns().map(([text]) => text)).toEqual(['Alvo', 'Filha', 'Seguinte'])
    expect(textColumns()[0][1]).toBe(Math.max(1, indent))
    expect(labels()[0]).toBe(targetLabel)
    expect(labels()[2]).toBe(followingLabel)
    expect(editor.view.dom.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
    const joined = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(joined))).eq(joined)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('', 0)
    ctrl('y')
    expect(editor.state.doc.eq(joined)).toBe(true)
    checkCaret('Alvo', 0)
  })

  it('Delete na continuação vazia de um item traz o bullet da sublista para a coluna do cursor', () => {
    open(numbered(item('Pai', { ...p(), attrs: { indent: 3 } }, bullets(item('Filha'))), item('Seguinte')))
    caret('')
    const column = textColumns()[1][1]
    const marker = editor.view.dom.querySelector<HTMLElement>('ul > li')!.dataset.listMarker
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', column], ['Seguinte', 1]])
    expect(editor.view.dom.querySelector<HTMLElement>('ul > li')?.dataset.listMarker).toBe(marker)
    checkCaret('Filha', 0)
  })

  it('Delete no primeiro item vazio mantém os números originais dos irmãos que sobem', () => {
    open({ ...numbered(item(''), item('Alvo'), item('Seguinte')), attrs: { start: 7 } })
    caret('')
    expect(keys('Delete')).toBe(true)
    checkCaret('Alvo', 0)
    expect([...editor.view.dom.querySelectorAll<HTMLElement>('ol > li')].map(li => li.dataset.listMarker))
      .toEqual(['8.', '9.'])
  })

  it.each([true, false])('Delete em linha vazia após 3. traz 8. como 4. e respeita a renumeração dos seguintes (%s)', renumber => {
    openWithShortcuts({ autoRenumberFollowing: () => renumber },
      { ...numbered(item('Anterior', bullets(item('Subitem')))), attrs: { start: 3 } },
      { ...p(), attrs: { indent: 1 } },
      { ...numbered({ ...item('Alvo'), attrs: { itemIndent: 3 } }, item('Depois')), attrs: { start: 8 } })
    caret('')
    expect(keys('Delete')).toBe(true)
    expect([...editor.view.dom.querySelectorAll<HTMLElement>('ol > li')].map(li => li.dataset.listMarker))
      .toEqual(['3.', '4.', renumber ? '5.' : '9.'])
    checkCaret('Alvo', 0)
  })

  it('Delete em linha vazia mantém o romano herdado quando o número anterior usa o formato decimal', () => {
    open({ ...numbered(item('Anterior')), attrs: { start: 3 } }, { ...p(), attrs: { indent: 1 } },
      { ...numbered(item('Alvo')), attrs: { start: 8, listFormat: encodeListFormat(LEGAL_LIST_FORMAT) } })
    caret('')
    expect(keys('Delete')).toBe(true)
    expect([...editor.view.dom.querySelectorAll<HTMLElement>('ol > li')].map(li => li.dataset.listMarker))
      .toEqual(['3.', 'VIII -'])
    checkCaret('Alvo', 0)
  })

  it('Delete mantém o ordinal trazido se um bullet no nível do destino interrompe a sequência acima', () => {
    open({ ...numbered(item('Anterior')), attrs: { start: 3 } }, bullets(item('Outro grupo')),
      { ...p(), attrs: { indent: 1 } }, { ...numbered(item('Alvo')), attrs: { start: 8 } })
    caret('')
    expect(keys('Delete')).toBe(true)
    expect([...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(li => li.dataset.listMarker))
      .toEqual(['3.', '•', '8.'])
    checkCaret('Alvo', 0)
  })

  it('Delete usa a coluna do marcador sugerido por Enter e Tab e traz o bullet de baixo', () => {
    open(numbered(item('Pai')), bullets({ ...item('Alvo'), attrs: { markerStyle: 'square' } }))
    caret('Pai', 3)
    expect(keys('Enter')).toBe(true)
    expect(keys('Tab')).toBe(true)
    const suggested = editor.state.doc
    const preview = editor.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')
    expect(preview).toBeTruthy()
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['Pai', 1], ['Alvo', 2]])
    expect(editor.view.dom.querySelector('li[data-list-marker="▪"] > p')?.textContent).toBe('Alvo')
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    checkCaret('Alvo', 0)
    ctrl('z')
    expect(editor.state.doc.eq(suggested)).toBe(true)
    expect(editor.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe(preview)
    ctrl('y')
    checkCaret('Alvo', 0)
  })

  it('Delete após um espaço une o texto formatado no ponto do cursor e remove o marcador inferior', () => {
    const lower = { type: 'listItem', attrs: { itemIndent: 3, taskChecked: true }, content: [
      { type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'Texto' }] },
      bullets(item('Filha')),
    ] }
    open({ ...p(' '), attrs: { indent: 2 } }, numbered(lower), p('Fim'))
    caret(' ', 1)
    const before = editor.state.doc
    expect(keys('Delete')).toBe(true)
    expect(textColumns().map(([text]) => text)).toEqual([' Texto', 'Filha', 'Fim'])
    expect(textColumns()[0][1]).toBe(2)
    checkCaret(' Texto', 1)
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(editor.view.dom.querySelector('strong')?.textContent).toBe('Texto')
    expect(editor.view.dom.querySelector('input[type=checkbox]')).toBeNull()
    expect(editor.view.dom.querySelector('ul > li > p')?.textContent).toBe('Filha')
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret(' ', 1)
  })

  it.each(['', '  '])('Delete depois de Shift+Enter considera somente os espaços da última linha (%j)', spaces => {
    const firstLine = 'Primeira'
    open({ type: 'paragraph', attrs: { indent: 3 }, content: [
      { type: 'text', text: firstLine }, { type: 'hardBreak' }, ...(spaces ? [{ type: 'text', text: spaces }] : []),
    ] }, { ...numbered(item('Segunda')), attrs: { start: 13 } })
    const offset = firstLine.length + 1 + spaces.length
    caret(firstLine + spaces, offset)
    expect(keys('Delete')).toBe(true)
    if (spaces) {
      expect(editor.state.doc.childCount).toBe(1)
      expect(editor.state.doc.firstChild!.child(1).type.name).toBe('hardBreak')
      checkCaret(firstLine + spaces + 'Segunda', offset)
      expect(listKindAtSelection(editor.state)).toBeNull()
    } else {
      expect(textColumns()).toEqual([[firstLine, 3], ['Segunda', 3]])
      expect(editor.state.doc.firstChild!.childCount).toBe(1)
      expect(editor.view.dom.querySelector('li[data-list-marker="13."] > p')?.textContent).toBe('Segunda')
      checkCaret('Segunda', 0)
    }
  })

  it('Delete após espaços literais na margem mantém todos eles ao salvar e reabrir', () => {
    open(p('    '), bullets(item('Segunda')))
    caret('    ', 4)
    expect(keys('Delete')).toBe(true)
    checkCaret('    Segunda', 4)
    const saved = editor.state.doc
    editor.commands.setContent(parseMarkdown(serializeMarkdown(saved)))
    expect(editor.state.doc.eq(saved)).toBe(true)
  })

  it.each([1, 2])('Delete após %i quebra(s) de Shift+Enter continua a sequência se o número estiver na linha anterior', breaks => {
    open({ ...numbered({ type: 'listItem', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Antes' }, ...Array.from({ length: breaks }, () => ({ type: 'hardBreak' })),
    ] }] }), attrs: { start: 3 } }, { ...numbered(item('Alvo')), attrs: { start: 8 } })
    caret('Antes', 5 + breaks)
    expect(keys('Delete')).toBe(true)
    expect([...editor.view.dom.querySelectorAll<HTMLElement>('ol > li')].map(li => li.dataset.listMarker))
      .toEqual(['3.', breaks === 1 ? '4.' : '8.'])
    checkCaret('Alvo', 0)
  })

  it('Delete no final de texto com espaços mantém os espaços antes do texto trazido', () => {
    open(p('Antes   '), { ...numbered({ ...item('Alvo'), attrs: { itemIndent: 2 } }), attrs: { start: 8 } })
    caret('Antes   ', 8)
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual([['Antes   Alvo', 0]])
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Antes   Alvo', 8)
  })

  it.each([
    ['Romano', 'Decimal'],
    ['Decimal', 'Bullet'],
  ])('Delete ao fim de %s junta %s em um toque e mantém os recuos dos demais itens', (upper, lower) => {
    const roman = numbered(...['I', 'II', 'III', 'IV', 'V', 'Romano'].map(text => ({
      ...item(text), attrs: { lineIndent: -3, markerStyle: 'lower-roman' },
    })))
    const bullet = bullets({ ...item('Bullet'), attrs: { lineIndent: -7, markerStyle: 'circle' } })
    const decimal = numbered({ ...item('Decimal', bullet), attrs: { itemIndent: 2, lineIndent: -4, markerStyle: 'decimal' } })
    const alpha = numbered({ type: 'listItem', attrs: { lineIndent: -2, markerStyle: 'lower-alpha' },
      content: [{ ...p('Letra'), attrs: { indent: 1 } }] })
    open(numbered({ ...item('Raiz', roman, decimal, alpha), attrs: { itemIndent: 4, lineIndent: -4 } }))
    caret(upper, upper.length)
    const original = editor.state.doc
    const columns = textColumns()
    const markers = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
      .map(li => [li.querySelector(':scope > p')!.textContent, li.dataset.listMarker])
    const labels = markers()
    const joined = upper + lower
    expect(keys('Delete')).toBe(true)
    expect(textColumns()).toEqual(columns.filter(([text]) => text !== lower)
      .map(([text, depth]) => [text === upper ? joined : text, depth]))
    expect(markers()).toEqual(labels.filter(([text]) => text !== lower)
      .map(([text, label]) => [text === upper ? joined : text, label]))
    checkCaret(joined, upper.length)
    const result = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret(upper, upper.length)
    ctrl('y')
    checkCaret(joined, upper.length)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    expect(editor.state.doc.eq(result)).toBe(true)
  })

  it('Delete no fim da célula preserva a célula seguinte, mesmo quando ela só contém espaços', () => {
    const cell = (...content: JSONContent[]) => ({ type: 'tableCell', content })
    open({ type: 'table', content: [{ type: 'tableRow', content: [
      cell(p('A'), { ...p(), attrs: { indent: 4 } }), cell({ ...p(' \u00a0 '), attrs: { indent: 3 } }),
    ] }] })
    caret('A', 1)
    expect(keys('Delete')).toBe(true)
    const after = editor.state.doc
    expect(textColumns()).toEqual([['A', 0], [' \u00a0 ', 3]])
    keys('Delete')
    expect(editor.state.doc.eq(after)).toBe(true)
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
  })

  it('Backspace no início desliga o marcador, conserva a continuação numérica, as marcas e o histórico', async () => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open({ ...numbered(item('Primeira'), item('Atual'), item('Seguinte')), attrs: { start: 17 } })
    caret('Atual')
    editor.commands.setMark('italic')
    const original = editor.state.doc
    expect(keys('Backspace')).toBe(true)
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Atual', 0)
    expect(editor.state.storedMarks?.map(mark => mark.type.name)).toContain('italic')
    const unmarked = editor.state.doc
    expect(unmarked.child(2).attrs.start).toBe(18)
    expect(unmarked.child(0).attrs.start).toBe(17)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(unmarked))).eq(unmarked)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Atual', 0)
    ctrl('y')
    expect(editor.state.doc.eq(unmarked)).toBe(true)
    checkCaret('Atual', 0)
  })

  it('Backspace no início de um pai conserva nível e formato herdado dos filhos', () => {
    const format = 'roman-dash alpha-paren decimal disc circle square hollow-square right 0.2'
    open({ ...numbered(item('Pai', numbered(item('Filho')))), attrs: { listFormat: format } })
    caret('Pai')
    expect(keys('Backspace')).toBe(true)
    const group = editor.state.doc.firstChild!
    expect(group.type.name).toBe('unmarkedItem')
    expect(group.child(1).attrs.listFormat).toBe(format)
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe('a)')
    expect(keys('Tab', { shiftKey: true })).toBe(true)
    expect(editor.state.doc.firstChild!.attrs.markerGutter).toBeNull()
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe('I -')
    checkCaret('Pai', 0)
  })

  it('Backspace no início de parágrafo sem marcador consome um recuo por vez e na margem volta a unir o texto', () => {
    open(p('Anterior'), { ...p('Atual'), attrs: { indent: 2 } })
    caret('Atual')
    editor.commands.setMark('italic')
    const original = editor.state.doc
    for (const indent of [1, 0]) {
      expect(keys('Backspace')).toBe(true)
      expect(editor.state.doc.lastChild!.attrs.indent).toBe(indent)
      expect(editor.state.storedMarks?.map(mark => mark.type.name)).toContain('italic')
      expect(editor.state.doc.childCount).toBe(2)
      checkCaret('Atual', 0)
    }
    expect(keys('Backspace')).toBe(true)
    expect(editor.state.doc.childCount).toBe(1)
    expect(editor.state.doc.firstChild!.textContent).toBe('AnteriorAtual')
    ctrl('z')
    ctrl('z')
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Atual', 0)
  })

  it('Backspace na margem une o texto ao último descendente da linha anterior e preserva os demais itens', () => {
    const markedText = (text: string, mark: string): JSONContent => ({
      type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: mark }] }],
    })
    open(numbered(
      item('Pai', bullets({ type: 'listItem', content: [markedText('Antes', 'bold')] })),
      { type: 'listItem', content: [markedText('Atual', 'italic'), bullets(item('Filha'))] },
      item('Irmã'),
    ), p('Fim'))
    caret('Atual')
    keys('Backspace') // Remove o número.
    keys('Backspace') // Consome o recuo da coluna do número.
    checkCaret('Atual', 0)
    const beforeJoin = editor.state.doc
    const markers = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]'),
      element => element.dataset.listMarker)
    const beforeMarkers = markers()
    expect(keys('Backspace')).toBe(true)
    checkCaret('AntesAtual', 'Antes'.length)
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    expect(editor.state.selection.$from.parent.content.toJSON()).toEqual([
      { type: 'text', marks: [{ type: 'bold' }], text: 'Antes' },
      { type: 'text', marks: [{ type: 'italic' }], text: 'Atual' },
    ])
    const joined = editor.state.doc
    expect(joined.textBetween(0, joined.content.size, '\n')).toBe('Pai\nAntesAtual\nFilha\nIrmã\nFim')
    expect(markers()).toEqual(beforeMarkers)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(joined))).eq(joined)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(beforeJoin)).toBe(true)
    checkCaret('Atual', 0)
    ctrl('y')
    expect(editor.state.doc.eq(joined)).toBe(true)
    checkCaret('AntesAtual', 'Antes'.length)
  })

  it.each(['Atual', ''])('Backspace antes de %j consome uma quebra e conserva o recuo da linha vazia anterior', current => {
    open(p('Antes'), p(), { ...p(), attrs: { indent: 2 } }, p(current))
    editor.commands.setTextSelection(editor.state.doc.content.size - 1 - current.length)
    keys('Backspace')
    checkCaret(current, 0)
    expect(nodes().map(node => [node.content?.[0]?.text ?? '', node.attrs!.indent])).toEqual([
      ['Antes', 0], ['', 0], [current, 2],
    ])
    for (const indent of [1, 0]) {
      keys('Backspace')
      expect(editor.state.selection.$from.parent.attrs.indent).toBe(indent)
      checkCaret(current, 0)
    }
    keys('Backspace')
    expect(nodes()).toHaveLength(2)
    checkCaret(current, 0)
    keys('Backspace')
    checkCaret('Antes' + current, 'Antes'.length)
  })

  it('Backspace na margem da primeira linha desmarcada conserva o cursor e os filhos', () => {
    open(bullets(item('Primeira', numbered(item('Filha')))), p('Fim'))
    caret('Primeira')
    keys('Backspace')
    keys('Backspace')
    const atMargin = editor.state.doc
    keys('Backspace')
    expect(editor.state.doc.eq(atMargin)).toBe(true)
    checkCaret('Primeira', 0)
  })

  it('Backspace preserva o recuo dos netos quando a linha unida compensava o recuo do pai', () => {
    open(numbered(item('Pai', {
      type: 'unmarkedItem', attrs: { itemIndent: -1 },
      content: [p('Atual'), bullets(item('Filha', p('Continuação')))],
    })))
    caret('Atual')
    expect(textColumns()).toEqual([['Pai', 1], ['Atual', 0], ['Filha', 1], ['Continuação', 1]])
    expect(keys('Backspace')).toBe(true)
    checkCaret('PaiAtual', 3)
    expect(textColumns()).toEqual([['PaiAtual', 1], ['Filha', 1], ['Continuação', 1]])
    const joined = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(joined))).eq(joined)).toBe(true)
  })

  it('a linha de uma sublista continua sem marcador ao consumir a margem local e a herdada após reabrir', async () => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open(numbered({ ...item('Pai', bullets(item('Antes'), item('Atual'), item('Depois'))), attrs: { itemIndent: 1 } }, item('Fim')))
    caret('Atual')
    keys('Backspace')
    checkCaret('Atual', 0)
    const owner = () => editor.state.doc.firstChild!.firstChild!
    expect(owner().child(2).attrs.indent).toBe(1)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    caret('Atual')
    keys('Backspace')
    expect(owner().child(2).attrs.indent).toBe(0)
    const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]')].map(item => item.dataset.listMarker)
    // The indented owner and its list still supply two inherited steps.
    const initialLabels = labels()
    expect(initialLabels).toEqual(['a.', '▪', '▪', '2.'])
    expect(editor.view.dom.querySelector('[data-pending-marker]')?.getAttribute('data-pending-marker')).toBe('b.')
    const beforeDismissal = textColumns()
    keys('Backspace')
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
    expect(textColumns()).toEqual(beforeDismissal)
    for (const step of [-1, -2]) {
      const before = editor.state.doc
      expect(keys('Backspace')).toBe(true)
      const group = owner().child(2)
      expect(group.type.name).toBe('unmarkedItem')
      expect(group.attrs.itemIndent).toBe(step)
      expect(listKindAtSelection(editor.state)).toBeNull()
      expect(labels()).toEqual(initialLabels)
      checkCaret('Atual', 0)
      const changed = editor.state.doc
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(changed))).eq(changed)).toBe(true)
      ctrl('z')
      expect(editor.state.doc.eq(before)).toBe(true)
      ctrl('y')
      expect(editor.state.doc.eq(changed)).toBe(true)
    }
    const atMargin = editor.state.doc
    expect(keys('Backspace')).toBe(true)
    checkCaret('AntesAtual', 'Antes'.length)
    expect(labels()).toEqual(initialLabels)
    ctrl('z')
    expect(editor.state.doc.eq(atMargin)).toBe(true)
    checkCaret('Atual', 0)
    ctrl(';')
    const remarked = editor.state.doc
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(remarked))).eq(remarked)).toBe(true)
  })

  it.each([true, false])('Backspace num grupo sem marcador respeita Incluir subitens = %s', async include => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    openWithShortcuts({ includeListDescendants: () => include },
      numbered(item('Pai', bullets(item('Grupo', numbered(item('Filho'))), item('Irmã')))))
    caret('Grupo')
    keys('Backspace')
    const unmarked = () => editor.state.doc.firstChild!.firstChild!.child(1)
    expect(unmarked().attrs.markerGutter).toBeTruthy()
    const childMarker = () => editor.view.dom.querySelector('li ol li')?.getAttribute('data-list-marker')
    const initial = childMarker()
    for (let count = 1; count <= 2; count++) {
      expect(keys('Backspace')).toBe(true)
      expect(listKindAtSelection(editor.state)).toBeNull()
      checkCaret('Grupo', 0)
      expect(unmarked().lastChild!.textContent).toBe('Filho')
      expect(unmarked().attrs.lineIndent).toBe(include ? 0 : -count)
      if (include) expect(unmarked().attrs.itemIndent).toBe(1 - count)
      else expect(childMarker()).toBe(initial)
      editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
      caret('Grupo')
    }
  })

  it('desligar uma numeração larga devolve o título à margem imediatamente', () => {
    open({
      ...numbered({ type: 'listItem', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Título' }] }] }),
      attrs: { start: 18888 },
    })
    caret('Título')
    ctrl(';')
    expect(editor.state.doc.firstChild!.type.name).toBe('heading')
    expect(editor.state.doc.firstChild!.attrs.indent).toBe(0)
    checkCaret('Título', 0)
  })
  it.each(['Backspace', 'seleção de linhas'])('preserva a largura dos irmãos quando %s retira o marcador mais largo', async mode => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open({ ...numbered(
      item('Antes'), { ...item('Por extenso'), attrs: { markerStyle: 'ordinal-words' } },
      item('Depois'), item('Última'),
    ), attrs: { start: 19 } }, p('Intervalo'), numbered(item('Independente')))
    caret('Por extenso')
    if (mode === 'Backspace') keys('Backspace')
    else {
      const targets: number[] = []
      editor.state.doc.descendants((node, pos) => {
        if (node.isTextblock && (node.textContent === 'Por extenso' || node.textContent === 'Última')) targets.push(pos)
      })
      editor.view.dispatch(setPickedLines(editor.state.tr, targets))
      ctrl(';')
    }
    const doc = editor.state.doc
    const width = doc.firstChild!.attrs.markerWidth
    expect(width).toBeGreaterThan(0)
    if (mode === 'Backspace') expect(decodeMarkerGutter(doc.child(1).attrs.markerGutter)?.widthEm).toBe(width)
    else expect(doc.child(1).eq(editor.schema.nodeFromJSON(p('Por extenso')))).toBe(true)
    expect(doc.child(2).attrs.markerWidth).toBe(width)
    expect(doc.child(2).attrs.start).toBe(21)
    expect(doc.lastChild!.attrs.markerWidth).toBeNull()
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })
  it('o Backspace no meio da linha e a exclusão de texto selecionado conservam o marcador', () => {
    open(bullets(item('Uma linha'), item('Outra')))
    caret('Uma linha', 3)
    expect(keys('Backspace')).toBe(false)
    const end = editor.state.selection.head
    editor.commands.setTextSelection({ from: end - 3, to: end })
    keys('Backspace')
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    expect(editor.state.doc.firstChild!.childCount).toBe(2)
  })
  it('reconhece a tecla impressa nos dois layouts, ignora ç e AltGr', () => {
    for (const code of ['Semicolon', 'Slash']) {
      expect(keyboardAction(new KeyboardEvent('keydown', { key: ';', code, ctrlKey: true }))).toBe(
        'orderedList',
      )
    }
    expect(
      keyboardAction(new KeyboardEvent('keydown', { key: 'ç', code: 'Semicolon', ctrlKey: true })),
    ).toBeNull()
    expect(
      keyboardAction(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, altKey: true })),
    ).toBeNull()
  })
  it('pode alterar o atalho por ação', () => {
    const cycle = new KeyboardEvent('keydown', { key: 'l', ctrlKey: true })
    expect(keyboardAction(cycle)).toBe('cycleTaskState')
    expect(keyboardAction(cycle, { link: 'Ctrl+l' })).toBe('link')
    expect(keyboardAction(cycle, { cycleTaskState: 'Ctrl+Shift+l' })).toBeNull()
    const bindings = { bulletList: 'Ctrl+j' }
    expect(
      keyboardAction(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true }), bindings),
    ).toBe('bulletList')
    expect(
      keyboardAction(new KeyboardEvent('keydown', { key: '.', ctrlKey: true }), bindings),
    ).toBeNull()
  })
  it('aplica a combinação de rodapé e a preferência atual sem recriar o editor', () => {
    let inserted = 0, enabled = true
    let bindings: ShortcutOptions['bindings'] = {}
    openWithShortcuts({
      getBindings: () => bindings,
      onInsertFootnote: () => {
        if (enabled) inserted++
        return enabled
      },
    }, p('Texto'))
    expect(ctrl('t')).toBe(true)
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('Texto')
    expect(inserted).toBe(0)
    bindings = { insertFootnote: 'Alt+r' }
    expect(keys('r', { altKey: true })).toBe(true)
    expect(inserted).toBe(1)
    enabled = false
    expect(keys('r', { altKey: true })).toBe(false)
    expect(inserted).toBe(1)
  })
  it('permite desfazer e refazer a conversão de um item com filhos', () => {
    open(bullets(item('a', numbered(item('filho'))), item('b')))
    caret('a', 1)
    const previous = editor.getJSON()
    ctrl(';')
    const changed = editor.getJSON()
    ctrl('z')
    expect(editor.getJSON()).toEqual(previous)
    expect(keys('Z', { ctrlKey: true, shiftKey: true })).toBe(true)
    expect(editor.getJSON()).toEqual(changed)
    ctrl('z')
    ctrl('y')
    expect(editor.getJSON()).toEqual(changed)
  })
})

describe('edição estrutural', () => {
  it('Enter divide um item e Shift+Enter mantém o marcador', () => {
    open(numbered(item('abcde'), item('próximo', bullets(item('filho')))))
    caret('abcde', 2)
    expect(keys('Enter')).toBe(true)
    expect(itemText(nodes()[0])).toEqual(['ab', 'cde', 'próximo'])
    checkCaret('cde', 0)
    caret('cde', 1)
    expect(keys('Enter', { shiftKey: true })).toBe(true)
    expect(nodes()[0].content).toHaveLength(3)
    expect(nodes()[0].content![1].content![0].content!.map((n) => n.type)).toEqual([
      'text',
      'hardBreak',
      'text',
    ])
  })
  it('exclusão de item mantém a mesma lista e a sequência dos irmãos', () => {
    open(numbered(item('A'), item('B', bullets(item('filho'))), item('C')))
    caret('B')
    const pos = editor.state.selection.$from
    editor.commands.deleteRange({ from: pos.before(2), to: pos.after(2) })
    expect(itemText(nodes()[0])).toEqual(['A', 'C'])
    expect(nodes()[0].attrs!.start).toBe(1)
    expect(editor.view.dom.querySelectorAll('ol')).toHaveLength(1)
  })
  it('Enter em item vazio encerra a lista ou sobe um nível', () => {
    open(numbered(item('A', numbered(item(''))), item('B')))
    caret('')
    expect(keys('Enter')).toBe(true)
    expect(itemText(nodes()[0])).toEqual(['A', '', 'B'])
    expect(keys('Enter')).toBe(true)
    expect(nodes().map((n) => n.type)).toEqual(['orderedList', 'paragraph', 'orderedList'])
  })
  it('Enter sugere outro item do mesmo nível e digitar confirma a numeração', () => {
    open(bullets(item('a', numbered(item('b')))))
    caret('b', 1)
    keys('Enter')
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeTruthy()
    expect(listKindAtSelection(editor.state)).toBeNull()
    editor.commands.insertContent('c')
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(itemText(nodes()[0].content![0].content![1])).toEqual(['b', 'c'])
    checkCaret('c', 1)
  })
  it('Tab e Shift+Tab movem a subárvore inteira e mantêm a seleção', () => {
    open(numbered(item('primeiro'), item('segundo', bullets(item('filho'))), item('terceiro')))
    caret('segundo', 3)
    const initial = editor.getJSON()
    expect(keys('Tab')).toBe(true)
    expect(itemText(nodes()[0])).toEqual(['primeiro', 'terceiro'])
    expect(itemText(nodes()[0].content![0].content![1])).toEqual(['segundo'])
    checkCaret('segundo', 3)
    expect(keys('Tab', { shiftKey: true })).toBe(true)
    checkCaret('segundo', 3)
    expect(editor.getJSON()).toEqual(initial)
    caret('primeiro')
    keys('Tab')
    expect(nodes()[0].content![0].attrs!.itemIndent).toBe(1)
    keys('Tab', { shiftKey: true })
    expect(editor.getJSON()).toEqual(initial)
  })
  it('mantém a contagem da lista-pai durante alterações em uma sublista mista', () => {
    open(numbered(item('A', bullets(item('a'), item('b', numbered(item('X'))))), item('B')))
    caret('a')
    ctrl(';')
    expect(itemText(nodes()[0])).toEqual(['A', 'B'])
    expect(nodes()[0].content![0].content!.map((n) => n.type)).toEqual([
      'paragraph',
      'orderedList',
      'bulletList',
    ])
    const root = editor.view.dom.querySelector('ol')!
    expect(root.querySelectorAll(':scope > li')).toHaveLength(2)
    expect(root.querySelector('ul')!.dataset.markerCycle).toBe('1')
  })
  it('altera o recuo de parágrafos sem introduzir espaços', () => {
    open(p('texto'))
    caret('texto', 1)
    keys('Tab')
    expect(nodes()[0].attrs!.indent).toBe(1)
    checkCaret('texto', 1)
    keys('Tab', { shiftKey: true })
    expect(nodes()[0].attrs!.indent).toBe(0)
  })
  it('Shift+Tab reduz um nível da linha atual e mantém o caret e o histórico', () => {
    open({ ...p('antes'), attrs: { indent: 2 } }, { ...p('depois'), attrs: { indent: 3 } })
    caret('depois', 4)
    expect(keys('Tab', { shiftKey: true })).toBe(true)
    expect(nodes().map((n) => n.attrs!.indent)).toEqual([2, 2])
    checkCaret('depois', 4)
    ctrl('z')
    expect(nodes().map((n) => n.attrs!.indent)).toEqual([2, 3])
    checkCaret('depois', 4)
  })
  it('Shift+Tab com recuo zero mantém o texto e o foco na linha', () => {
    open(p('sem recuo'))
    caret('sem recuo', 3)
    const before = editor.state.doc
    expect(keys('Tab', { shiftKey: true })).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('sem recuo', 3)
  })
  it('Shift+Tab em sublista mista sobe apenas um nível e pode ser desfeito', () => {
    open(numbered(item('A', bullets(item('B', numbered(item('C'), item('D'))))), item('E')))
    caret('C', 1)
    const before = editor.state.doc
    keys('Tab', { shiftKey: true })
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    const blocks = nodes()[0].content![0].content!
    expect(blocks.map((n) => n.type)).toEqual(['paragraph', 'bulletList', 'orderedList'])
    expect(itemText(blocks[1])).toEqual(['B'])
    expect(itemText(blocks[2])).toEqual(['C'])
    expect(itemText(blocks[2].content![0].content![1])).toEqual(['D'])
    checkCaret('C', 1)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('C', 1)
  })
  it.each([['numeração', numbered], ['bullets', bullets]] as const)(
    'a promoção preserva o recuo do pai nos itens de %s e Tab permite voltar', (_name, sublist) => {
      const owner = {
        ...item('pai'), attrs: { itemIndent: 1 },
        content: [
          { ...p('pai'), attrs: { indent: 2 } },
          sublist(item('anterior'), item('alvo', bullets(item('filho'))), item('irmão')),
        ],
      }
      open(numbered(owner, item('fim')))
      caret('irmão', 2)
      const anchor = editor.state.selection.from
      caret('alvo', 1)
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, editor.state.selection.from)))
      const original = editor.state.doc
      keys('Tab', { shiftKey: true })
      const selection = editor.state.selection
      expect(selection.anchor).toBeGreaterThan(selection.head)
      expect([selection.$from.parentOffset, selection.$to.parentOffset]).toEqual([1, 2])
      const { $from, $to } = selection
      expect([$from.node(-1).attrs.itemIndent, $to.node(-1).attrs.itemIndent]).toEqual([2, 2])
      expect($from.node(-1).lastChild?.textContent).toBe('filho')
      const promoted = editor.state.doc
      ctrl('z')
      expect(editor.state.doc.eq(original)).toBe(true)
      ctrl('y')
      expect(editor.state.doc.eq(promoted)).toBe(true)
      keys('Tab')
      expect(editor.state.doc.eq(original)).toBe(true)
    },
  )
  it('mantém o estado de tarefa ao reduzir um nível dentro de numeração', () => {
    const task = { type: 'taskItem', attrs: { checked: true }, content: [p('pronto')] }
    open(numbered(item('A', { type: 'taskList', content: [task] }), item('B')))
    caret('pronto', 3)
    keys('Tab', { shiftKey: true })
    expect(nodes().map((node) => node.type)).toEqual(['orderedList', 'taskList', 'orderedList'])
    expect(nodes()[1].content![0].attrs!.checked).toBe(true)
    expect(nodes()[2].attrs!.start).toBe(2)
    checkCaret('pronto', 3)
  })
  it('por padrão permite digitar espaços antes do conteúdo e mantém espaços internos', () => {
    open(bullets(item('a b')))
    function handlesSpace() {
      const pos = editor.state.selection.from
      return !!editor.view.someProp('handleTextInput', (fn) =>
        fn(editor.view, pos, pos, ' ', () => editor.state.tr.insertText(' ')),
      )
    }
    caret('a b')
    expect(handlesSpace()).toBe(false)
    caret('a b', 1)
    expect(handlesSpace()).toBe(false)
    editor.commands.insertContent(' ')
    expect(editor.state.doc.textContent).toBe('a  b')
  })
  it('mantém uma reserva para marcadores com três dígitos e repete os glifos em profundidade', () => {
    let subtree = item('folha')
    for (let i = 0; i < 11; i++) subtree = item(String(i), bullets(subtree))
    open({ ...numbered(subtree, item('fim')), attrs: { start: 99 } })
    const root = editor.view.dom.querySelector('ol')!
    expect(root.style.getPropertyValue('--folio-marker-digits')).toBe('3ch')
    expect([...root.querySelectorAll('ul')].map((el) => el.dataset.markerCycle)).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '0',
    ])
  })
  it('preserva a seleção de texto ao aplicar o marcador pela barra', () => {
    open(p('Texto'))
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5, 2)))
    runEditorAction(editor, 'taskList')
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe('ext')
    expect(editor.state.selection.head).toBe(from)
    expect(listKindAtSelection(editor.state)).toBe('taskList')
  })
})

describe('regressão em sequência de transformações', () => {
  it('alterna, rebaixa e promove itens em listas mistas preservando o conteúdo e o caret', async () => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open(
      p('um'),
      numbered(item('dois', bullets(item('três'), item('quatro'))), item('cinco')),
      bullets(item('seis', numbered(item('sete'), item('oito')))),
      p('nove'),
    )
    const text = editor.state.doc.textContent
    const actions = [
      'bulletList',
      'indent',
      'taskList',
      'outdent',
      'orderedList',
      'outdent',
    ] as const
    const lines = ['quatro', 'sete', 'nove', 'dois', 'três', 'oito', 'cinco', 'um', 'seis']
    for (let i = 0; i < 54; i++) {
      const line = lines[(i * 7 + Math.floor(i / 9)) % lines.length]
      const offset = i % (line.length + 1)
      caret(line, offset)
      runEditorAction(editor, actions[i % actions.length])
      expect(editor.state.doc.textContent).toBe(text)
      expect(() => editor.state.doc.check()).not.toThrow()
      checkCaret(line, offset)
      const restored = editor.schema.nodeFromJSON(
        parseMarkdown(serializeMarkdown(editor.getJSON())),
      )
      expect(restored.eq(editor.state.doc)).toBe(true)
    }
  })
})

describe('movimentação por Alt e setas', () => {
  const alt = (key: string) => keys(key, { altKey: true })
  it('troca o primeiro item com um título e reúne a numeração original na volta', () => {
    open({ type: 'heading', attrs: { level: 2 }, content: p('Cabeçalho').content },
      { ...numbered(item('Início', bullets(item('Filho'))), item('Seguinte')), attrs: { start: 7 } })
    const original = editor.state.doc
    caret('Início', 1)
    const from = editor.state.selection.from
    editor.commands.setTextSelection({ from: from + 3, to: from })
    alt('ArrowUp')
    expect(nodes().map(n => n.type)).toEqual(['orderedList', 'heading', 'orderedList'])
    expect(nodes()[0].attrs!.start).toBe(7)
    expect(nodes()[2].attrs!.start).toBe(8)
    expect(editor.state.doc.textContent).toBe('InícioFilhoCabeçalhoSeguinte')
    expect(editor.state.selection.anchor - editor.state.selection.head).toBe(3)
    alt('ArrowDown')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.head).toBe(from)
    ctrl('z')
    expect(nodes()[0].type).toBe('orderedList')
    ctrl('y')
    expect(editor.state.doc.eq(original)).toBe(true)
  })
  it('troca um parágrafo só com o item vizinho e preserva as quebras independentes', () => {
    open({ ...numbered(item('A'), item('B')), attrs: { start: 9 } }, p('P'),
      bullets(item('C'), item('D')), numbered(item('Reinício')))
    const original = editor.state.doc
    caret('P', 1)
    alt('ArrowUp')
    expect(editor.state.doc.textContent).toBe('APBCDReinício')
    expect(nodes()[2].attrs!.start).toBe(10)
    checkCaret('P', 1)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.textContent).toBe('APBCDReinício')
    checkCaret('P', 1)
    alt('ArrowDown')
    expect(editor.state.doc.eq(original)).toBe(true)
    alt('ArrowDown')
    expect(editor.state.doc.textContent).toBe('ABCPDReinício')
    checkCaret('P', 1)
    alt('ArrowUp')
    expect(editor.state.doc.eq(original)).toBe(true)
    caret('B', 1)
    alt('ArrowDown')
    alt('ArrowDown')
    expect(editor.state.doc.textContent).toBe('APCBDReinício')
    expect(nodes()[3].attrs!.start).toBe(10)
    alt('ArrowUp')
    alt('ArrowUp')
    expect(editor.state.doc.eq(original)).toBe(true)
  })
  it('uma linha inteira de tarefa marcada conserva seleção, checkbox e filhos ao atravessar um parágrafo', () => {
    const task: JSONContent = {
      type: 'taskItem', attrs: { checked: true }, content: [p('Concluída'), bullets(item('Anexo'))],
    }
    open({ type: 'taskList', content: [task] }, p('Próxima'))
    caret('Concluída')
    const start = editor.state.selection.from
    editor.commands.setTextSelection({ from: start + 'Concluída'.length, to: start })
    const original = editor.state.doc
    alt('ArrowDown')
    expect(nodes()[1].content![0].attrs!.checked).toBe(true)
    expect(editor.state.doc.textContent).toBe('PróximaConcluídaAnexo')
    const selection = editor.state.selection
    expect(editor.state.doc.textBetween(selection.from, selection.to)).toBe('Concluída')
    expect(selection.head).toBeLessThan(selection.anchor)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.head).toBe(start)
    ctrl('y')
    expect(editor.state.selection.eq(selection)).toBe(true)
  })
  it('uma seleção entre parágrafo e item troca com o irmão seguinte e mantém os limites do texto', () => {
    open(p('Antes'), p('Livre'), numbered(item('Primeiro'), item('Segundo')), p('Fim'))
    const original = editor.state.doc
    caret('Primeiro', 3)
    const anchor = editor.state.selection.from
    caret('Livre', 1)
    editor.commands.setTextSelection({ from: anchor, to: editor.state.selection.from })
    alt('ArrowDown')
    expect(editor.state.doc.textContent).toBe('AntesSegundoLivrePrimeiroFim')
    let selection = editor.state.selection
    expect(editor.state.doc.textBetween(selection.from, selection.to, '|')).toBe('ivre|Pri')
    expect(selection.head).toBeLessThan(selection.anchor)
    alt('ArrowUp')
    expect(editor.state.doc.eq(original)).toBe(true)
    selection = editor.state.selection
    expect(selection.anchor).toBe(anchor)
    expect(editor.state.doc.textBetween(selection.from, selection.to, '|')).toBe('ivre|Pri')
  })
  const image: JSONContent = { type: 'image', attrs: { src: 'https://example.org/image.png', alt: 'Descrição', title: 'Legenda' } }
  const card: JSONContent = { type: 'youtubeCard', attrs: { videoId: 'abcdefghijk', title: 'Aula' } }
  const rule: JSONContent = { type: 'horizontalRule' }
  const raw: JSONContent = { type: 'rawMarkdown', attrs: { source: '> [!NOTE]\n> anotação\n' } }
  function selectObject(type: string) {
    let start = -1
    editor.state.doc.descendants((node, pos) => { if (node.type.name === type) start = pos })
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, start)))
    return (editor.state.selection as NodeSelection).node
  }
  const objectMoves = [image, card, rule, raw].flatMap(object =>
    [false, true].map(marked => ({ object, type: object.type, marked })))
  it.each(objectMoves)(
    'move o objeto selecionado $type com marcador=$marked', ({ object, marked }) => {
      const block = object === image ? { type: 'paragraph', content: [image] } : object
      const list = object === rule || object === raw ? bullets : numbered
      const row = marked ? list({ type: 'listItem', content: object === image ? [block] : [p(), block] }) : block
      open(p('Antes'), row, p('Depois'))
      const original = editor.state.doc
      const node = selectObject(object.type!)
      alt('ArrowUp')
      expect(nodes()[0].type).toBe(row.type)
      expect(nodes()[1].content![0].text).toBe('Antes')
      expect((editor.state.selection as NodeSelection).node.eq(node)).toBe(true)
      alt('ArrowDown')
      expect(editor.state.doc.eq(original)).toBe(true)
      alt('ArrowDown')
      expect(nodes()[1].content![0].text).toBe('Depois')
      expect((editor.state.selection as NodeSelection).node.eq(node)).toBe(true)
      ctrl('z')
      expect(editor.state.doc.eq(original)).toBe(true)
    },
  )
  it('um cartão após texto move entre os blocos de continuação sem substituir a linha do marcador', () => {
    open(bullets(item('Pai', p('Detalhes'), card), item('Vizinho')))
    const node = selectObject('youtubeCard')
    alt('ArrowUp')
    const after = editor.state.doc
    expect(nodes()[0].content![0].content!.map(n => n.type)).toEqual(['paragraph', 'youtubeCard', 'paragraph'])
    expect((editor.state.selection as NodeSelection).node.eq(node)).toBe(true)
    alt('ArrowUp')
    expect(editor.state.doc.eq(after)).toBe(true)
    alt('ArrowDown')
    expect(nodes()[0].content![0].content![2].type).toBe('youtubeCard')
  })
  it.each([false, true])('move o bloco de código com o caret na segunda linha, em lista=%s', marked => {
    const source = 'const a = 1\nconsole.log(a)'
    const code: JSONContent = { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: source }] }
    const blocks = [p('Antes'), code, p('Depois')]
    if (marked) open(bullets(item('Exemplo', ...blocks)))
    else open(...blocks)
    const original = editor.state.doc
    const offset = source.indexOf('log')
    caret(source, offset)
    alt('ArrowDown')
    expect(editor.state.doc.textContent.endsWith('AntesDepois' + source)).toBe(true)
    checkCaret(source, offset)
    expect(editor.state.selection.$head.parent.attrs.language).toBe('javascript')
    alt('ArrowUp')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret(source, offset)
  })
  it('move o item inteiro de código Markdown através do título com o cursor dentro do código', () => {
    const markdown = '# Exemplo\n\n- ~~~js\n  const a = 1\n  console.log(a)\n  ~~~\n- Seguinte\n'
    open(...parseMarkdown(markdown).content!)
    const original = editor.state.doc
    expect(nodes()[1].content![0].content!.map(child => child.type)).toEqual(['paragraph', 'codeBlock'])
    const source = 'const a = 1\nconsole.log(a)'
    const offset = source.indexOf('log') + 1
    caret(source, offset)
    alt('ArrowUp')
    expect(nodes().map(node => node.type)).toEqual(['bulletList', 'heading', 'bulletList'])
    expect(editor.state.doc.firstChild!.firstChild!.eq(original.lastChild!.firstChild!)).toBe(true)
    checkCaret(source, offset)
    alt('ArrowDown')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret(source, offset)
  })
  it('código inline acompanha o parágrafo que contém o cursor', () => {
    open(p('Vizinho'), { type: 'paragraph', content: [
      { type: 'text', text: 'Use ' }, { type: 'text', text: 'git status', marks: [{ type: 'code' }] },
    ] })
    const original = editor.state.doc
    caret('Use git status', 6)
    alt('ArrowUp')
    expect(editor.state.doc.firstChild!.eq(original.lastChild!)).toBe(true)
    checkCaret('Use git status', 6)
    alt('ArrowDown')
    expect(editor.state.doc.eq(original)).toBe(true)
  })
  it('move o item completo, renumera e mantém seleção e histórico', () => {
    open(numbered(item('A'), item('B', bullets(item('filho'))), item('C')))
    caret('B', 1)
    editor.commands.toggleItalic()
    alt('ArrowUp')
    expect(itemText(nodes()[0])).toEqual(['B', 'A', 'C'])
    expect(itemText(nodes()[0].content![0].content![1])).toEqual(['filho'])
    checkCaret('B', 1)
    expect(editor.isActive('italic')).toBe(true)
    ctrl('z')
    expect(itemText(nodes()[0])).toEqual(['A', 'B', 'C'])
    ctrl('y')
    expect(itemText(nodes()[0])).toEqual(['B', 'A', 'C'])
    checkCaret('B', 1)
    expect(editor.isActive('italic')).toBe(true)
    alt('ArrowDown')
    expect(itemText(nodes()[0])).toEqual(['A', 'B', 'C'])
    checkCaret('B', 1)
  })
  it('troca parágrafos adjacentes e mantém a direção da seleção entre linhas', () => {
    open(p('um'), p('dois'), p('três'), p('quatro'))
    caret('dois', 1)
    const head = editor.state.selection.head
    caret('três', 2)
    const anchor = editor.state.selection.head
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, head)),
    )
    const prev = editor.state.doc.textBetween(head, anchor, '|')
    alt('ArrowDown')
    expect(editor.state.doc.textContent).toBe('umquatrodoistrês')
    const sel = editor.state.selection
    expect(sel.anchor).toBeGreaterThan(sel.head)
    expect(editor.state.doc.textBetween(sel.from, sel.to, '|')).toBe(prev)
    expect(alt('ArrowDown')).toBe(true)
    expect(editor.state.doc.textContent).toBe('umquatrodoistrês')
    expect(editor.state.doc.content.content.map(node => node.textContent)).toEqual(['um', 'quatro', '', 'dois', 'três'])
    expect(editor.state.selection.anchor).toBeGreaterThan(editor.state.selection.head)
  })
  it('para no topo e abre uma linha comum antes do último parágrafo ao descer', () => {
    open(p('um'), bullets(item('dois', numbered(item('três')))), p('quatro'))
    caret('um', 1)
    const previous = editor.state.doc
    expect(alt('ArrowUp')).toBe(true)
    expect(editor.state.doc).toBe(previous)
    checkCaret('um', 1)
    caret('quatro', 1)
    expect(alt('ArrowDown')).toBe(true)
    expect(editor.state.doc.childCount).toBe(4)
    expect(editor.state.doc.child(1).eq(previous.child(1))).toBe(true)
    expect(editor.state.doc.child(2).eq(editor.schema.nodes.paragraph.create())).toBe(true)
    checkCaret('quatro', 1)
  })

  describe('movimentação de um intervalo explícito', () => {
    function selectText(first: string, start: number, last: string, end: number) {
      caret(first, start)
      const anchor = editor.state.selection.anchor
      caret(last, end)
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, editor.state.selection.head)))
    }

    it('exclui a linha preenchida quando a seleção termina antes de seu primeiro caractere', () => {
      open(p('Antes'), p('Um'), p('Dois'), p('Seguinte'), p('Fim'))
      selectText('Um', 1, 'Seguinte', 0)
      alt('ArrowDown')
      expect(textColumns().map(([value]) => value)).toEqual(['Antes', 'Seguinte', 'Um', 'Dois', 'Fim'])
      expect(editor.state.selection.$head.parent.textContent).toBe('Dois')
      expect(editor.state.selection.$head.parentOffset).toBe(4)
      alt('ArrowDown')
      expect(textColumns().map(([value]) => value)).toEqual(['Antes', 'Seguinte', 'Fim', 'Um', 'Dois'])
    })

    it.each([true, false])('move até o último marcador selecionado, mesmo com a preferência de filhos em %s', include => {
      openWithShortcuts({ includeListDescendants: () => include },
        p('Antes'), p('Texto'), numbered(item('Pai', bullets(item('Filha')))), p('Fim'))
      selectText('Pai', 1, 'Texto', 2)
      alt('ArrowRight')
      expect(textColumns()).toEqual([['Antes', 0], ['Texto', 1], ['Pai', 2], ['Filha', 2], ['Fim', 0]])
      alt('ArrowLeft')
      expect(textColumns()).toEqual([['Antes', 0], ['Texto', 0], ['Pai', 1], ['Filha', 2], ['Fim', 0]])
      const markup = (text: string) => {
        const item = [...editor.view.dom.querySelectorAll('li')].find(el => el.firstChild?.textContent === text)
        return item?.parentElement?.tagName
      }
      alt('ArrowDown')
      expect(textColumns()).toEqual([['Antes', 0], ['Filha', 2], ['Texto', 0], ['Pai', 1], ['Fim', 0]])
      expect([markup('Pai'), markup('Filha')]).toEqual(['OL', 'UL'])
      const { $anchor, $head } = editor.state.selection
      expect([$anchor.parent.textContent, $anchor.parentOffset]).toEqual(['Pai', 1])
      expect([$head.parent.textContent, $head.parentOffset]).toEqual(['Texto', 2])
    })

    it('mantém os extremos de mídia, os vazios internos e o histórico quando o vídeo recebe um contêiner de recuo', () => {
      open(p('Antes'), { type: 'paragraph', content: [image] }, { ...p(), attrs: { indent: 3 } },
        card, p('Depois'))
      selectObject('image')
      const imagePos = editor.state.selection.from
      selectObject('youtubeCard')
      const videoEnd = editor.state.selection.to
      editor.view.dispatch(editor.state.tr.setSelection(MediaRangeSelection.create(editor.state.doc, videoEnd, imagePos)))
      const original = editor.state
      for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
        alt(key)
        const range = editor.state.selection
        expect(range).toBeInstanceOf(MediaRangeSelection)
        expect(range.$anchor.nodeBefore?.type.name).toBe('youtubeCard')
        expect(range.$head.nodeAfter?.type.name).toBe('image')
        const indent = Number(key === 'ArrowRight' || key === 'ArrowDown')
        expect(range.$head.parent.attrs.indent).toBe(indent)
        expect(textColumns()).toContainEqual(['', 3 + indent])
        expect(editor.state.doc.lastChild!.textContent === 'Depois').toBe(key === 'ArrowRight' || key === 'ArrowUp')
      }
      for (let i = 0; i < 4; i++) ctrl('z')
      expect(editor.state.doc.eq(original.doc)).toBe(true)
      expect(editor.state.selection.eq(original.selection)).toBe(true)
    })

    it('separa e conserva parágrafos de uma citação parcialmente selecionada', () => {
      open({ type: 'blockquote', content: [p('Um'), p('Dois')] }, p('Fora'), p('Fim'))
      selectText('Dois', 2, 'Fora', 2)
      alt('ArrowRight')
      expect(textColumns()).toEqual([['Um', 0], ['Dois', 1], ['Fora', 1], ['Fim', 0]])
      alt('ArrowDown')
      expect(textColumns()).toEqual([['Um', 0], ['Fim', 0], ['Dois', 1], ['Fora', 1]])
      expect(nodes().map(n => n.type)).toEqual(['blockquote', 'paragraph', 'blockquote', 'paragraph'])
      expect(editor.state.selection.$anchor.parent.textContent).toBe('Dois')
      expect(editor.state.selection.$head.parent.textContent).toBe('Fora')
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
    })

    it.each([false, true])('uma faixa inteiramente citada atravessa a borda da citação com margem=%s', wrapped => {
      const quote = { type: 'blockquote', content: [p('Um'), p('Dois'), p('Três')] }
      const block = wrapped ? { type: 'unmarkedItem', attrs: { itemIndent: 2 }, content: [p(), quote] } : quote
      open(p('Antes'), block, p('Fim'))
      selectText('Dois', 2, 'Três', 3)
      alt('ArrowDown')
      const margin = wrapped ? 2 : 0
      expect(textColumns().filter(([text]) => text)).toEqual([['Antes', 0], ['Um', margin], ['Fim', 0],
        ['Dois', margin], ['Três', margin]])
      expect(nodes().map(n => n.type)).toEqual(['paragraph', block.type, 'paragraph', block.type])
      expect(editor.state.selection.$anchor.parentOffset).toBe(2)
      expect(editor.state.selection.$head.parentOffset).toBe(3)
    })

    it('recuo da página inteira preserva a seleção e para como grupo na margem', () => {
      open(p('Texto'), { ...p('Detalhe'), attrs: { indent: 2 } })
      editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)))
      const original = editor.state.doc
      alt('ArrowLeft')
      expect(editor.state.doc).toBe(original)
      alt('ArrowRight')
      expect(textColumns()).toEqual([['Texto', 1], ['Detalhe', 3]])
      expect(editor.state.selection).toBeInstanceOf(AllSelection)
      alt('ArrowUp')
      alt('ArrowLeft')
      expect(editor.state.doc.eq(original)).toBe(true)
      expect(editor.state.selection).toBeInstanceOf(AllSelection)
      alt('ArrowDown')
      expect(textColumns()).toEqual([['', 0], ['Texto', 0], ['Detalhe', 2]])
      expect(editor.state.selection.from).toBe(editor.state.doc.firstChild!.nodeSize)
      expect(editor.state.selection.to).toBe(editor.state.doc.content.size)
      alt('ArrowLeft')
      expect(textColumns()).toEqual([['', 0], ['Texto', 0], ['Detalhe', 2]])
    })
  })
  it.each(['parágrafo', 'título', 'numeral', 'bullet'])('o ramo de um %s inclui linhas soltas e marcadas pelo recuo', kind => {
    const root = kind === 'numeral' ? numbered(item('Ideias')) : kind === 'bullet' ? bullets(item('Ideias'))
      : kind === 'título' ? { type: 'heading', attrs: { level: 2 }, content: p('Ideias').content } : p('Ideias')
    const child = (name: string, indent: number) => ({ ...p(name), attrs: { indent } })
    open(root, child('Primeira', 1), child('Neta', 2), child('Outra', 1),
      numbered({ ...item('Com número'), attrs: { itemIndent: 1 } }), child('Última', 1), p('Fora'))
    caret('Ideias', 3)
    const original = editor.state.doc
    const rows = textColumns()
    alt('ArrowDown')
    expect(textColumns()).toEqual([rows.at(-1), ...rows.slice(0, -1)])
    checkCaret('Ideias', 3)
    const moved = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(moved)).toBe(true)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(moved)))
    expect(textColumns()).toEqual([rows.at(-1), ...rows.slice(0, -1)])
  })
  describe('linhas vazias delimitam o ramo', () => {
    const recuada = (text: string, indent: number) => ({ ...p(text), attrs: { indent } })

    it.each(['', '  \t '])('atravessa a primeira linha em branco (%j) e deixa as linhas seguintes paradas', espaco => {
      open(p('Raiz'), recuada('Filha', 1), recuada(espaco, 2), recuada('Outra', 1), recuada('', 1), p('Fim'))
      const [root, first, interior, last, separator, end] = nodes()
      caret('Raiz', 2)
      alt('ArrowDown')
      expect(nodes()).toEqual([interior, root, first, last, separator, end])
      checkCaret('Raiz', 2)
    })

    it('move a imagem selecionada um passo por vez sem levar a imagem além do separador', () => {
      open({ type: 'paragraph', content: [image] }, recuada('', 1), recuada('', 2),
        { ...recuada('', 2), content: [{ ...image, attrs: { ...image.attrs, alt: 'Segunda' } }] })
      const [picture, blank, nextBlank, other] = nodes()
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)))
      const selected = (editor.state.selection as NodeSelection).node
      const gesture: OutlineGesture = {}
      moveLine(editor, 1, gesture)
      expect(nodes()).toEqual([blank, picture, nextBlank, other])
      moveLine(editor, 1, gesture)
      expect(nodes()).toEqual([blank, nextBlank, picture, other])
      expect((editor.state.selection as NodeSelection).node.eq(selected)).toBe(true)
    })

    it('uma linha vazia se move sozinha mesmo que o Markdown lhe atribua uma sublista', () => {
      open(p('Antes'), bullets(item('', numbered(item('Abaixo')))), p('Fim'))
      const [before, blank, below, end] = textColumns()
      caret('')
      alt('ArrowDown')
      expect(textColumns()).toEqual([before, below, blank, end])
      checkCaret('', 0)
    })

    it('encontra o separador dentro da sublista e recua apenas as linhas anteriores', () => {
      open(bullets(item('Raiz', numbered(item('Filha'), item(''), item('Abaixo')))), p('Fim'))
      const [root, child, blank, below, end] = textColumns()
      caret('Raiz', 2)
      alt('ArrowRight')
      expect(textColumns()).toEqual([[root[0], root[1] + 1], [child[0], child[1] + 1], blank, below, end])
      checkCaret('Raiz', 2)
    })

    it('move o pai e a primeira filha através do marcador vazio da sublista', () => {
      open(bullets(item('Raiz', numbered(item('Filha'), item(''), item('Abaixo')))), p('Fim'))
      const original = editor.state.doc
      const [root, child, blank, below, end] = textColumns()
      caret('Raiz', 2)
      alt('ArrowDown')
      expect(textColumns()).toEqual([blank, root, child, below, end])
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
      ctrl('z')
      expect(editor.state.doc.eq(original)).toBe(true)
      checkCaret('Raiz', 2)
    })

    it('leva o vazio que encerra a seleção explícita e atravessa apenas o vazio seguinte', () => {
      open(p('Raiz'), recuada('Filha', 1), recuada('', 2), recuada('', 1), p('Fim'))
      const [root, child, selected, separator, end] = nodes()
      caret('Raiz', 2)
      const from = editor.state.selection.from
      caret('')
      editor.commands.setTextSelection({ from, to: editor.state.selection.to })
      const original = editor.state
      alt('ArrowDown')
      expect(nodes()).toEqual([separator, root, child, selected, end])
      const { $anchor, $head } = editor.state.selection
      expect([$anchor.parent.textContent, $anchor.parentOffset]).toEqual(['Raiz', 2])
      expect([$head.parent.toJSON(), $head.parentOffset]).toEqual([selected, 0])
      ctrl('z')
      expect(editor.state.doc.eq(original.doc)).toBe(true)
      expect(editor.state.selection.eq(original.selection)).toBe(true)
    })

    it.each([
      { kind: 'imagem', row: { ...recuada('', 1), content: [image] } },
      { kind: 'vídeo', row: { type: 'unmarkedItem', attrs: { itemIndent: 1 }, content: [p(), card] } },
      { kind: 'linha horizontal', row: bullets({ ...item('', { type: 'horizontalRule' }), attrs: { itemIndent: 1 } }) },
    ])('preserva a filha que contém apenas $kind', ({ row }) => {
      open(p('Raiz'), row, recuada('', 1), p('Fim'))
      const [root, child, separator, end] = nodes()
      caret('Raiz', 1)
      alt('ArrowDown')
      expect(nodes()).toEqual([separator, root, child, end])
      checkCaret('Raiz', 1)
    })
  })
  it('o ramo guardado atravessa novas linhas recuadas sem incorporá-las, inclusive após inverter a direção', () => {
    const child = (text: string) => ({ ...p(text), attrs: { indent: 2 } })
    open(bullets(item('aah')), child('Minha filha'), p('Vizinha'),
      child('Outra filha'), child('Mais uma'), p('Fim'))
    const gesture: OutlineGesture = {}
    const order = () => textColumns().map(([name]) => name)
    caret('aah', 1)
    expect(moveLine(editor, -1, gesture)).toBe(false)
    expect(gesture.lineCount).toBe(2)
    moveLine(editor, 1, gesture)
    expect(order()).toEqual(['Vizinha', 'aah', 'Minha filha', 'Outra filha', 'Mais uma', 'Fim'])
    moveLine(editor, 1, gesture)
    expect(order()).toEqual(['Vizinha', 'Outra filha', 'aah', 'Minha filha', 'Mais uma', 'Fim'])
    moveLine(editor, -1, gesture)
    expect(order()).toEqual(['Vizinha', 'aah', 'Minha filha', 'Outra filha', 'Mais uma', 'Fim'])
    const next: OutlineGesture = {}
    moveLine(editor, 1, next)
    expect(next.lineCount).toBe(4)
    expect(order()).toEqual(['Vizinha', 'Fim', 'aah', 'Minha filha', 'Outra filha', 'Mais uma'])
    checkCaret('aah', 1)
  })
  it.each([
    { kind: 'bulletList', indent: 'itemIndent' }, { kind: 'orderedList', indent: 'itemIndent' },
    { kind: 'bulletList', indent: 'lineIndent' }, { kind: 'orderedList', indent: 'lineIndent' },
  ])('os irmãos de $kind formam um ramo pelo recuo local $indent', ({ kind, indent }) => {
    const row = (text: string, offset: number) => ({
      ...item(text), attrs: { [indent]: offset, markerStyle: kind === 'orderedList' ? 'decimal' : 'disc' },
    })
    open({ type: kind, content: [row('abc', 0), row('def', 2), row('ghi', 1), row('Fim', 0), row('Fora', 0)] })
    const initial = textColumns()
    expect(initial).toEqual([['abc', 1], ['def', 3], ['ghi', 2], ['Fim', 1], ['Fora', 1]])
    caret('abc', 1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['Fim', 1], ['abc', 1], ['def', 3], ['ghi', 2], ['Fora', 1]])
    checkCaret('abc', 1)
    ctrl('z')
    expect(textColumns()).toEqual(initial)
    caret('def', 1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['abc', 1], ['ghi', 2], ['def', 3], ['Fim', 1], ['Fora', 1]])
    checkCaret('def', 1)
    alt('ArrowUp')
    expect(textColumns()).toEqual(initial)
  })
  it.each(['bulletList', 'orderedList'] as const)('o primeiro filho de %s passa acima do próprio pai', kind => {
    const ordered = kind === 'orderedList'
    const branch = { ...item('def', bullets(item('Descendente'))), attrs: { markerStyle: ordered ? 'upper-roman' : 'square' } }
    const sublist = { type: kind, attrs: ordered ? { start: 7 } : {}, content: [branch, item('Irmão')] }
    open(numbered({ ...item('abc', sublist), attrs: { itemIndent: 1 } }, item('ghi')))
    const original = editor.state.doc
    caret('def')
    const start = editor.state.selection.from
    editor.commands.setTextSelection({ from: start + 3, to: start + 1 })
    const previousSelection = editor.state.selection
    alt('ArrowUp')
    expect(textColumns()).toEqual([['def', 3], ['Descendente', 4], ['abc', 2], ['Irmão', 3], ['ghi', 1]])
    const { selection, doc } = editor.state
    expect(doc.textBetween(selection.from, selection.to)).toBe('ef')
    expect(selection.$anchor.parentOffset).toBe(3)
    expect(selection.$head.parentOffset).toBe(1)
    const marker = editor.view.nodeDOM(selection.$head.before(-1)) as HTMLElement
    expect(marker.dataset.listMarker).toBe(ordered ? 'VII.' : '▪')
    expect(selection.$head.node(-1).textContent).toBe('defDescendente')
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.eq(previousSelection)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(doc)))
    expect(editor.state.doc.eq(doc)).toBe(true)
    caret('def', 2)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['abc', 2], ['def', 3], ['Descendente', 4], ['Irmão', 3], ['ghi', 1]])
    checkCaret('def', 2)
  })
  it('conserva o marcador jurídico herdado ao sair do item que define o modelo', () => {
    const sublist = { ...numbered(item('def')), attrs: { start: 7 } }
    open({ ...numbered(item('abc', sublist)), attrs: { listFormat: encodeListFormat(LEGAL_LIST_FORMAT) } })
    caret('def', 1)
    alt('ArrowUp')
    expect(textColumns()).toEqual([['def', 2], ['abc', 1]])
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe('g)')
  })
  it('mantém listas de níveis diferentes separadas quando seus ordinais coincidem na fronteira', () => {
    const sublist = { ...numbered(item('Filho')), attrs: { start: 7 } }
    open({ ...numbered(item('Pai', sublist), item('Outro')), attrs: { start: 8 } })
    const original = editor.state.doc
    caret('Filho', 2)
    alt('ArrowUp')
    expect(nodes().map(list => list.attrs!.start)).toEqual([7, 8])
    expect(textColumns()).toEqual([['Filho', 2], ['Pai', 1], ['Outro', 1]])
    alt('ArrowDown')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Filho', 2)
  })
  it.each([image, card])('o objeto $type selecionado atravessa o pai junto com o marcador', media => {
    const content = media === card ? [p(), card] : [{ type: 'paragraph', content: [image] }]
    open(numbered(item('abc', bullets({ type: 'listItem', content }))))
    const original = editor.state.doc
    const selected = selectObject(media.type!)
    alt('ArrowUp')
    expect(textColumns()).toEqual([['', 2], ['abc', 1]])
    expect((editor.state.selection as NodeSelection).node.eq(selected)).toBe(true)
    expect(editor.view.dom.querySelector('li')?.dataset.listMarker).toBe('◦')
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect((editor.state.selection as NodeSelection).node.eq(selected)).toBe(true)
  })
  it('o último neto passa pelo item do nível inicial e pelo parágrafo seguinte sem perder o ramo', () => {
    open(numbered(item('Topo', bullets(item('abc', numbered(item('def', p('Detalhes'), card, bullets(item('Filho'))))))),
      item('ghi')), p('Fim'))
    caret('def', 2)
    const branch = editor.state.selection.$head.node(-1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['Topo', 1], ['abc', 2], ['ghi', 1], ['def', 3],
      ['Detalhes', 3], ['Filho', 4], ['Fim', 0]])
    checkCaret('def', 2)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['Topo', 1], ['abc', 2], ['ghi', 1], ['Fim', 0], ['def', 3],
      ['Detalhes', 3], ['Filho', 4]])
    expect(editor.state.selection.$head.node(-1).content.eq(branch.content)).toBe(true)
    checkCaret('def', 2)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['Topo', 1], ['abc', 2], ['ghi', 1], ['Fim', 0], ['', 0], ['def', 3],
      ['Detalhes', 3], ['Filho', 4]])
    checkCaret('def', 2)
    const moved = editor.state.doc
    editor.commands.setContent(parseMarkdown(serializeMarkdown(moved)))
    expect(editor.state.doc.eq(moved)).toBe(true)
  })
  it.each([1, 2])('uma sublinha de recuo igual ou menor permanece independente (recuo próprio %i)', indent => {
    const owner = { type: 'listItem', attrs: { lineIndent: indent }, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'def' }, image] }, bullets(item('ghi')),
    ] }
    open(numbered(item('abc'), owner, item('Fim')))
    caret('def', 1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['abc', 1], ['ghi', 2], ['def', 1 + indent], ['Fim', 1]])
    expect(editor.state.selection.$head.parent.lastChild!.attrs.alt).toBe('Descrição')
    checkCaret('def', 1)
  })
  it.each(['ArrowDown', 'ArrowUp'])('uma continuação imediatamente menos recuada fica no lugar ao mover com %s', key => {
    const owner = { ...item('def', p('Nota'), bullets(item('Interno'))), attrs: { lineIndent: 2 } }
    open(numbered(item('abc'), owner, item('Fim')))
    caret('def', 1)
    alt(key)
    const first = key === 'ArrowUp'
      ? [['def', 3], ['abc', 1], ['Nota', 1]]
      : [['abc', 1], ['Nota', 1], ['def', 3]]
    expect(textColumns()).toEqual([...first, ['Interno', 2], ['Fim', 1]])
    checkCaret('def', 1)
  })
  it('leva a continuação no mesmo recuo até a sublista que fica para trás', () => {
    const shallow = { ...item('ghi'), attrs: { lineIndent: -2 } }
    const owner = { ...item('def', p('Nota'), card, bullets(shallow)), attrs: { itemIndent: 2 } }
    open(numbered(item('abc'), owner, item('Fim')))
    caret('def', 1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['abc', 1], ['ghi', 2], ['def', 3], ['Nota', 3], ['Fim', 1]])
    const moved = editor.state.selection.$head.node(-1)
    expect(moved.content.content.map(child => child.type.name)).toEqual(['paragraph', 'paragraph', 'youtubeCard'])
    expect(moved.lastChild!.attrs.title).toBe('Aula')
    checkCaret('def', 1)
  })
  it.each([
    card,
    { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'x = 1' }] },
    { type: 'blockquote', content: [p('Citação')] },
  ])('conserva a coluna do bloco $type que fica ao mover só o marcador acima dele', object => {
    const owner = { ...item('def', object), attrs: { lineIndent: 2 } }
    open(numbered(item('abc'), owner, item('Fim')))
    const original = editor.state.doc
    const find = () => {
      let pos = -1
      editor.state.doc.descendants((node, index) => {
        if (node.type.name === object.type) pos = index
      })
      return editor.state.doc.resolve(pos)
    }
    const source = find().nodeAfter!
    caret('def', 1)
    alt('ArrowUp')
    checkCaret('def', 1)
    const moved = editor.state.doc
    const verify = () => {
      const $object = find()
      expect($object.parent.type.name).toBe('unmarkedItem')
      expect($object.nodeAfter!.eq(source)).toBe(true)
      expect(lineDepth($object, $object.nodeAfter!)).toBe(1)
      expect(editor.view.dom.querySelector('[data-notarium=unmarked-item] > [data-media-head]')).not.toBeNull()
    }
    verify()
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(moved)).toBe(true)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(moved)))
    verify()
  })
  it('leva todos os descendentes quando o primeiro filho é mais recuado, inclusive um filho com recuo menor', () => {
    const deeper = { ...item('Filho'), attrs: { lineIndent: 1 } }
    const shallow = { ...item('Último'), attrs: { lineIndent: -1 } }
    const owner = { ...item('def', bullets(deeper, shallow)), attrs: { lineIndent: 1 } }
    open(numbered(item('abc'), owner, item('ghi')))
    caret('def', 1)
    alt('ArrowDown')
    expect(textColumns()).toEqual([['abc', 1], ['ghi', 1], ['def', 2], ['Filho', 3], ['Último', 1]])
    expect(editor.state.selection.$head.node(-1).textContent).toBe('defFilhoÚltimo')
    checkCaret('def', 1)
  })
  it('Alt+esquerda e direita chamam os mesmos comandos de recuo', () => {
    open(p('A'), numbered(item('B'), item('C')))
    caret('A', 1)
    alt('ArrowRight')
    expect(nodes()[0].attrs!.indent).toBe(1)
    alt('ArrowLeft')
    expect(nodes()[0].attrs!.indent).toBe(0)
    caret('C', 1)
    alt('ArrowRight')
    expect(itemText(nodes()[1].content![0].content![1])).toEqual(['C'])
    alt('ArrowLeft')
    expect(itemText(nodes()[1])).toEqual(['B', 'C'])
    expect(
      keyboardAction(
        new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, ctrlKey: true }),
      ),
    ).toBeNull()
    checkCaret('C', 1)
  })
})

describe('composição do ramo durante Alt', () => {
  function openBranch() {
    const indented = (text: string) => ({ ...p(text), attrs: { indent: 2 } })
    open(p('Raiz'), indented('Filha'), p('Vizinha'), indented('Recém-encontrada'), p('Fim'))
    caret('Raiz', 2)
    keys('Alt', { altKey: true })
    keys('ArrowDown', { altKey: true })
    expect(editor.state.doc.textContent).toBe('VizinhaRaizFilhaRecém-encontradaFim')
  }
  it('soltar a seta e atualizar a interface conserva o ramo enquanto Alt continua pressionado', () => {
    openBranch()
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', altKey: true }))
    editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false))
    keys('ArrowDown', { altKey: true, repeat: true })
    expect(editor.state.doc.textContent).toBe('VizinhaRecém-encontradaRaizFilhaFim')
    checkCaret('Raiz', 2)
  })
  it.each(['soltar Alt fora do editor', 'sair da janela', 'clicar novamente'])('%s encerra o gesto', reason => {
    openBranch()
    if (reason === 'soltar Alt fora do editor') window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }))
    if (reason === 'sair da janela') window.dispatchEvent(new Event('blur'))
    if (reason === 'clicar novamente') window.dispatchEvent(new Event('pointerdown'))
    keys('ArrowDown', { altKey: true })
    expect(editor.state.doc.textContent).toBe('VizinhaFimRaizFilhaRecém-encontrada')
    checkCaret('Raiz', 2)
  })
  it('respeita um novo ponto de edição escolhido durante o gesto', () => {
    openBranch()
    caret('Recém-encontrada', 1)
    keys('ArrowDown', { altKey: true })
    expect(editor.state.doc.textContent).toBe('VizinhaRaizFilhaFimRecém-encontrada')
    checkCaret('Recém-encontrada', 1)
  })
})

describe('linha sem marcador entre duas sublistas', () => {
  it.each(['.', ';'])(
    'remove e recoloca o marcador com Ctrl+%s após salvar e reabrir',
    async (key) => {
      const { serializeMarkdown, parseMarkdown } = await import('../src/editor/codec')
      const sublist = key === '.' ? bullets : numbered
      open(numbered(item('pai', sublist(item('A'), item('B'), item('C'))), item('fim')))
      const original = editor.state.doc
      caret('B', 1)
      ctrl(key)
      checkCaret('B', 1)
      expect(listKindAtSelection(editor.state)).toBeNull()
      const middle = nodes()[0].content![0].content!
      expect(middle.map((n) => n.type)).toEqual([
        'paragraph',
        sublist().type,
        'paragraph',
        sublist().type,
      ])
      const plain = serializeMarkdown(editor.getJSON())
      editor.commands.setContent(parseMarkdown(plain))
      caret('B', 1)
      expect(listKindAtSelection(editor.state)).toBeNull()
      ctrl(key)
      expect(editor.state.doc.eq(original)).toBe(true)
      checkCaret('B', 1)
    },
  )
  it('o recuo da linha sem marcador altera apenas o parágrafo atual', () => {
    open(numbered(item('pai', bullets(item('A'), item('B'), item('C')))))
    caret('B', 1)
    ctrl('.')
    keys('Tab')
    expect(nodes()[0].content![0].content![2].attrs!.indent).toBe(1)
    keys('Tab', { shiftKey: true })
    expect(nodes()[0].content![0].content![2].attrs!.indent).toBe(0)
    checkCaret('B', 1)
  })
})

it('mantém os filhos de uma linha desmarcada após edição, movimentação e reabertura', async () => {
  const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
  open(
    numbered(
      item(
        'pai',
        bullets(item('A'), item('B', bullets(item('filho')), numbered(item('neto'))), item('C')),
      ),
      item('Z'),
    ),
  )
  const original = editor.state.doc
  caret('B', 1)
  ctrl('.')
  expect(listKindAtSelection(editor.state)).toBeNull()
  const blocks = nodes()[0].content![0].content!
  expect(blocks.map((n) => n.type)).toEqual([
    'paragraph',
    'bulletList',
    'unmarkedItem',
    'bulletList',
  ])
  expect(blocks[2].content!.map((n) => n.type)).toEqual(['paragraph', 'bulletList', 'orderedList'])
  editor.commands.insertContent('!')
  checkCaret('B!', 2)
  keys('ArrowDown', { altKey: true })
  expect(nodes()[0].content![0].content!.at(-1)!.type).toBe('unmarkedItem')
  keys('ArrowUp', { altKey: true })
  const serialized = serializeMarkdown(editor.getJSON())
  editor.commands.setContent(parseMarkdown(serialized))
  caret('B!', 2)
  ctrl('.')
  checkCaret('B!', 2)
  expect(itemText(nodes()[0].content![0].content![1])).toEqual(['A', 'B!', 'C'])
  const pos = editor.state.selection.from
  editor.commands.deleteRange({ from: pos - 1, to: pos })
  expect(editor.state.doc.eq(original)).toBe(true)
})

describe('preservação dos marcadores ao mudar o recuo', () => {
  const task = (line: string, checked = false): JSONContent => ({
    type: 'taskItem',
    attrs: { checked },
    content: [p(line)],
  })
  const variants = [
    { kind: 'bulletList', a: item('antes'), b: item('depois') },
    { kind: 'orderedList', a: item('antes'), b: item('depois') },
    { kind: 'taskList', a: task('antes', true), b: task('depois') },
  ]
  it.each(variants)(
    'recua só o primeiro item de $kind, com teclado e comando da barra',
    ({ kind, a, b }) => {
      open({ type: kind, content: [a, b] })
      caret('antes', 2)
      const original = editor.state.doc
      runEditorAction(editor, 'outdent')
      expect(editor.state.doc.eq(original)).toBe(true)
      keys('Tab')
      expect(nodes()[0].content![0].attrs!.itemIndent).toBe(1)
      expect(nodes().at(-1)!.content!.at(-1)!.attrs!.itemIndent).toBe(0)
      if (kind === 'orderedList') expect(nodes().at(-1)!.attrs!.start).toBe(1)
      expect(editor.view.dom.querySelector('li')!.dataset.itemIndent).toBe('1')
      if (kind === 'taskList') expect(nodes()[0].content![0].attrs!.checked).toBe(true)
      checkCaret('antes', 2)
      runEditorAction(editor, 'indent')
      expect(nodes()[0].content![0].attrs!.itemIndent).toBe(2)
      keys('ArrowLeft', { altKey: true })
      keys('Tab', { shiftKey: true })
      expect(editor.state.doc.eq(original)).toBe(true)
      keys('Tab', { shiftKey: true })
      expect(editor.state.doc.eq(original)).toBe(true)
      checkCaret('antes', 2)
    },
  )
  it.each(variants)(
    'Enter mantém o recuo do item único de $kind e Enter vazio permite sair',
    ({ kind, a }) => {
      open({ type: kind, content: [a] })
      caret('antes', 5)
      keys('ArrowRight', { altKey: true })
      keys('Enter')
      expect(itemText(nodes()[0])).toEqual(['antes'])
      expect(nodes()[1].attrs!.itemIndent).toBe(1)
      expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeTruthy()
      keys('Enter')
      expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeNull()
      expect(textColumns().at(-1)).toEqual(['', 2])
      keys('Enter')
      expect(textColumns().at(-1)).toEqual(['', 1])
      keys('Enter')
      expect(textColumns().at(-1)).toEqual(['', 0])
      keys('Enter')
      expect(nodes().map((n) => n.type)).toEqual([kind, 'paragraph', 'paragraph'])
    },
  )
})

it('o bloco trocado de tipo pode ser rebaixado e elevado mantendo os ordinais e os reinícios', async () => {
  const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
  open(numbered(item('A'), item('B', numbered(item('filho'))), item('C')), {
    ...numbered(item('independente')),
    attrs: { start: 1 },
  })
  caret('B', 1)
  ctrl('.')
  const split = editor.state.doc
  for (let i = 0; i < 3; i++) {
    keys('ArrowRight', { altKey: true })
    checkCaret('B', 1)
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    expect(nodes().map((n) => n.type)).toEqual(['orderedList', 'orderedList', 'orderedList'])
    expect(itemText(nodes()[0])).toEqual(['A'])
    expect(nodes()[0].content![0].content![1].content![0].content![1].type).toBe('orderedList')
    expect(itemText(nodes()[1])).toEqual(['C'])
    expect(nodes().map(n => n.attrs!.start)).toEqual([1, 3, 1])
    keys('ArrowLeft', { altKey: true })
    checkCaret('B', 1)
    expect(editor.state.doc.eq(split)).toBe(true)
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.getJSON())))
    caret('B', 1)
  }
})

it('mantém o offset entre conversões e ao desligar e remarcar o item', async () => {
  const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
  open(bullets(item('alvo', numbered(item('filho'))), item('vizinho')))
  caret('alvo', 2)
  keys('Tab')
  const original = editor.state.doc
  ctrl(';')
  expect(nodes()[0].content![0].attrs!.itemIndent).toBe(1)
  ctrl(';')
  expect(nodes()[0].type).toBe('unmarkedItem')
  expect(nodes()[0].attrs!.itemIndent).toBe(1)
  editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.getJSON())))
  caret('alvo', 2)
  ctrl('.')
  expect(editor.state.doc.eq(original)).toBe(true)
  checkCaret('alvo', 2)
  ctrl('.')
  keys('Tab', { shiftKey: true })
  expect(nodes()[0].attrs!.itemIndent).toBe(0)
  ctrl('.')
  expect(nodes()[0].content![0].attrs!.itemIndent).toBe(0)
  expect(itemText(nodes()[0].content![0].content![1])).toEqual(['filho'])
  checkCaret('alvo', 2)
})

it('mantém o recuo de parágrafo usado nos grupos desmarcados anteriores ao offset de item', () => {
  open({
    type: 'unmarkedItem',
    content: [{ ...p('pai'), attrs: { indent: 2 } }, bullets(item('filho'))],
  })
  caret('pai', 1)
  keys('Tab', { shiftKey: true })
  expect(nodes()[0].attrs!.itemIndent).toBe(0)
  expect(nodes()[0].content![0].attrs!.indent).toBe(1)
  expect(itemText(nodes()[0].content![1])).toEqual(['filho'])
  checkCaret('pai', 1)
})

it.each([0, 1, 2])('o menu restaura o recuo %i sem acumular deslocamentos após trocar de marcador', indent => {
  open({ ...p('Linha'), attrs: { indent } })
  caret('Linha', 2)
  const original = editor.state.doc
  ctrl('.')
  ctrl(';')
  const marked = editor.state.doc
  editor.commands.setContent(parseMarkdown(serializeMarkdown(marked)))
  caret('Linha', 2)
  expect(removeLineMarkers(editor)).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  checkCaret('Linha', 2)
  ctrl('z')
  expect(editor.state.doc.eq(marked)).toBe(true)
  ctrl('y')
  expect(editor.state.doc.eq(original)).toBe(true)
})

it.each([-1, 0, 1])('alternar o marcador preserva o ajuste individual %i e a coluna de todos os descendentes', lineIndent => {
  open(bullets({ ...item('Pai', p('Continuação'), numbered(item('Filha', bullets(item('Neto'))))),
    attrs: { itemIndent: 1, lineIndent } }, item('Irmão')))
  const original = editor.state.doc
  for (let i = 0; i < 2; i++) {
    caret('Pai', 2)
    ctrl('.')
    expect(textColumns()).toEqual([['Pai', 1 + lineIndent], ['Continuação', 2], ['Filha', 3], ['Neto', 4], ['Irmão', 1]])
    const saved = serializeMarkdown(editor.state.doc)
    editor.commands.setContent(parseMarkdown(saved))
    caret('Pai', 2)
    ctrl('.')
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Pai', 2)
  }
})

it('um título recebe e perde o marcador sem inserir uma linha antes dele', () => {
  open({ ...p('Cabeçalho'), type: 'heading', attrs: { level: 2 } })
  caret('Cabeçalho', 4)
  const original = editor.state.doc
  ctrl('.')
  expect(nodes()[0].content![0].content!.map((n) => n.type)).toEqual(['heading'])
  expect(listKindAtSelection(editor.state)).toBe('bulletList')
  checkCaret('Cabeçalho', 4)
  ctrl('.')
  expect(editor.state.doc.eq(original)).toBe(true)
  checkCaret('Cabeçalho', 4)
})

it.each(['paragraph', 'heading'])(
  'reduz a margem prévia de %s e preserva o marcador e os blocos filhos',
  (type) => {
    open({ ...p('linha'), type, attrs: { indent: 3, ...(type === 'heading' ? { level: 2 } : {}) } })
    caret('linha', 3)
    ctrl('.')
    const first = nodes()[0].content![0]
    editor.destroy()
    open(
      bullets({ ...first, content: [...first.content!, numbered(item('filho'))] }, item('vizinho')),
    )
    caret('linha', 3)
    expect(nodes()[0].content![0].attrs!.itemIndent).toBe(0)
    for (const indent of [2, 1, 1]) {
      keys('Tab', { shiftKey: true })
      const line = nodes()[0].content![0]
      expect(line.content![0].attrs!.indent).toBe(indent)
      expect(itemText(line.content![1])).toEqual(['filho'])
      expect(listKindAtSelection(editor.state)).toBe('bulletList')
      checkCaret('linha', 3)
    }
  },
)

describe('segmentos de listas diferentes que ficam adjacentes', () => {
  function listOf(kind: string, lines: string[], start = 1): JSONContent {
    return {
      type: kind,
      attrs: kind === 'orderedList' ? { start } : {},
      content: lines.map((line) =>
        kind === 'taskList'
          ? { type: 'taskItem', attrs: { checked: true }, content: [p(line)] }
          : item(line),
      ),
    }
  }
  const kinds = ['bulletList', 'orderedList', 'taskList']
  const pairs = kinds.flatMap((parent) =>
    kinds.filter((k) => k !== parent).map((child) => ({ parent, child })),
  )
  it.each(pairs)(
    'recompõe a cauda de $child após rebaixar o primeiro item sob $parent',
    async ({ parent, child }) => {
      const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
      open(listOf(parent, ['Alpha'], 7), listOf(child, ['Bravo', 'Charlie', 'Delta'], 19))
      caret('Bravo', 2)
      const original = editor.state.doc
      for (let i = 0; i < 2; i++) {
        keys('Tab')
        expect(itemText(nodes()[1])).toEqual(['Charlie', 'Delta'])
        if (child === 'orderedList') expect(nodes()[1].attrs!.start).toBe(19)
        checkCaret('Bravo', 2)
        editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.getJSON())))
        caret('Bravo', 2)
        keys('Tab', { shiftKey: true })
        expect(editor.state.doc.eq(original)).toBe(true)
        checkCaret('Bravo', 2)
      }
    },
  )
})

describe('promoção entre listas do mesmo tipo com blocos seguintes no pai', () => {
  const scenarios = ['bulletList', 'orderedList', 'taskList'].flatMap((kind) =>
    ['caret', 'direta', 'inversa'].map((mode) => ({ kind, mode })),
  )

  it.each(scenarios)(
    '$kind, seleção $mode mantém a ordem e os descendentes',
    async ({ kind, mode }) => {
      const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
      function entry(text: string, ...extras: JSONContent[]): JSONContent {
        return kind === 'taskList'
          ? {
              type: 'taskItem',
              attrs: { checked: text !== 'After' },
              content: [p(text), ...extras],
            }
          : item(text, ...extras)
      }
      const list = (...content: JSONContent[]): JSONContent => ({
        type: kind,
        attrs: kind === 'orderedList' ? { start: 7 } : {},
        content,
      })
      const note = numbered(item('OwnerTail'))
      const source = list(
        entry(
          'Owner',
          list(
            entry('Pre'),
            entry('Able', bullets(item('ChildA'))),
            entry('Baker', numbered(item('ChildB'))),
            entry('Post'),
          ),
          note,
        ),
        entry('After'),
      )
      open(source)
      const original = editor.state.doc
      const beforeText = original.textContent
      caret('Able', 1)
      const left = editor.state.selection.from
      if (mode !== 'caret') {
        caret('Baker', 3)
        const right = editor.state.selection.from
        editor.view.dispatch(
          editor.state.tr.setSelection(
            TextSelection.create(
              editor.state.doc,
              mode === 'direta' ? left : right,
              mode === 'direta' ? right : left,
            ),
          ),
        )
      }
      expect(runEditorAction(editor, 'outdent')).toBe(true)
      expect(nodes().map((n) => n.type)).toEqual([kind])
      expect(itemText(nodes()[0])).toEqual(
        mode === 'caret' ? ['Owner', 'Able', 'After'] : ['Owner', 'Able', 'Baker', 'After'],
      )
      expect(itemText(nodes()[0].content![0].content![1])).toEqual(['Pre'])
      const last = nodes()[0].content![mode === 'caret' ? 1 : 2]
      const tail = last.content!.slice(-2)
      expect(itemText(tail[0])).toEqual(mode === 'caret' ? ['Baker', 'Post'] : ['Post'])
      expect(itemText(tail[1])).toEqual(['OwnerTail'])
      expect(last.content![1].content![0].content![0].content![0].text).toBe(
        mode === 'caret' ? 'ChildA' : 'ChildB',
      )
      if (kind === 'orderedList') expect(nodes()[0].attrs!.start).toBe(7)
      if (kind === 'taskList') expect(last.attrs!.checked).toBe(true)
      const sel = editor.state.selection
      expect([sel.$from.parent.textContent, sel.$from.parentOffset]).toEqual(['Able', 1])
      expect([sel.$to.parent.textContent, sel.$to.parentOffset]).toEqual(
        mode === 'caret' ? ['Able', 1] : ['Baker', 3],
      )
      expect(sel.anchor > sel.head).toBe(mode === 'inversa')
      expect(editor.state.doc.textContent).toBe(beforeText)
      const after = editor.state.doc
      expect(
        editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.getJSON()))).eq(after),
      ).toBe(true)
      ctrl('z')
      expect(editor.state.doc.eq(original)).toBe(true)
      ctrl('y')
      expect(editor.state.doc.eq(after)).toBe(true)
    },
  )
})

describe('recuo e marcadores no objeto selecionado', () => {
  const card: JSONContent = { type: 'youtubeCard', attrs: { videoId: 'abcdefghijk', title: 'Aula' } }
  const image: JSONContent = { type: 'image', attrs: { src: 'https://example.org/a.png', alt: 'Mapa', title: 'Legenda' } }
  function selectObject(object: JSONContent) {
    let pos = -1
    editor.state.doc.descendants((node, start) => { if (node.type.name === object.type) pos = start })
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
  }
  function checkObject(object: JSONContent) {
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect((editor.state.selection as NodeSelection).node.toJSON()).toMatchObject(object)
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  }
  it.each(['Atual', ''])('Backspace antes de %j alcança o vídeo da linha anterior sem perder conteúdo', text => {
    open(p('Antes'), card, p(text), p('Fim'))
    caret(text)
    expect(keys('Backspace')).toBe(true)
    checkObject(card)
    const paragraphs = nodes().filter(node => node.type === 'paragraph')
    expect(paragraphs.map(node => node.content?.[0]?.text)).toEqual(text ? ['Antes', text, 'Fim'] : ['Antes', 'Fim'])
  })
  it.each([card, image])('recua, troca e remove o marcador de $type sem perder a seleção', object => {
    const row = object === card ? card : { type: 'paragraph', content: [image] }
    open(p('Antes'), row, p('Depois'))
    const original = editor.state.doc
    selectObject(object)
    keys('Tab')
    expect(outlineDepthBounds(editor.state.doc).deepest).toBe(1)
    checkObject(object)
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkObject(object)
    ctrl('.')
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    checkObject(object)
    expect(applyMarkerStyle(editor, 'orderedList', 'upper-roman')).toBe(true)
    expect(selectedMarkerStyle(editor, 'orderedList')).toBe('upper-roman')
    checkObject(object)
    expect(applyListFormat(editor, LEGAL_LIST_FORMAT)).toBe(true)
    checkObject(object)
    ctrl(';')
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkObject(object)
    runEditorAction(editor, 'taskList')
    expect(listKindAtSelection(editor.state)).toBe('taskList')
    checkObject(object)
    ctrl('z')
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkObject(object)
  })
  it('formata só a continuação quando o cartão vem depois de texto escrito', () => {
    open(bullets(item('Legenda', card, p('Depois')), item('Vizinho')))
    selectObject(card)
    ctrl(';')
    expect(itemText(nodes()[0])).toEqual(['Legenda', 'Vizinho'])
    expect(nodes()[0].content![0].content!.map(row => row.type)).toEqual(['paragraph', 'orderedList', 'paragraph'])
    checkObject(card)
    ctrl('z')
    checkObject(card)
    keys('Tab')
    expect(nodes()[0].content![0].content![1].attrs!.itemIndent).toBe(1)
    expect(outlineDepthBounds(editor.state.doc).deepest).toBe(2)
    checkObject(card)
    keys('Tab', { shiftKey: true })
    expect(nodes()[0].content![0].content![1]).toMatchObject(card)
  })
  it('atualiza a apresentação do cartão ao escrever e apagar a legenda', () => {
    open(bullets({ ...item('', card), attrs: { lineIndent: 1 } }))
    const head = () => editor.view.dom.querySelector('li > p')!
    const figure = () => editor.view.dom.querySelector('figure')!
    expect(head().hasAttribute('data-media-head')).toBe(true)
    caret('')
    editor.view.dispatch(editor.state.tr.insertText('Legenda'))
    expect(head().hasAttribute('data-media-head')).toBe(false)
    expect(figure().hasAttribute('data-line-continuation')).toBe(true)
    const { $from } = editor.state.selection
    editor.view.dispatch(editor.state.tr.delete($from.start(), $from.end()))
    expect(head().hasAttribute('data-media-head')).toBe(true)
    expect(figure().hasAttribute('data-line-continuation')).toBe(false)
  })
  it('move a imagem com a linha e mantém o objeto selecionado na mesma posição no texto', () => {
    open({ type: 'paragraph', content: [{ type: 'text', text: 'Brasil ' }, image, { type: 'text', text: ' 2026' }] })
    selectObject(image)
    ctrl(';')
    checkObject(image)
    expect(editor.state.selection.$from.parentOffset).toBe(7)
    expect(editor.state.selection.$from.parent.textContent).toBe('Brasil  2026')
  })
  it('o cartão segue o cabeçalho com os descendentes desligados e respeita o teto', () => {
    open(numbered({ ...item('', card, bullets(item('Filho'))), attrs: { lineIndent: MAX_INDENT_LEVEL - 2 } }))
    selectObject(card)
    expect(changeIndent(editor, 1, false)).toBe(true)
    const { $from } = editor.state.selection
    expect(lineDepth($from, $from.nodeAfter!)).toBe(MAX_INDENT_LEVEL)
    expect(nodes()[0].content![0].attrs!.itemIndent).toBe(0)
    checkObject(card)
    const atLimit = editor.state
    expect(changeIndent(editor, 1, false)).toBe(false)
    expect(editor.state).toBe(atLimit)
  })
  it('recua e promove a mídia marcada depois de um irmão, inclusive com subitens', () => {
    open(numbered(item('Pai'), item('', card, bullets(item('Exemplo')))))
    const original = editor.state.doc
    selectObject(card)
    keys('Tab')
    expect(editor.state.selection.$from.depth).toBe(4)
    checkObject(card)
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkObject(card)
  })
  it('impede que a adição de um marcador empurre a mídia acima do teto e permite reduzir o recuo', () => {
    open({ type: 'unmarkedItem', attrs: { itemIndent: MAX_INDENT_LEVEL }, content: [p(), card] })
    selectObject(card)
    const atLimit = editor.state
    expect(runEditorAction(editor, 'bulletList')).toBe(false)
    expect(editor.state).toBe(atLimit)
    keys('Tab', { shiftKey: true })
    expect(runEditorAction(editor, 'bulletList')).toBe(true)
    expect(outlineDepthBounds(editor.state.doc).deepest).toBe(MAX_INDENT_LEVEL)
    checkObject(card)
  })
})

describe('limite do recuo', () => {
  const limit = MAX_INDENT_LEVEL

  function currentDepth() {
    const { $from } = editor.state.selection
    return lineDepth(editor.state.doc.resolve($from.before()), $from.parent)
  }

  it('mede o maior recuo através de itens deslocados, títulos e parágrafos de continuação', () => {
    open(numbered({
      ...item('Pai', { ...p('Continuação'), attrs: { indent: 7 } }, bullets(item('Filho'))),
      attrs: { itemIndent: 2, lineIndent: -1 },
    }), { ...p('Título'), type: 'heading', attrs: { level: 2, indent: 5 } })
    caret('Continuação')
    expect(currentDepth()).toBe(10)
    expect(outlineDepthBounds(editor.state.doc).deepest).toBe(10)
  })

  it('para Tab, Alt+→ e o comando da barra no mesmo nível e mantém o histórico', () => {
    open({ ...p('Linha'), attrs: { indent: limit - 1 } })
    caret('Linha', 2)
    keys('Tab')
    expect(currentDepth()).toBe(limit)
    const atLimit = editor.state
    expect(keys('Tab')).toBe(true)
    expect(keys('ArrowRight', { altKey: true })).toBe(true)
    let warnings = 0
    expect(changeIndent(editor, 1, true, () => warnings++)).toBe(false)
    expect(warnings).toBe(1)
    expect(editor.state).toBe(atLimit)
    checkCaret('Linha', 2)
    ctrl('z')
    expect(currentDepth()).toBe(limit - 1)
    ctrl('y')
    expect(currentDepth()).toBe(limit)
  })

  it('conta a coluna do marcador e recusa o ramo inteiro quando a tarefa filha está no teto', () => {
    const task = { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('Filha')] }] }
    open(numbered({ ...item('Pai', task), attrs: { itemIndent: limit - 2 } }, item('Irmão')))
    caret('Pai')
    const original = editor.state.doc
    expect(currentDepth()).toBe(limit - 1)
    expect(changeIndent(editor, 1)).toBe(false)
    expect(editor.state.doc).toBe(original)
    expect(changeIndent(editor, 1, false)).toBe(true)
    expect(currentDepth()).toBe(limit)
    expect(changeIndent(editor, 1, false)).toBe(false)
    caret('Filha')
    expect(currentDepth()).toBe(limit)
    expect(changeIndent(editor, 1)).toBe(false)
    expect(editor.state.selection.$from.node(-1).attrs.checked).toBe(true)
  })

  it('desconta o recuo do item e do parágrafo ao aninhar no último nível de uma lista de outro tipo', () => {
    open(numbered({ ...item('Pai'), attrs: { itemIndent: limit - 2 } }), bullets({
      type: 'listItem', attrs: { itemIndent: 1 },
      content: [{ ...p('Filho'), attrs: { indent: limit - 2 } }],
    }))
    caret('Filho', 2)
    const original = editor.state.doc
    expect(currentDepth()).toBe(limit - 1)
    expect(changeIndent(editor, 1)).toBe(true)
    expect(currentDepth()).toBe(limit)
    expect(changeIndent(editor, 1)).toBe(false)
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Filho', 2)
  })

  it('confere a profundidade herdada do novo pai em listas de tipos diferentes', () => {
    open(numbered({ ...item('Pai recuado'), attrs: { itemIndent: limit - 1 } }), bullets(item('Linha rasa')))
    caret('Linha rasa')
    const original = editor.state.doc
    expect(currentDepth()).toBe(1)
    expect(changeIndent(editor, 1)).toBe(false)
    expect(editor.state.doc).toBe(original)
  })

  it('ignora um irmão legado acima do teto ao conferir cada ramo que mudou de pai', () => {
    open(bullets({ ...item('Legado'), attrs: { itemIndent: 30 } },
      { ...item('Limite'), attrs: { itemIndent: limit - 1 } }, item('Alvo'), item('Livre')))
    caret('Alvo')
    expect(changeIndent(editor, 1)).toBe(false)
    caret('Livre')
    expect(changeIndent(editor, 1)).toBe(true)
    expect(currentDepth()).toBe(2)
    caret('Legado')
    expect(currentDepth()).toBe(31)
  })

  it('mantém toda a seleção no lugar e permite recuar uma nota antiga acima do teto', async () => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open(p('Livre'), { ...p('Antiga'), attrs: { indent: limit + 5 } })
    const canonical = serializeMarkdown(editor.getJSON())
    editor.commands.setContent(parseMarkdown(canonical))
    caret('Antiga')
    const end = editor.state.selection.anchor
    caret('Livre')
    editor.commands.setTextSelection({ from: editor.state.selection.anchor, to: end + 2 })
    expect(changeIndent(editor, 1)).toBe(false)
    expect(serializeMarkdown(editor.getJSON())).toBe(canonical)
    caret('Livre')
    // The indented plain paragraph now belongs to Livre's visual branch.
    expect(changeIndent(editor, 1)).toBe(false)
    expect(changeIndent(editor, 1, false)).toBe(true)
    caret('Antiga')
    expect(currentDepth()).toBe(limit + 5)
    expect(changeIndent(editor, -1)).toBe(true)
    expect(currentDepth()).toBe(limit + 4)
    expect(changeIndent(editor, 1)).toBe(false)
    editor.commands.insertContent('x')
    expect(editor.state.selection.$from.parent.textContent).toBe('xAntiga')
  })

  it('preserva a sugestão de marcador no limite e confirma o item ao digitar', () => {
    open(numbered({ ...item('A'), attrs: { itemIndent: limit - 1 } }))
    caret('A', 1)
    keys('Enter')
    const preview = () => editor.view.dom.querySelector<HTMLElement>('[data-pending-marker]')?.dataset.pendingMarker
    const marker = preview()
    expect(marker).toBeTruthy()
    let warnings = 0
    expect(changeIndent(editor, 1, true, () => warnings++)).toBe(false)
    expect(warnings).toBe(1)
    expect(preview()).toBe(marker)
    editor.commands.insertContent('B')
    expect(preview()).toBeUndefined()
    expect(currentDepth()).toBe(limit)
  })
})

describe('recuo com preferência de descendentes', () => {
  const solo = { includeListDescendants: () => false }
  const task = {
    type: 'taskList',
    content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('tarefa')] }],
  }
  const grouped = {
    type: 'unmarkedItem',
    content: [p('linha sem marcador'), numbered(item('neto'))],
  }
  const branch = item('alvo', p('continuação'), grouped, task, { type: 'horizontalRule' })
  const outline = bullets(item('anterior'), branch, item('posterior'))
  const outside = [{ ...p('fora'), attrs: { indent: 2 } }, numbered(item('outro ramo'))]

  function columns() {
    const values: [string, number][] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock) values.push([node.textContent, lineDepth(editor.state.doc.resolve(pos), node)])
    })
    return values
  }

  it('o primeiro Tab na tarefa alinhada à margem funciona após avançar e voltar o ramo anterior', () => {
    const sibling = { ...item('Segunda'), attrs: { itemIndent: 1, lineIndent: -4, taskChecked: false } }
    const tail = { ...numbered(sibling), attrs: { start: 2 } }
    open(numbered(item('Primeira', bullets(item('Filha', bullets(item('Neta', tail)))))))
    caret('Primeira', 3)
    for (let i = 0; i < 3; i++) keys('Tab')
    for (let i = 0; i < 3; i++) keys('Tab', { shiftKey: true })
    keys('Tab')
    const before = columns()
    expect(before).toEqual([['Primeira', 2], ['Filha', 3], ['Neta', 4], ['Segunda', 1]])
    caret('Segunda', 2)
    keys('Tab')
    expect(columns()).toEqual([...before.slice(0, 3), ['Segunda', 2]])
    checkCaret('Segunda', 2)
    keys('Tab', { shiftKey: true })
    expect(columns()).toEqual(before)
  })

  it.each([true, false])('Tab parte da margem visível de uma tarefa reaberta com subitens=%s', include => {
    const stored = '<ol start="2"><li data-line-indent="-5" data-task-checked="false">'
      + '<p><input type="checkbox" disabled>Tarefa</p><ul><li><p>Filha</p></li></ul></li></ol>'
    openWithShortcuts({ includeListDescendants: () => include }, ...parseMarkdown(stored).content!)
    caret('Tarefa', 3)
    const original = editor.state.doc
    expect(columns()).toEqual([['Tarefa', 1], ['Filha', 2]])
    for (let step = 1; step <= 2; step++) {
      keys('Tab')
      expect(columns()).toEqual([['Tarefa', 1 + step], ['Filha', 2 + (include ? step : 0)]])
      checkCaret('Tarefa', 3)
    }
    ctrl('z')
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('Tab distingue itens da mesma sublista quando o segundo ocupa a coluna do pai', () => {
    const aligned = { ...item('Irmã'), attrs: { lineIndent: -1 } }
    openWithShortcuts({ includeListDescendants: () => true }, numbered(item('Pai', bullets(item('Filha'), aligned))))
    caret('Pai', 1)
    keys('Tab')
    expect(columns()).toEqual([['Pai', 2], ['Filha', 3], ['Irmã', 1]])
  })

  it('Tab com subitens para na tarefa numerada alinhada com o pai, mesmo dentro do mesmo li', () => {
    const head = 'Preparar os materiais'
    const child = 'Conferir as medidas'
    const sibling = 'Testar o resultado'
    const source = [
      '1. [x] ' + head,
      '   - ' + child,
      '   <ol start="2"><li data-line-indent="-1" data-task-checked="false"><p><input type="checkbox" disabled>'
        + sibling + '</p><ul><li><p>Detalhe do teste</p></li></ul></li></ol>',
    ].join('\n')
    openWithShortcuts({ includeListDescendants: () => true }, ...parseMarkdown(source).content!)
    caret(head, 2)
    const original = editor.state.doc
    const initial = columns()
    expect(initial.slice(0, 3)).toEqual([[head, 1], [child, 2], [sibling, 1]])
    for (let step = 1; step <= 2; step++) {
      keys('Tab')
      expect(columns()).toEqual(initial.map(([text, level], i) => [text, level + (i < 2 ? step : 0)]))
      expect(editor.view.dom.querySelector('li[data-list-marker="1."][data-task-checked="false"] > p')?.textContent)
        .toBe(sibling)
      checkCaret(head, 2)
    }
    ctrl('z')
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    ctrl('y')
    keys('Tab', { shiftKey: true })
    expect(columns()).toEqual(initial.map(([text, level], i) => [text, level + (i < 2 ? 1 : 0)]))
    keys('Tab', { shiftKey: true })
    expect(columns()).toEqual(initial)
    checkCaret(head, 2)
  })

  it('aninha o item e recua seus descendentes de texto, título e tarefa em uma única ação', () => {
    const heading = { type: 'heading', attrs: { level: 2, indent: 3 }, content: p('Título').content }
    const check = { type: 'taskItem', attrs: { checked: true, itemIndent: 1 }, content: [p('Tarefa')] }
    open(numbered(item('Anterior'), item('Ideias')), { ...p('Texto'), attrs: { indent: 2 } },
      heading, { type: 'taskList', content: [check] }, p('Fim'))
    const original = editor.state.doc
    caret('Ideias', 2)
    keys('Tab')
    expect(columns()).toEqual([['Anterior', 1], ['Ideias', 2], ['Texto', 3], ['Título', 4], ['Tarefa', 3], ['Fim', 0]])
    expect(editor.state.doc.firstChild!.firstChild!.lastChild!.type.name).toBe('orderedList')
    expect(editor.view.dom.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
    checkCaret('Ideias', 2)
    const moved = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(moved)).toBe(true)
    const restored = editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(moved)))
    expect(restored.eq(moved)).toBe(true)
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('Ideias', 2)
  })

  it('segurar Alt conserva os mesmos parágrafos ao trocar o sentido do recuo', () => {
    const line = (value: string, indent: number) => ({ ...p(value), attrs: { indent } })
    open(line('Raiz', 2), line('Filho', 3), line('Vizinho', 2), p('Fim'))
    caret('Raiz', 3)
    const gesture = {}
    expect(changeIndent(editor, -1, true, undefined, gesture)).toBe(true)
    expect(columns()).toEqual([['Raiz', 1], ['Filho', 2], ['Vizinho', 2], ['Fim', 0]])
    expect(changeIndent(editor, 1, true, undefined, gesture)).toBe(true)
    expect(columns()).toEqual([['Raiz', 2], ['Filho', 3], ['Vizinho', 2], ['Fim', 0]])
    expect(changeIndent(editor, -1)).toBe(true)
    expect(changeIndent(editor, 1)).toBe(true)
    expect(columns()).toEqual([['Raiz', 2], ['Filho', 3], ['Vizinho', 3], ['Fim', 0]])
    checkCaret('Raiz', 3)
  })

  it('a opção desligada move só o marcador; a árvore, os blocos internos e o ramo seguinte permanecem no lugar', async () => {
    let include = false
    openWithShortcuts({ includeListDescendants: () => include }, outline, ...outside)
    const original = editor.state.doc
    caret('alvo', 2)
    keys('Tab')
    const adjusted = editor.state.doc.child(0).child(1)
    expect(adjusted.attrs.lineIndent).toBe(1)
    expect(adjusted.content.eq(original.child(0).child(1).content)).toBe(true)
    expect(editor.state.doc.child(1).eq(original.child(1))).toBe(true)
    expect(editor.state.doc.child(2).eq(original.child(2))).toBe(true)
    const row = editor.view.dom.querySelector<HTMLElement>('li[data-line-indent="1"]')!
    expect(row.style.getPropertyValue('--folio-line-indent')).toBe('1')
    expect(row.dataset.itemMarkerCycle).toBe('1')
    expect(row.querySelectorAll(':scope > [data-line-continuation]')).toHaveLength(4)
    expect(row.querySelector('[data-notarium] > ol')!.getAttribute('data-marker-cycle')).toBe('1')
    checkCaret('alvo', 2)
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    expect(
      editor.schema
        .nodeFromJSON(parseMarkdown(serializeMarkdown(editor.getJSON())))
        .eq(editor.state.doc),
    ).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    ctrl('y')
    checkCaret('alvo', 2)
    keys('ArrowLeft', { altKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    include = true
    keys('Tab')
    expect(editor.state.doc.child(0).childCount).toBe(2)
    const moved = editor.state.doc.child(0).child(0).child(1).child(0)
    expect(moved.eq(original.child(0).child(1))).toBe(true)
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('alvo', 2)
  })

  it.each(['bulletList', 'orderedList', 'taskList'])(
    'Shift+Tab em ramo aninhado %s mantém tipo, contagem e checkbox até a margem inicial',
    async (kind) => {
      const target =
        kind === 'taskList' ? { ...branch, type: 'taskItem', attrs: { checked: true } } : branch
      openWithShortcuts(
        solo,
        numbered(
          item('pai', {
            type: kind,
            attrs: kind === 'orderedList' ? { start: 11 } : {},
            content: [target],
          }),
        ),
      )
      caret('alvo', 1)
      const original = editor.state.doc
      keys('Tab', { shiftKey: true })
      const inner = editor.state.doc.child(0).child(0).child(1)
      const moved = inner.child(0)
      expect(moved.attrs.lineIndent).toBe(-1)
      expect(inner.type.name).toBe(kind)
      if (kind === 'orderedList') expect(inner.attrs.start).toBe(11)
      if (kind === 'taskList') expect(moved.attrs.checked).toBe(true)
      expect(moved.content.eq(original.child(0).child(0).child(1).child(0).content)).toBe(true)
      const { serializeMarkdown, parseMarkdown } = await import('../src/editor/codec')
      const saved = serializeMarkdown(editor.getJSON())
      expect(saved).toContain('data-line-indent="-1"')
      editor.commands.setContent(parseMarkdown(saved))
      caret('alvo', 1)
      const atMargin = editor.state.doc
      expect(keys('Tab', { shiftKey: true })).toBe(true)
      expect(editor.state.doc).toBe(atMargin)
      keys('ArrowRight', { altKey: true })
      expect(editor.state.doc.eq(original)).toBe(true)
      checkCaret('alvo', 1)
    },
  )

  it('ajustes independentes em pai e filho mantêm as compensações separadas', () => {
    openWithShortcuts(solo, bullets(item('pai', bullets(item('filho', p('continuação'))))))
    caret('pai', 2)
    keys('Tab')
    keys('Tab')
    caret('filho', 1)
    keys('Tab', { shiftKey: true })
    const owner = editor.view.dom.querySelector<HTMLElement>('li[data-line-indent="2"]')!
    const inner = owner.querySelector<HTMLElement>(':scope > ul[data-line-continuation]')!
    const moved = inner.querySelector<HTMLElement>('li[data-line-indent="-1"]')!
    expect(inner.style.getPropertyValue('--folio-parent-line-indent')).toBe('2')
    expect(moved.style.getPropertyValue('--folio-line-indent')).toBe('-1')
    expect(
      moved
        .querySelector<HTMLElement>(':scope > [data-line-continuation]')!
        .style.getPropertyValue('--folio-parent-line-indent'),
    ).toBe('-1')
    expect(moved.dataset.itemMarkerCycle).toBe('0')
  })

  it('uma folha ainda muda de pai quando o recuo de descendentes estiver desligado', () => {
    openWithShortcuts(solo, bullets(item('pai'), item('folha')), p('fora'))
    const original = editor.state.doc
    caret('folha', 1)
    keys('Tab')
    expect(editor.state.doc.child(0).child(0).child(1).firstChild!.textContent).toBe('folha')
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('folha', 1)
  })

  it('seleção inversa com mais de um irmão preserva texto selecionado, marcas, e um único passo de histórico', () => {
    openWithShortcuts(solo, outline)
    const original = editor.state.doc
    caret('alvo', 2)
    const head = editor.state.selection.head
    caret('posterior', 3)
    const anchor = editor.state.selection.head
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, head)),
    )
    const selected = editor.state.doc.textBetween(head, anchor)
    expect(runEditorAction(editor, 'indent', solo)).toBe(true)
    const { $anchor, $head } = editor.state.selection
    expect([$anchor.parent.textContent, $anchor.parentOffset]).toEqual(['posterior', 3])
    expect([$head.parent.textContent, $head.parentOffset]).toEqual(['alvo', 2])
    expect(editor.state.doc.textBetween($head.pos, $anchor.pos)).toBe(selected)
    expect(nodes()[0].content!.map((node) => node.attrs!.lineIndent)).toEqual([0, 1, 1])
    expect(editor.state.doc.textContent).toBe(original.textContent)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('conserva o ajuste ao desligar o marcador e ao editar um agrupamento sem marcador', async () => {
    openWithShortcuts(solo, bullets(branch))
    caret('alvo', 2)
    keys('Tab')
    ctrl('.')
    expect(nodes()[0].type).toBe('unmarkedItem')
    expect(nodes()[0].attrs!.lineIndent).toBe(1)
    const { serializeMarkdown, parseMarkdown } = await import('../src/editor/codec')
    const restored = parseMarkdown(serializeMarkdown(editor.getJSON()))
    editor.commands.setContent(restored)
    caret('alvo', 2)
    keys('Tab', { shiftKey: true })
    ctrl(';')
    expect(nodes()[0].type).toBe('orderedList')
    expect(nodes()[0].content![0].attrs!.lineIndent).toBe(0)
    expect(nodes()[0].content![0].content![2].type).toBe('unmarkedItem')
    checkCaret('alvo', 2)
  })

  it('um grupo sem marcador obedece à preferência mesmo quando seu recuo começa em zero', () => {
    let include = true
    openWithShortcuts({ includeListDescendants: () => include }, grouped)
    caret('linha sem marcador', 3)
    const original = editor.state.doc
    keys('ArrowRight', { altKey: true })
    expect(nodes()[0].attrs!.itemIndent).toBe(1)
    expect(nodes()[0].attrs!.lineIndent).toBe(0)
    keys('Tab', { shiftKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    include = false
    keys('Tab')
    expect(nodes()[0].attrs!.itemIndent).toBe(0)
    expect(nodes()[0].attrs!.lineIndent).toBe(1)
    expect(
      editor.view.dom.querySelector('[data-notarium] > ol')!.hasAttribute('data-line-continuation'),
    ).toBe(true)
    keys('ArrowLeft', { altKey: true })
    expect(editor.state.doc.eq(original)).toBe(true)
    checkCaret('linha sem marcador', 3)
  })

  it('Enter divide um item com ajuste de linha; Enter vazio e parágrafos soltos independem da preferência', () => {
    openWithShortcuts(solo, bullets(branch), p('fora'))
    caret('alvo', 4)
    keys('Tab')
    keys('Enter')
    expect(editor.view.dom.querySelector('[data-pending-marker]')).toBeTruthy()
    editor.commands.insertContent('novo')
    expect(nodes()[0].content!.map((node) => node.attrs!.lineIndent)).toEqual([1, 1])
    expect(
      nodes()[0]
        .content![1].content!.slice(1)
        .map((n) => n.type),
    ).toEqual(['paragraph', 'unmarkedItem', 'taskList', 'horizontalRule'])
    ctrl('z')
    ctrl('z')
    caret('fora', 1)
    keys('Tab')
    expect(nodes()[1].attrs!.indent).toBe(1)
    keys('Tab', { shiftKey: true })
    expect(nodes()[1].attrs!.indent).toBe(0)
    editor.destroy()
    openWithShortcuts(solo, bullets(item('')))
    caret('')
    keys('Enter')
    expect(nodes()[0].type).toBe('paragraph')
  })
})

it('mantém os dois recuos de tarefa ao editar o texto depois de mover somente a cabeça', () => {
  openWithShortcuts(
    { includeListDescendants: () => false },
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true, itemIndent: 1 },
          content: [p('tarefa'), bullets(item('filho'))],
        },
      ],
    },
  )
  caret('tarefa', 2)
  keys('Tab')
  const row = () => editor.view.dom.querySelector<HTMLElement>('li[data-line-indent="1"]')!
  expect(row().style.getPropertyValue('--folio-line-indent')).toBe('1')
  editor.commands.insertContent('X')
  expect(row().style.getPropertyValue('--folio-line-indent')).toBe('1')
  expect(row().style.getPropertyValue('--folio-item-offset')).toBe('1')
})

describe('continuação provisória de listas', () => {
  const preview = () => editor.view.dom.querySelector<HTMLElement>('[data-pending-marker]')

  it.each([true, false])('o Enter continua a numeração acima e lê a preferência %s ao confirmar', enabled => {
    let auto = !enabled
    const roman = (label: string) => ({ ...item(label), attrs: { markerStyle: 'upper-roman' } })
    openWithShortcuts({ autoRenumberFollowing: () => auto },
      { ...numbered(roman('Antes'), roman('Depois'), item('Decimal')), attrs: { start: 7 } })
    caret('Antes', 5)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('VIII.')
    const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]')].map(el => el.dataset.listMarker)
    expect(labels()).toEqual(['VII.', 'VIII.', '9.'])
    auto = enabled
    const blank = editor.state.doc
    editor.commands.insertContent('Inserida')
    expect(labels()).toEqual(['VII.', 'VIII.', enabled ? 'IX.' : 'VIII.', '9.'])
    checkCaret('Inserida', 8)
    ctrl('z')
    expect(editor.state.doc.eq(blank)).toBe(true)
  })

  it.each([true, false])('Enter divide o texto e limita a atualização dos números seguintes com a preferência %s', enabled => {
    openWithShortcuts({ autoRenumberFollowing: () => enabled },
      numbered(item('AB'), item('Seguinte'), { ...item('Outro formato'), attrs: { markerStyle: 'upper-alpha' } }))
    caret('AB', 1)
    const original = editor.state.doc
    keys('Enter')
    const rows = [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
    expect(rows.map(el => [el.textContent, el.dataset.listMarker])).toEqual([
      ['A', '1.'], ['B', '2.'], ['Seguinte', enabled ? '3.' : '2.'], ['Outro formato', 'C.'],
    ])
    checkCaret('B', 0)
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('Enter no fim do parágrafo recuado sugere a numeração da próxima linha', () => {
    open({ ...p('Texto'), attrs: { indent: 1 } }, { ...numbered(item('Seguinte')), attrs: { start: 8 } })
    caret('Texto', 5)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    editor.commands.insertContent('Nova')
    expect(editor.view.dom.querySelector('[data-list-marker="9."] > p')?.textContent).toBe('Seguinte')
    checkCaret('Nova', 4)
  })

  it.each([true, false])('Enter encontra o próximo romano depois dos subitens e respeita a renumeração %s', auto => {
    const details = bullets({ ...item('Filho', numbered(item('Neto'))), attrs: { itemIndent: 1 } })
    const following = { ...numbered({ ...item('Seção'), attrs: { markerStyle: 'upper-roman' } }), attrs: { start: 8 } }
    openWithShortcuts({ autoRenumberFollowing: () => auto },
      { ...p('Texto'), attrs: { indent: 1 } }, details, { ...p('Observação'), attrs: { indent: 3 } }, following)
    const columns = textColumns()
    caret('Texto', 5)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('VIII.')
    const romans = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('li[data-marker-style="upper-roman"]'),
      row => [row.dataset.listMarker, row.querySelector('p')?.textContent])
    expect(romans()).toEqual([['VIII.', 'Seção']])
    const beforeTyping = editor.state.doc
    editor.commands.insertContent('Nova')
    expect(romans()).toEqual([['VIII.', 'Nova'], [auto ? 'IX.' : 'VIII.', 'Seção']])
    expect(textColumns()).toEqual([columns[0], ['Nova', 1], ...columns.slice(1)])
    ctrl('z')
    expect(editor.state.doc.eq(beforeTyping)).toBe(true)
  })

  it.each([true, false])('ao recuar a linha vazia entre dois estilos, a referência acima pode estar interrompida (%s)', interrupted => {
    const roman = { ...numbered({ ...item('Questão'), attrs: { markerStyle: 'upper-roman' } }), attrs: { start: 3 } }
    const decimal = { ...numbered(item('Artigo')), attrs: { start: 20 } }
    const gap = { ...p(), attrs: { indent: 2 } }
    const details = { ...p('Detalhes do artigo'), attrs: { indent: 3 } }
    open(roman, ...(interrupted ? [p(' ')] : []), gap, details, decimal)
    caret('')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe(interrupted ? '20.' : 'IV.')
    editor.commands.insertContent('Inserida')
    const labels = [...editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]')].map(row => row.dataset.listMarker)
    expect(labels).toEqual(['III.', interrupted ? '20.' : 'IV.', interrupted ? '21.' : '20.'])
    checkCaret('Inserida', 8)
  })

  it('Enter antes do texto conserva o número do texto existente com atualização desligada', () => {
    openWithShortcuts({ autoRenumberFollowing: () => false }, numbered(item('Antes'), item('Alvo'), item('Depois')))
    caret('Alvo')
    keys('Enter')
    const rows = [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
    expect(rows.map(row => [row.textContent, row.dataset.listMarker])).toEqual([
      ['Antes', '1.'], ['', '2.'], ['Alvo', '2.'], ['Depois', '3.'],
    ])
    checkCaret('Alvo', 0)
  })

  it.each<[string, JSONContent]>([
    ['linha em branco na margem', p()],
    ['linha só com espaços e recuo', { ...p(' \u00a0'), attrs: { indent: 3 } }],
    ['linha em branco dentro do parágrafo', { type: 'paragraph', attrs: { indent: 3 },
      content: [{ type: 'text', text: 'Um' }, { type: 'hardBreak' }, { type: 'hardBreak' }, { type: 'text', text: 'Dois' }] }],
    ['linha preenchida com recuo menor', p('Interrupção')],
    ['citação', { type: 'blockquote', content: [numbered(item('Citado'))] }],
  ])('a busca abaixo para ao encontrar %s depois de um subitem', (_name, barrier) => {
    open({ ...p('Antes'), attrs: { indent: 1 } }, numbered({ ...item('Detalhe'), attrs: { itemIndent: 1 } }),
      barrier, numbered(item('Depois')))
    caret('Antes', 5)
    keys('Enter')
    expect(preview()).toBeNull()
  })

  it.each([
    ['numeração no terceiro item', numbered(item('Um'), item('Dois'), item('Alvo')), '4.'],
    ['numeração iniciada em 80', { ...numbered(item('Alvo')), attrs: { start: 80 } }, '81.'],
    ['bullet', bullets(item('Antes'), item('Alvo')), '•'],
    ['numeração com caixa', numbered({ ...item('Alvo'), attrs: { taskChecked: true } }), '2.'],
    ['caixa sem número', { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('Alvo')] }] }, null],
  ] satisfies [string, JSONContent, string | null][])('Enter em %s dispensa a sugestão, leva a linha à margem e depois insere uma quebra', (_name, list, marker) => {
    open(list)
    caret('Alvo', 4)
    const original = editor.state.doc.firstChild!
    keys('Enter')
    if (marker) expect(preview()?.dataset.pendingMarker).toBe(marker)
    else expect(editor.view.dom.querySelector('[data-pending-task]')).toBeTruthy()
    checkCaret('', 0)
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns().at(-1)).toEqual(['', 1])
    expect(nodes()).toHaveLength(2)
    checkCaret('', 0)
    keys('Enter')
    const margin = editor.state.doc
    const marginCaret = editor.state.selection.head
    expect(textColumns().at(-1)).toEqual(['', 0])
    expect(nodes()).toHaveLength(2)
    keys('Enter')
    const secondBreak = editor.state.doc
    expect(secondBreak.firstChild!.eq(original)).toBe(true)
    expect(nodes().map(block => block.type)).toEqual([list.type, 'paragraph', 'paragraph'])
    expect(textColumns().slice(-2)).toEqual([['', 0], ['', 0]])
    expect(editor.state.selection.head).toBe(secondBreak.content.size - 1)
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(secondBreak))).eq(secondBreak)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.eq(margin)).toBe(true)
    expect(editor.state.selection.head).toBe(marginCaret)
    ctrl('y')
    expect(editor.state.doc.eq(secondBreak)).toBe(true)
    expect(editor.state.selection.head).toBe(secondBreak.content.size - 1)
  })

  it.each(['Enter', 'Backspace'])('%s descarta a sugestão inicial e reduz um nível por toque até a margem', key => {
    open(numbered(item('Um'), item('Dois'), item('Três', bullets(item('Filha', numbered(item('Neta')))))))
    caret('Neta', 4)
    const original = textColumns()
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('ii.')
    for (const [level, marker] of [[3, undefined], [2, '◦'], [1, '4.'], [0, undefined]] as const) {
      expect(keys(key)).toBe(true)
      expect(preview()?.dataset.pendingMarker).toBe(marker)
      expect(textColumns().slice(0, -1)).toEqual(original)
      const { $from } = beginOutlinePaste(editor.state).selection
      expect(lineDepth($from.doc.resolve($from.before()), $from.parent)).toBe(level)
      checkCaret('', 0)
    }
    expect(keys(key)).toBe(true)
    expect(preview()).toBeNull()
    if (key === 'Enter') {
      expect(textColumns()).toEqual([...original, ['', 0], ['', 0]])
      checkCaret('', 0)
    } else {
      expect(textColumns()).toEqual(original)
      checkCaret('Neta', 4)
    }
  })

  it.each(['Enter', 'Backspace'])('digitar depois de dispensar com %s mantém a linha na coluna do texto da lista', key => {
    open(numbered(item('Pai', bullets(item('Filha'), item('Vizinha'))), item('Fim')))
    caret('Filha', 5)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('◦')
    keys(key)
    expect(preview()).toBeNull()
    editor.commands.insertContent('Observação')
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', 2], ['Observação', 2], ['Vizinha', 2], ['Fim', 1]])
    checkCaret('Observação', 10)
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
    keys('Enter')
    expect(textColumns()).toHaveLength(6)
  })

  it.each([true, false])('confirmar e desfazer a promoção respeita os números da raiz (atualizar seguintes: %s)', enabled => {
    openWithShortcuts({ autoRenumberFollowing: () => enabled },
      { ...numbered(item('Pai', bullets(item('Filha'))), item('Seguinte')), attrs: { start: 7 } })
    const roots = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>(':scope > ol > li'),
      li => [li.firstElementChild?.textContent, li.dataset.listMarker])
    caret('Filha', 5)
    keys('Enter')
    keys('Backspace')
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    const blank = editor.state.doc
    expect(roots()).toEqual([['Pai', '7.'], ['Seguinte', '8.']])
    editor.commands.insertContent('Promovida')
    expect(roots()).toEqual([['Pai', '7.'], ['Promovida', '8.'], ['Seguinte', enabled ? '9.' : '8.']])
    expect(editor.state.doc.firstChild!.firstChild!.child(1).textContent).toBe('Filha')
    expect(serializeMarkdown(editor.state.doc)).toContain('\n8. Promovida\n')
    const confirmed = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(blank)).toBe(true)
    expect(roots()).toEqual([['Pai', '7.'], ['Seguinte', '8.']])
    ctrl('y')
    expect(editor.state.doc.eq(confirmed)).toBe(true)
  })

  it('confirmar o novo marcador antes de subitens mantém as filhas no ramo original', () => {
    open(numbered(item('Pai', bullets(item('Filha', numbered(item('Neta'))), item('Vizinha'))), item('Seguinte')))
    caret('Filha', 5)
    keys('Enter')
    keys('Backspace')
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    editor.commands.insertContent('Promovida')
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', 2], ['Promovida', 1], ['Neta', 3], ['Vizinha', 2], ['Seguinte', 1]])
    for (const [text, parent] of [['Neta', 'Filha'], ['Vizinha', 'Pai']]) {
      caret(text)
      expect(editor.state.selection.$from.node(-3).firstChild?.textContent).toBe(parent)
    }
  })

  it('alterna Enter e Backspace por um nível sem referência até encontrar a próxima numeração abaixo', () => {
    const child = bullets({ ...item('Detalhe'), attrs: { itemIndent: 2 } })
    const following = { ...numbered({ ...item('Seção'), attrs: { markerStyle: 'upper-roman' } }), attrs: { start: 7 } }
    open(child, following)
    caret('Detalhe', 7)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('▪')
    keys('Backspace')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Detalhe', 3], ['', 3], ['Seção', 1]])
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Detalhe', 3], ['', 2], ['Seção', 1]])
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('VII.')
    editor.commands.insertContent('Nova')
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(editor.view.dom.querySelector('[data-list-marker="VII."] > p')?.textContent).toBe('Nova')
    expect(editor.view.dom.querySelector('[data-list-marker="VIII."] > p')?.textContent).toBe('Seção')
  })

  describe.each(['acima', 'abaixo'])('procura durante a redução com número %s', side => {
    it.each<[string, JSONContent | null]>([
      ['sem interrupção', null],
      ['linha em branco na margem', p()],
      ['linha vazia recuada', { ...p(), attrs: { indent: 4 } }],
      ['linha recuada só com espaços', { ...p(' \u00a0'), attrs: { indent: 4 } }],
      ['linha preenchida menos recuada', { ...p('Outro assunto'), attrs: { indent: 1 } }],
    ])('considera o nível de destino quando há %s', (_name, separator) => {
      const number = { ...numbered({ ...item('Seção'), attrs: { itemIndent: 1, markerStyle: 'upper-roman' } }), attrs: { start: 7 } }
      const origin = bullets({ ...item('Detalhe'), attrs: { itemIndent: 2 } })
      const between = separator ? [separator] : []
      open(...(side === 'acima' ? [number, ...between, origin] : [origin, ...between, number]))
      caret('Detalhe', 7)
      keys('Enter')
      expect(preview()?.dataset.pendingMarker).toBe('▪')
      keys('Backspace')
      expect(preview()).toBeNull()
      keys('Enter')
      const proposed = side === 'acima' ? 'VIII.' : 'VII.'
      expect(preview()?.dataset.pendingMarker).toBe(separator ? undefined : proposed)
      const { $from } = beginOutlinePaste(editor.state).selection
      expect(lineDepth($from.doc.resolve($from.before()), $from.parent)).toBe(2)
      expect(editor.view.dom.querySelector('[data-list-marker="VII."] > p')?.textContent).toBe('Seção')
    })
  })

  it('sair da linha encerra a sequência de recuos por Enter', () => {
    open(numbered(item('Origem')), { ...p('Outro texto'), attrs: { indent: 3 } })
    caret('Origem', 6)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    keys('Backspace')
    expect(preview()).toBeNull()
    caret('Outro texto', 5)
    keys('Enter')
    expect(textColumns()).toEqual([['Origem', 1], ['', 1], ['Outro', 3], [' texto', 3]])
    checkCaret(' texto', 0)
  })

  it('o segundo Enter respeita uma sublinha numerada que já aparece no primeiro nível', () => {
    open(numbered(item('Pai', numbered(item('A'), item('B'), { ...item('X'), attrs: { lineIndent: -1 } }, item('D')))))
    caret('X', 1)
    const original = textColumns()
    const markers = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]'),
      row => [row.firstElementChild?.textContent, row.dataset.listMarker])
    const before = markers()
    expect(original[3]).toEqual(['X', 1])
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('4.')
    keys('Enter')
    expect(preview()).toBeNull()
    expect(markers()).toEqual(before)
    expect(textColumns()[4]).toEqual(['', 1])
    keys('Enter')
    expect(textColumns()[4]).toEqual(['', 0])
    keys('Enter')
    editor.commands.insertContent('Livre')
    expect(textColumns()).toEqual([...original.slice(0, 4), ['', 0], ['Livre', 0], original[4]])
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Livre', 5)
  })

  it('digitar confirma uma caixa simples desmarcada e mantém a tarefa anterior concluída', () => {
    open(...parseMarkdown('- [x] Revisar').content!)
    caret('Revisar', 7)
    keys('Enter')
    expect(preview()?.hasAttribute('data-pending-task')).toBe(true)
    expect(editor.state.doc.firstChild!.childCount).toBe(1)
    editor.commands.insertContent('Entregar')
    expect(preview()).toBeNull()
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe('taskList')
    expect(list.content.content.map(task => [task.attrs.checked, task.textContent])).toEqual([
      [true, 'Revisar'], [false, 'Entregar'],
    ])
    checkCaret('Entregar', 8)
  })

  it.each(['caixa filha', 'caixa pai'])('Enter retoma o marcador do pai ao promover uma sugestão mista com %s', kind => {
    const tasks = (entry: JSONContent) => ({ type: 'taskList', content: [{ ...entry, type: 'taskItem', attrs: { checked: true } }] })
    const numbers = (entry: JSONContent) => ({ ...numbered(entry), attrs: { start: 3 } })
    const [parent, child] = kind === 'caixa filha' ? [numbers, tasks] : [tasks, numbers]
    open(parent(item('Pai', child(item('Filha')))))
    caret('Filha', 5)
    keys('Enter')
    expect(preview()?.hasAttribute('data-pending-task')).toBe(kind === 'caixa filha')
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns().at(-1)).toEqual(['', 2])
    keys('Enter')
    if (kind === 'caixa filha') expect(preview()?.dataset.pendingMarker).toBe('4.')
    else expect(preview()?.hasAttribute('data-pending-task')).toBe(true)
    keys('Enter')
    expect(preview()).toBeNull()
    keys('Enter')
    editor.commands.insertContent('Livre')
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', 2], ['', 0], ['Livre', 0]])
    expect(listKindAtSelection(editor.state)).toBeNull()
  })

  it('um Enter encerra uma caixa já vazia ao abrir a nota', () => {
    open({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p()] }] })
    caret('')
    expect(preview()).toBeNull()
    keys('Enter')
    expect(nodes().map(block => block.type)).toEqual(['paragraph'])
    checkCaret('', 0)
  })

  it('Backspace retira caixa e número antes de sugerir um marcador ao diminuir o recuo', () => {
    const target = { ...item('Alvo'), attrs: { taskChecked: true }, content: [{ ...p('Alvo'), attrs: { indent: 2 } }] }
    open({ ...numbered(item('Antes'), target), attrs: { start: 7 } }, { ...numbered(item('Reinício')), attrs: { start: 22 } })
    caret('Alvo')
    keys('Backspace')
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBeNull()
    expect(preview()).toBeNull()
    keys('Backspace')
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(preview()).toBeNull()
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Alvo', 0)
    const plain = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(plain))).eq(plain)).toBe(true)

    ctrl(';')
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('Alvo')
    expect(textColumns()).toEqual([['Antes', 1], ['Alvo', 1], ['Reinício', 1]])
    expect(editor.view.dom.querySelector('[data-list-marker="9."] > p')?.textContent).toBe('Reinício')
    expect(editor.view.dom.querySelector('input[type=checkbox]')).toBeNull()
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
  })

  it.each(['Backspace', 'Shift+Tab'])('%s, desfazer e refazer sugerem o marcador do nível de destino', key => {
    const child = { ...item('Detalhe'), attrs: { markerStyle: 'square' } }
    open({ ...numbered(item('Antes', bullets(child))), attrs: { start: 7 } }, { ...p('Alvo'), attrs: { indent: 2 } })
    caret('Alvo')
    const original = editor.state.doc
    if (key === 'Backspace') keys('Backspace')
    else keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    expect(listKindAtSelection(editor.state)).toBeNull()
    const outdented = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(preview()?.dataset.pendingMarker).toBe('▪')
    ctrl('y')
    expect(editor.state.doc.eq(outdented)).toBe(true)
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    checkCaret('Alvo', 0)
  })

  it('desfazer uma edição de texto sem recuo conserva a linha sem sugestão', () => {
    open(numbered(item('Antes')), { ...p('Alvo'), attrs: { indent: 1 } })
    caret('Alvo')
    editor.commands.insertContent('X')
    ctrl('z')
    expect(preview()).toBeNull()
    checkCaret('Alvo', 0)
    ctrl('y')
    expect(preview()).toBeNull()
    checkCaret('XAlvo', 1)
  })

  it('trocar o número sugerido por bullet numa linha existente preserva a numeração seguinte', () => {
    open(
      { ...numbered(item('Antes')), attrs: { start: 7 } },
      { ...p('Alvo'), attrs: { indent: 2 } },
      { ...numbered(item('Depois')), attrs: { start: 9 } },
    )
    caret('Alvo')
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    ctrl('.')
    expect(preview()?.dataset.pendingMarker).toBe('•')
    ctrl('.')
    expect(preview()).toBeNull()
    const marked = editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')
    expect(Array.from(marked, row => [row.dataset.listMarker, row.textContent])).toEqual([
      ['7.', 'Antes'], ['•', 'Alvo'], ['9.', 'Depois'],
    ])
    checkCaret('Alvo', 0)
  })

  it.each(['Enter', 'blur'])('uma linha só com espaços não confirma a sugestão com %s', action => {
    open(numbered(item('Antes')), { ...p('  '), attrs: { indent: 2 } })
    caret('  ')
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    if (action === 'Enter') keys('Enter')
    else editor.view.dom.dispatchEvent(new FocusEvent('blur'))
    expect(preview()).toBeNull()
    const items = editor.view.dom.querySelectorAll('li')
    expect(Array.from(items, row => row.textContent)).toEqual(['Antes'])
    expect(editor.state.doc.textContent).toBe('Antes  ')
  })

  it('a primeira linha filha usa a numeração do novo nível, conservando o número do pai', () => {
    open(
      { ...numbered(item('Pai')), attrs: { start: 7 } },
      { ...p('Filha'), attrs: { indent: 3 } },
      { ...numbered(item('Depois')), attrs: { start: 8 } },
    )
    caret('Filha')
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('a.')
    expect(editor.state.selection.$from.parent.attrs.indent).toBe(2)
    ctrl(';')
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="7."] > p')?.textContent).toBe('Pai')
    expect(editor.view.dom.querySelector('[data-list-marker="a."] > p')?.textContent).toBe('Filha')
    expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('Depois')
    expect(textColumns()).toEqual([['Pai', 1], ['Filha', 2], ['Depois', 1]])
  })

  it('Tab sugere o marcador do mesmo recuo e sair confirma o texto formatado', () => {
    const child = { ...item('Detalhe'), attrs: { markerStyle: 'hollow-square' } }
    const target = { ...p('Alvo'), attrs: { indent: 1 }, content: [{ type: 'text', text: 'Alvo', marks: [{ type: 'bold' }] }] }
    open(numbered(item('Antes', bullets(child))), target, p('Fora'))
    caret('Alvo', 2)
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('▫')
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Alvo', 2)
    editor.view.dom.dispatchEvent(new FocusEvent('blur'))
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="▫"] > p strong')?.textContent).toBe('Alvo')
    expect(textColumns()).toEqual([['Antes', 1], ['Detalhe', 2], ['Alvo', 2], ['Fora', 0]])
  })

  it('Enter dispensa a sugestão no meio de um título e o próximo Enter reduz seu recuo', () => {
    open(numbered(item('Antes')), { type: 'heading', attrs: { level: 3, indent: 2 }, content: [{ type: 'text', text: 'Título' }] })
    caret('Título', 2)
    keys('Tab', { shiftKey: true })
    expect(preview()?.tagName).toBe('H3')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Antes', 1], ['Título', 1]])
    expect(listKindAtSelection(editor.state)).toBeNull()
    checkCaret('Título', 2)
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Antes', 1], ['Título', 0]])
    expect(editor.state.selection.$from.parent.attrs.level).toBe(3)
    checkCaret('Título', 2)
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('Backspace no início do texto descarta a sugestão do Tab e Enter reencontra o número do pai', () => {
    open({ ...numbered(item('Pai')), attrs: { start: 7 } }, { ...p('Alvo'), attrs: { indent: 3 } })
    caret('Alvo')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('a.')
    keys('Backspace')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Pai', 1], ['Alvo', 2]])
    checkCaret('Alvo', 0)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    expect(textColumns()).toEqual([['Pai', 1], ['Alvo', 1]])
    checkCaret('Alvo', 0)
    ctrl(';')
    expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('Alvo')
  })

  it('mover o cursor conserva a sugestão e o primeiro espaço digitado no texto a confirma', () => {
    open(numbered(item('Antes')), { ...p('Alvo'), attrs: { indent: 2 } }, p('Fora'))
    caret('Alvo')
    keys('Backspace')
    caret('Alvo', 4)
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    for (const char of ' novo') {
      const { from, to } = editor.state.selection
      const insert = () => editor.state.tr.insertText(char)
      if (!editor.view.someProp('handleTextInput', fn => fn(editor.view, from, to, char, insert)))
        editor.view.dispatch(insert())
      expect(preview()).toBeNull()
    }
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    checkCaret('Alvo novo', 9)
    caret('Fora', 2)
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="2."] > p')?.textContent).toBe('Alvo novo')
    checkCaret('Fora', 2)
  })

  it.each([true, false])('apagar o último caractere confirma em uma só edição e respeita a renumeração (%s)', auto => {
    openWithShortcuts({ autoRenumberFollowing: () => auto },
      numbered(item('Antes')), p('X'), { ...numbered(item('Depois')), attrs: { start: 2 } })
    caret('X')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    const before = editor.state.doc
    const pos = editor.state.selection.from
    editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
    expect(preview()).toBeNull()
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    checkCaret('', 0)
    const labels = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('li'), el => el.dataset.listMarker)
    expect(labels()).toEqual(['1.', '2.', auto ? '3.' : '2.'])
    const after = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('X', 0)
    ctrl('y')
    expect(editor.state.doc.eq(after)).toBe(true)
    checkCaret('', 0)
  })

  it('Ctrl+Enter conserva a seleção dentro do texto e desfaz a confirmação sem desfazer o recuo', () => {
    open(numbered(item('Antes')), p('xxxx'), { ...numbered(item('Depois')), attrs: { start: 2 } })
    caret('xxxx')
    keys('Tab')
    const start = editor.state.selection.from
    editor.commands.setTextSelection({ from: start + 1, to: start + 3 })
    const before = editor.state.doc
    expect(ctrl('Enter')).toBe(true)
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="2."] > p')?.textContent).toBe('xxxx')
    expect(editor.view.dom.querySelector('[data-list-marker="3."] > p')?.textContent).toBe('Depois')
    checkCaret('xxxx', 1)
    expect(editor.state.selection.$to.parentOffset).toBe(3)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('xxxx', 1)
    expect(editor.state.selection.$to.parentOffset).toBe(3)
  })

  it('Enter com uma seleção até o fim de uma linha sugerida quebra sem confirmar nem repetir o marcador', () => {
    open(numbered(item('Antes')), p('Texto final'), { ...numbered(item('Depois')), attrs: { start: 2 } })
    caret('Texto final')
    keys('Tab')
    const start = editor.state.selection.from
    editor.commands.setTextSelection({ from: start + 5, to: start + 11 })
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns()).toEqual([['Antes', 1], ['Texto', 1], ['', 1], ['Depois', 1]])
    checkCaret('', 0)
    expect(editor.view.dom.querySelector('[data-list-marker="2."] > p')?.textContent).toBe('Depois')
  })

  it('Enter no fim da sugestão continua na coluna visível mesmo com recuo local de sublista', () => {
    const adjusted = (text: string) => ({ ...item(text), attrs: { lineIndent: -1 } })
    open(numbered(item('Pai', numbered(item('A'), item('B'), item('C',
      { ...numbered(adjusted('xxxx'), adjusted('Depois')), attrs: { start: 4 } })))))
    caret('xxxx')
    keys('Backspace')
    keys('Tab', { shiftKey: true })
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('d.')
    caret('xxxx', 4)
    const before = editor.state.doc
    keys('Enter')
    expect(preview()).toBeNull()
    expect(textColumns().slice(-3)).toEqual([['xxxx', 2], ['', 2], ['Depois', 2]])
    checkCaret('', 0)
    ctrl('z')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkCaret('xxxx', 4)
    ctrl('y')
    editor.commands.insertContent('Livre')
    expect(textColumns().slice(-3)).toEqual([['xxxx', 2], ['Livre', 2], ['Depois', 2]])
    expect(editor.view.dom.querySelector('[data-list-marker="d."] > p')?.textContent).toBe('Depois')
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it('ao sair das linhas livres, Enter volta a sugerir a continuação no mesmo recuo', () => {
    open(numbered(item('Antes')), p('Texto'), { ...numbered(item('Depois')), attrs: { start: 2 } })
    caret('Texto', 5)
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    keys('Enter')
    editor.commands.insertContent('Livre')
    keys('Enter')
    expect(preview()).toBeNull()
    editor.commands.insertContent('Outra')
    caret('Antes')
    caret('Outra', 5)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
  })

  it('Shift+Enter mantém a sugestão sobre o texto até a confirmação explícita', () => {
    open(numbered(item('Antes')), p('Alvo'))
    caret('Alvo', 2)
    keys('Tab')
    keys('Enter', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    ctrl('Enter')
    expect(preview()).toBeNull()
    expect(editor.view.dom.querySelector('[data-list-marker="2."] > p br')).toBeTruthy()
    checkCaret('Alvo', 3)
  })

  it.each([true, false])('uma linha vazia promovida confirma o número só com texto (digitar: %s)', confirm => {
    open({ ...numbered(item('Antes')), attrs: { start: 7 } }, { ...p(), attrs: { indent: 2 } })
    caret('')
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    const blank = editor.state.doc
    expect(listKindAtSelection(editor.state)).toBeNull()
    if (confirm) {
      editor.commands.insertContent('X')
      expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('X')
      expect(preview()).toBeNull()
      checkCaret('X', 1)
      ctrl('z')
      expect(editor.state.doc.eq(blank)).toBe(true)
    } else {
      editor.view.dom.dispatchEvent(new FocusEvent('blur'))
      expect(preview()).toBeNull()
      expect(editor.state.doc.eq(blank)).toBe(true)
    }
  })

  it.each([
    ['uma linha em branco de maior recuo', { ...p('  '), attrs: { indent: 4 } }],
    ['um parágrafo menos recuado', p('Novo contexto')],
  ] as const)('Backspace para em %s ao buscar um marcador', (_name, separator) => {
    open({ ...numbered(item('Antes')), attrs: { start: 7 } }, separator, { ...p('Alvo'), attrs: { indent: 2 } })
    caret('Alvo')
    keys('Backspace')
    expect(preview()).toBeNull()
    expect(editor.state.selection.$from.parent.attrs.indent).toBe(1)
    editor.view.dom.dispatchEvent(new FocusEvent('blur'))
    expect(listKindAtSelection(editor.state)).toBeNull()
  })

  it('grava o parágrafo vazio, mantém os inícios independentes e descarta a sugestão ao sair', async () => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    open({ ...numbered(item('A'), item('B')), attrs: { start: 7 } }, numbered(item('C')))
    caret('A', 1)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    const empty = editor.state.doc
    expect(empty.child(1).type.name).toBe('paragraph')
    expect(empty.child(2).attrs.start).toBe(8)
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(empty))).eq(empty)).toBe(true)
    caret('B')
    expect(preview()).toBeNull()
    caret('')
    editor.commands.insertContent('livre')
    expect(editor.state.doc.child(1).textContent).toBe('livre')
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    ctrl('z')
    expect(editor.state.doc.eq(empty)).toBe(true)
    ctrl('z')
    expect(editor.state.doc.childCount).toBe(2)
    ctrl('y')
    expect(editor.state.doc.eq(empty)).toBe(true)
    expect(preview()).toBeNull()
  })

  it('reúne os irmãos da lista original ao colar texto, atualizando o reinício adjacente do mesmo estilo em um passo de histórico', () => {
    open({ ...numbered(item('A'), item('B')), attrs: { start: 7 } }, numbered(item('C')))
    caret('A', 1)
    keys('Enter')
    const plain = editor.state.doc
    editor.commands.insertContent('colado')
    expect(preview()).toBeNull()
    expect(itemText(nodes()[0])).toEqual(['A', 'colado', 'B', 'C'])
    expect(nodes()[0].attrs!.start).toBe(7)
    expect(nodes()).toHaveLength(1)
    checkCaret('colado', 6)
    const confirmed = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(plain)).toBe(true)
    ctrl('y')
    expect(editor.state.doc.eq(confirmed)).toBe(true)
    checkCaret('colado', 6)
  })

  it('colar vários parágrafos preserva o trecho colado e a lista que vem depois', () => {
    open(numbered(item('A'), item('B')))
    caret('A', 1)
    keys('Enter')
    const blocks = ['primeira', 'segunda'].map(text => editor.schema.nodeFromJSON(p(text)))
    editor.view.dispatch(editor.state.tr.replaceSelection(new Slice(Fragment.from(blocks), 1, 1)))
    expect(preview()).toBeNull()
    expect(itemText(nodes()[0])).toEqual(['A', 'primeira'])
    expect(itemText(nodes()[1])).toEqual(['B'])
    expect(nodes()[1].attrs!.start).toBe(2)
    expect(nodes()[0].content![1].content![1].content![0].text).toBe('segunda')
    checkCaret('segunda', 7)
  })

  it('Tab atualiza a sugestão e o texto confirma um item de sublista', () => {
    open(numbered(item('pai')))
    caret('pai', 3)
    keys('Enter')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('a.')
    editor.commands.insertContent('filho')
    expect(itemText(nodes()[0].content![0].content![1])).toEqual(['filho'])
    checkCaret('filho', 5)
  })

  it('Backspace dispensa a sugestão de Enter antes de promovê-la e o histórico recupera os dois níveis', () => {
    open({ ...numbered(item('Pai')), attrs: { start: 7 } })
    caret('Pai', 3)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('a.')
    keys('Backspace')
    expect(preview()).toBeNull()
    expect(textColumns().at(-1)).toEqual(['', 2])
    const nested = editor.state.doc
    keys('Backspace')
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    const promoted = editor.state.doc
    ctrl('z')
    expect(editor.state.doc.eq(nested)).toBe(true)
    expect(preview()).toBeNull()
    ctrl('y')
    expect(editor.state.doc.eq(promoted)).toBe(true)
    expect(preview()?.dataset.pendingMarker).toBe('8.')
    editor.commands.insertContent('Irmã')
    expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('Irmã')
  })

  it('a sugestão herda o modelo ao mudar de nível e retoma o marcador explícito ao voltar', () => {
    open(numbered({ ...item('pai'), attrs: { markerStyle: 'upper-roman' } }))
    caret('pai', 3)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('II.')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('a.')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('II.')
    keys('Tab')
    editor.commands.insertContent('filho')
    expect(nodes()[0].content![0].attrs!.markerStyle).toBe('upper-roman')
    expect(nodes()[0].content![0].content![1].content![0].attrs!.markerStyle).toBeNull()
  })

  it('Shift+Tab sucessivo continua cada nível pelo marcador anterior', () => {
    const inner = numbered({ ...item('Detalhe'), attrs: { markerStyle: 'upper-alpha' } })
    const middle = bullets({ ...item('Etapa', inner), attrs: { markerStyle: 'hollow-square' } })
    const outer = numbered({ ...item('Plano', middle), attrs: { markerStyle: 'upper-roman' } }, item('Seguinte'))
    open({ ...outer, attrs: { start: 7 } }, numbered(item('Reinício')))
    caret('Detalhe', 7)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('B.')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('▫')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('VIII.')
    const markers = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]'),
      element => element.dataset.listMarker)
    expect(markers()).toEqual(['VII.', '▫', 'A.', '8.', '1.'])
    editor.commands.insertContent('Novo')
    expect(markers()).toEqual(['VII.', '▫', 'A.', 'VIII.', '8.', '1.'])
    checkCaret('Novo', 4)
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  })

  it.each(['itemIndent', 'lineIndent'])('Shift+Tab reconhece o nível visual definido por %s entre listas separadas', attr => {
    const previous = numbered(item('Primeira'), { ...item('Mais recente'), attrs: { markerStyle: 'upper-alpha' } })
    open({ ...previous, attrs: { start: 6 } }, bullets({ ...item('Detalhe'), attrs: { [attr]: 1 } }))
    caret('Detalhe', 7)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('◦')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('H.')
    editor.commands.insertContent('Próxima')
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(textColumns()).toEqual([['Primeira', 1], ['Mais recente', 1], ['Detalhe', 2], ['Próxima', 1]])
  })

  it.each(['parágrafo', 'citação', 'células'])('uma sugestão recuada conserva o bullet quando há separação por %s', separator => {
    const child = bullets({ ...item('Detalhe'), attrs: { itemIndent: 1 } })
    const previous = numbered(item('Anterior'))
    if (separator === 'células') {
      const cells = [previous, child].map(list => ({ type: 'tableCell', content: [list] }))
      open({ type: 'table', content: [{ type: 'tableRow', content: cells }] })
    } else if (separator === 'citação') {
      open(previous, { type: 'blockquote', content: [child] })
    } else {
      open(previous, p('Outro assunto'), child)
    }
    caret('Detalhe', 7)
    // Exercise marker isolation directly in a cell. Physical Enter and Tab
    // now navigate the grid, covered in pending-shortcuts.test.ts.
    if (separator === 'células') {
      const plugin = pending.get(editor.state)!
      plugin.props.handleKeyDown!.call(plugin, editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    } else keys('Enter')
    expect(changeIndent(editor, -1)).toBe(true)
    expect(preview()?.dataset.pendingMarker).toBe('•')
    editor.commands.insertContent('Outro')
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
  })

  it.each<[boolean, JSONContent]>([
    [true, { ...p(), attrs: { indent: 4 } }],
    [false, { type: 'unmarkedItem', attrs: { itemIndent: 3 }, content: [p(' \u00a0\t')] }],
  ])('a linha em branco com recuo interrompe a sequência ao voltar de nível (origem numerada: %s)', (ordered, blank) => {
    const previous = { ...numbered(item('Antes')), attrs: { start: 12 } }
    const current = { ...item('Origem'), attrs: { itemIndent: 1 } }
    open(previous, blank, ordered ? { ...numbered(current), attrs: { start: 7 } } : bullets(current))
    caret('Origem', 6)
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe(ordered ? 'h.' : '◦')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe(ordered ? '1.' : '•')
    editor.commands.insertContent('Nova')
    expect(listKindAtSelection(editor.state)).toBe(ordered ? 'orderedList' : 'bulletList')
    expect(editor.view.dom.querySelector('[data-list-marker="12."]')?.textContent).toBe('Antes')
  })

  it('a busca atravessa texto e mídia de maior recuo e continua o número da imagem no nível de destino', () => {
    const image = { type: 'image', attrs: { src: 'https://example.org/diagrama.png' } }
    const imageItem = { type: 'listItem', content: [{ type: 'paragraph', content: [image] }] }
    const video = { type: 'youtubeCard', attrs: { videoId: 'abcdefghijk', title: 'Aula' } }
    const details = { type: 'unmarkedItem', attrs: { itemIndent: 3 }, content: [p(), video] }
    open({ ...numbered(item('Antes'), imageItem), attrs: { start: 7 } },
      { ...p('Detalhe'), attrs: { indent: 4 } }, details, { ...p('Outro detalhe'), attrs: { indent: 3 } },
      bullets({ ...item('Origem'), attrs: { itemIndent: 1 } }))
    editor.state.doc.check()
    caret('Origem', 6)
    keys('Enter')
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe('9.')
    editor.commands.insertContent('Nova')
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    expect(editor.view.dom.querySelector('[data-list-marker="8."] img')).toBeTruthy()
  })

  it('ao aprofundar a sugestão, usa o marcador do filho imediatamente abaixo no nível alcançado', () => {
    open(numbered(item('Pai', bullets(item('Detalhe')))))
    caret('Pai', 3)
    keys('Enter')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe('◦')
    editor.commands.insertContent('Nova')
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
    caret('Detalhe')
    expect(listKindAtSelection(editor.state)).toBe('bulletList')
  })

  it.each([true, false])('Shift+Tab seguido por Tab recupera o estilo e a sequência de origem (numerada: %s)', ordered => {
    const origin = { ...item('Filho'), attrs: { markerStyle: ordered ? 'upper-roman' : 'square' } }
    const inner = ordered ? { ...numbered(origin), attrs: { start: 9 } } : bullets(origin)
    open((ordered ? bullets : numbered)(item('Pai', inner)))
    caret('Filho', 5)
    keys('Enter')
    const label = ordered ? 'X.' : '▪'
    expect(preview()?.dataset.pendingMarker).toBe(label)
    keys('Tab', { shiftKey: true })
    expect(preview()?.dataset.pendingMarker).toBe(ordered ? '•' : '2.')
    keys('Tab')
    expect(preview()?.dataset.pendingMarker).toBe(label)
    editor.commands.insertContent('Novo')
    const markers = [...editor.view.dom.querySelectorAll<HTMLElement>('[data-list-marker]')].map(el => el.dataset.listMarker)
    expect(markers).toEqual([ordered ? '•' : '1.', ordered ? 'IX.' : '▪', label])
    expect(textColumns()).toEqual([['Pai', 1], ['Filho', 2], ['Novo', 2]])
  })

  it.each([false, true])('ao abandonar a sugestão, conserva subitens e blocos no pai original (aninhado: %s)', async nested => {
    const { parseMarkdown, serializeMarkdown } = await import('../src/editor/codec')
    const source = numbered(item('pai', p('continuação'), bullets(item('filho'))), item('irmão'))
    open(nested ? bullets(item('avô', source)) : source)
    caret('pai', 3)
    keys('Enter')
    const owner = () => {
      const root = editor.state.doc.firstChild!
      return (nested ? root.firstChild!.child(1) : root).firstChild!
    }
    expect(preview()?.hasAttribute('data-pending-continuation')).toBe(true)
    checkCaret('', 0)
    expect(owner().content.content.map(n => n.textContent)).toEqual(['pai', '', 'continuação', 'filho'])
    const pendingDoc = editor.state.doc
    caret('irmão')
    expect(preview()).toBeNull()
    editor.commands.setContent(parseMarkdown(serializeMarkdown(editor.state.doc)))
    expect(editor.state.doc.eq(pendingDoc)).toBe(true)
    expect(owner().lastChild!.type.name).toBe('bulletList')
    expect(owner().lastChild!.textContent).toBe('filho')
    caret('')
    editor.commands.insertContent('observação')
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(owner().child(1).textContent).toBe('observação')
  })

  describe.each([true, false])('sugestão entre um item e seus filhos (mover descendentes: %s)', include => {
    const source = 'criar uma versão 480x270'
    function start() {
      const details = numbered({ ...item('ssss'), attrs: { markerStyle: 'lower-alpha' } }, item('Detalhe'))
      openWithShortcuts({ includeListDescendants: () => include },
        numbered(item('Pai', bullets(item(source, details), item('Depois')))), p('Fora'))
      caret(source, source.length)
    }
    function existingLines() {
      const columns = textColumns().filter(([name]) => name && name !== 'Nova')
      const markers = [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
        .filter(el => el.firstElementChild?.textContent !== 'Nova')
        .map(el => [el.firstElementChild?.textContent, el.dataset.listMarker])
      return { columns, markers }
    }

    it('Enter descarta a primeira sugestão e reduz só o recuo da linha até a margem', () => {
      start()
      const before = existingLines()
      for (const marker of ['◦', undefined, '2.', undefined]) {
        keys('Enter')
        expect(preview()?.dataset.pendingMarker).toBe(marker)
        expect(existingLines()).toEqual(before)
        checkCaret('', 0)
      }
      expect(listKindAtSelection(editor.state)).toBeNull()
    })

    function startMarkdown() {
      const markdown = [
        '1. [ ] copiar o template',
        '   - criar uma versão <mark style="background-color:#ffe082">480x270</mark>',
        '   <p></p>',
        '',
        '   <ol start="1"><li data-marker-style="lower-alpha"><p data-indent="2">ssss</p></li></ol>',
        '',
        '   <div data-notarium="unmarked-item" data-item-indent="1"><p data-indent="1"></p></div>',
        '',
        '2. Seguinte',
      ].join('\n')
      openWithShortcuts({ includeListDescendants: () => include }, ...parseMarkdown(markdown).content!)
      caret(source, source.length)
    }

    it('Enter preserva a sublista em HTML com recuo próprio depois do bullet em Markdown', () => {
      startMarkdown()
      const before = existingLines()
      const lineCount = textColumns().length
      for (const [level, marker] of [[2, '◦'], [2, undefined], [1, '2.'], [0, undefined],
        [0, undefined], [0, undefined]] as const) {
        keys('Enter')
        expect(preview()?.dataset.pendingMarker).toBe(marker)
        expect(existingLines()).toEqual(before)
        const { $from } = beginOutlinePaste(editor.state).selection
        expect(lineDepth($from.doc.resolve($from.before()), $from.parent)).toBe(level)
      }
      expect(textColumns()).toHaveLength(lineCount + 3)
    })

    it.each([true, false])('Tab após dispensar 2. recua só a linha vazia até o limite (recuo local: %s)', local => {
      if (local) startMarkdown()
      else start()
      const neighbours = existingLines()
      keys('Enter')
      keys('Tab', { shiftKey: true })
      expect(preview()?.dataset.pendingMarker).toBe('2.')
      keys('Enter')
      expect(preview()).toBeNull()
      keys('Enter')
      keys('Enter')
      const initial = textColumns()
      const row = initial.findIndex(([text]) => text === source) + 2
      const snapshots = [editor.state.doc]
      function checkLevel(level: number) {
        checkCaret('', 0)
        const { $from } = editor.state.selection
        expect(lineDepth($from.doc.resolve($from.before()), $from.parent)).toBe(level)
        expect(textColumns()).toEqual(initial.map((line, i) => i === row ? ['', level] : line))
        expect(existingLines()).toEqual(neighbours)
        expect(listKindAtSelection(editor.state)).toBeNull()
      }
      checkLevel(0)
      for (let level = 1; level <= MAX_INDENT_LEVEL; level++) {
        keys('Tab')
        checkLevel(level)
        snapshots.push(editor.state.doc)
      }
      keys('Tab')
      expect(editor.state.doc.eq(snapshots[MAX_INDENT_LEVEL])).toBe(true)
      for (let level = MAX_INDENT_LEVEL - 1; level >= 0; level--) {
        ctrl('z')
        expect(editor.state.doc.eq(snapshots[level])).toBe(true)
        checkLevel(level)
      }
      ctrl('y')
      checkLevel(1)
    })

    it.each([true, false])('Tab com 2. ainda sugerido aprofunda apenas a proposta (recuo local: %s)', local => {
      if (local) startMarkdown()
      else start()
      const neighbours = existingLines()
      const columns = textColumns()
      const inserted = columns.findIndex(([text]) => text === source) + 1
      keys('Enter')
      keys('Tab', { shiftKey: true })
      expect(preview()?.dataset.pendingMarker).toBe('2.')
      expect(preview()?.dataset.pendingTask).toBeUndefined()
      for (let level = 2; level <= MAX_INDENT_LEVEL; level++) {
        keys('Tab')
        expect(existingLines(), 'linhas vizinhas ao chegar ao nível ' + level).toEqual(neighbours)
        expect(textColumns().filter((_, i) => i !== inserted)).toEqual(columns)
        expect(preview()).toBeTruthy()
        const { $from } = beginOutlinePaste(editor.state).selection
        expect(lineDepth($from.doc.resolve($from.before()), $from.parent)).toBe(level)
      }
      const limit = editor.state.doc
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(limit))).eq(limit)).toBe(true)
      keys('Tab')
      expect(editor.state.doc.eq(limit)).toBe(true)
      editor.commands.insertContent('Nova')
      expect(existingLines()).toEqual(neighbours)
      expect(textColumns().find(([text]) => text === 'Nova')).toEqual(['Nova', MAX_INDENT_LEVEL])
      expect(listKindAtSelection(editor.state)).toBe('bulletList')
      const saved = serializeMarkdown(editor.state.doc)
      expect(editor.schema.nodeFromJSON(parseMarkdown(saved)).eq(editor.state.doc)).toBe(true)
    })

    it('confirma a sugestão promovida por Shift+Tab e conserva as colunas e marcadores dos filhos', () => {
      start()
      const before = existingLines()
      keys('Enter')
      keys('Tab', { shiftKey: true })
      expect(preview()?.dataset.pendingMarker).toBe('2.')
      expect(existingLines()).toEqual(before)
      editor.commands.insertContent('Nova')
      expect(preview()).toBeNull()
      expect(listKindAtSelection(editor.state)).toBe('orderedList')
      expect(textColumns().map(([text]) => text)).toEqual(['Pai', source, 'Nova', 'ssss', 'Detalhe', 'Depois', 'Fora'])
      expect(existingLines()).toEqual(before)
      checkCaret('Nova', 4)
      const doc = editor.state.doc
      expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
    })
  })

  it('Enter com seleção até o fim do item substitui a seleção por uma continuação provisória', () => {
    open(numbered(item('texto'), item('seguinte')))
    caret('texto', 3)
    const start = editor.state.selection.from
    editor.commands.setTextSelection({ from: start, to: start + 2 })
    keys('Enter')
    expect(preview()?.dataset.pendingMarker).toBe('2.')
    expect(itemText(nodes()[0])).toEqual(['tex'])
    checkCaret('', 0)
    editor.commands.insertContent('novo')
    expect(itemText(nodes()[0])).toEqual(['tex', 'novo', 'seguinte'])
  })

  it('o foco pode deixar uma sugestão de bullet e voltar ao parágrafo vazio', () => {
    open(bullets(item('linha')))
    caret('linha', 5)
    keys('Enter')
    expect(preview()).toBeTruthy()
    editor.view.dom.dispatchEvent(new FocusEvent('blur'))
    expect(preview()).toBeNull()
    expect(editor.state.doc.childCount).toBe(2)
    editor.commands.insertContent('parágrafo')
    expect(listKindAtSelection(editor.state)).toBeNull()
  })
})
