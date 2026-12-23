import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { lineDepth } from '../src/editor/list-depth'
import { ListEditing, listKindAtSelection, markerOrdinal, refreshListFormat } from '../src/editor/lists'
import { beginOutlinePaste } from '../src/editor/pending-list'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => editor?.destroy())

function open(source: string, listMarkersByLevel?: () => boolean) {
  editor = new Editor({
    element: document.createElement('div'),
    content: parseMarkdown(source),
    extensions: [...editorExtensions(), ListEditing.configure({ listMarkersByLevel }), EditorShortcuts],
    editorProps: { handleScrollToSelection: () => true },
  })
}

function start(source: string, text: string, listMarkersByLevel?: () => boolean) {
  open(source, listMarkersByLevel)
  const paragraph = [...editor.view.dom.querySelectorAll('p')].find(el => el.textContent === text)!
  editor.commands.setTextSelection(editor.view.posAtDOM(paragraph, paragraph.childNodes.length))
  press('Enter')
}

function press(key: string, ctrlKey = false, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, ctrlKey, shiftKey, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

const preview = () => editor.view.dom.querySelector<HTMLElement>('[data-pending-marker]')?.dataset.pendingMarker
const pendingTask = () => editor.view.dom.querySelector<HTMLElement>('[data-pending-task]')?.dataset.pendingTask

it.each([['-', 2], ['-', 3], ['7.', 2], ['7.', 3]] as const)(
  'Tab após Enter avança um nível na sugestão de %s com recuo local %i e Shift+Tab volta ao inicial',
  (marker, indent) => {
    start(`${marker} <p data-indent="${indent}">Alvo</p>\n\n<p></p>`, 'Alvo')
    const level = () => {
      const { $from } = beginOutlinePaste(editor.state).selection
      return lineDepth($from.doc.resolve($from.before()), $from.parent)
    }
    const initial = preview()
    expect(initial).toBeTruthy()
    expect(level()).toBe(indent)
    press('Tab')
    expect(preview()).toBeTruthy()
    expect(level()).toBe(indent + 1)
    press('Tab', false, true)
    expect(preview()).toBe(initial)
    expect(level()).toBe(indent)
    press('Tab')
    press('Enter', true)
    expect(preview()).toBeUndefined()
    expect(level()).toBe(indent + 1)
    editor.commands.insertContent('Filho')
    const doc = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  },
)

it('Ctrl+Enter aceita até uma sugestão vazia com tarefa e mantém os filhos e o histórico', () => {
  start('7. [x] Pai\n   - Filho\n8. Seguinte', 'Pai')
  expect(pendingTask()).toBe('number')
  const blank = editor.state.doc
  press('Enter', true)
  expect(preview()).toBeUndefined()
  expect(markerOrdinal(editor)).toBe(8)
  expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBe(false)
  expect(editor.state.selection.$from.parentOffset).toBe(0)
  expect(editor.view.dom.querySelector('[data-list-marker="9."] > p')?.textContent).toBe('Seguinte')
  const confirmed = editor.state.doc
  press('z', true)
  expect(editor.state.doc.eq(blank)).toBe(true)
  press('y', true)
  expect(editor.state.doc.eq(confirmed)).toBe(true)
})

it('Esc na sugestão do Enter preserva a coluna de escrita sem confirmar ao digitar', () => {
  start('1. Antes\n2. Depois', 'Antes')
  expect(preview()).toBe('2.')
  press('Escape')
  expect(preview()).toBeUndefined()
  editor.commands.insertContent('Livre')
  expect(listKindAtSelection(editor.state)).toBeNull()
  expect(editor.state.selection.$from.parent.attrs.indent).toBe(1)
  expect(editor.view.dom.querySelector('[data-list-marker="2."] > p')?.textContent).toBe('Depois')
})

it('dentro de uma lista em uma célula Enter e Ctrl+Enter usam a grade sem sugerir outro marcador', () => {
  start('<table><tbody><tr><td><ol><li><p>Item</p></li></ol></td></tr></tbody></table>', 'Item')
  expect(preview()).toBeUndefined()
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(2)
  const item = editor.view.dom.querySelector('td li p')!
  editor.commands.setTextSelection(editor.view.posAtDOM(item, 0))
  press('Enter', true)
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(3)
  expect(editor.view.dom.querySelectorAll('td li')).toHaveLength(1)
  expect(editor.state.selection.$from.index(1)).toBe(1)
  expect(preview()).toBeUndefined()
})

it('atualiza a prévia aberta, conserva o ordinal e confirma o estilo herdado durante Enter e Tab', () => {
  let byLevel = true
  start('<ol><li><p>Pai</p><ol start="4"><li><p>Filho</p></li></ol></li></ol>', 'Filho', () => byLevel)
  expect(preview()).toBe('e.')
  const empty = editor.state.doc
  const selection = editor.state.selection
  byLevel = false
  refreshListFormat(editor)
  expect(preview()).toBe('5.')
  expect(editor.state.doc).toBe(empty)
  expect(editor.state.selection.eq(selection)).toBe(true)
  press('Tab')
  expect(preview()).toBe('1.')
  press('z', true)
  expect(editor.state.doc.eq(empty)).toBe(true)
  expect(preview()).toBe('5.')
  press('y', true)
  expect(preview()).toBe('1.')
  press('Tab', false, true)
  expect(preview()).toBe('5.')
  press('.', true)
  expect(preview()).toBe('•')
  press(';', true)
  expect(preview()).toBe('5.')
  editor.commands.insertContent('Irmão')
  expect(markerOrdinal(editor)).toBe(5)
  expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBeNull()
  byLevel = true
  refreshListFormat(editor)
  expect(editor.view.dom.querySelector('[data-list-marker="e."] > p')?.textContent).toBe('Irmão')
})

it('a escolha explícita continua nos irmãos e o filho usa o primeiro marcador do modelo', () => {
  start('<ol data-list-format="upper-roman lower-alpha lower-roman square disc circle hollow-square right 0.2">' +
    '<li><p>Pai</p><ol start="7"><li data-marker-style="lower-roman"><p>Filho</p></li></ol></li></ol>',
    'Filho', () => false)
  expect(preview()).toBe('viii.')
  press('Tab')
  expect(preview()).toBe('I.')
  press('.', true)
  expect(preview()).toBe('▪')
  editor.commands.insertContent('Neto')
  expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBeNull()
  expect(editor.view.dom.querySelector('[data-list-marker="vii."] > p')?.textContent).toBe('Filho')
})

it('Ctrl+; usa o primeiro estilo na linha vazia recuada e o ordinal do próximo irmão', () => {
  let byLevel = false
  open('<p data-indent="2"></p>\n\n<ol start="8"><li data-item-indent="1"><p>Existente</p></li></ol>',
    () => byLevel)
  press(';', true)
  editor.commands.insertContent('Nova')
  const labels = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li')].map(li => li.dataset.listMarker)
  expect(labels()).toEqual(['8.', '9.'])
  expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBeNull()
  byLevel = true
  refreshListFormat(editor)
  expect(labels()).toEqual(['h.', 'i.'])
})

it.each(['bullets', 'all', 'none'])('Ctrl+. segue a preferência %s na sugestão de uma tarefa numerada', mode => {
  start('7. [x] Origem\n8. Seguinte', 'Origem')
  editor.view.dom.dataset.taskMarkerReplacement = mode
  const empty = editor.state.doc
  expect(pendingTask()).toBe('number')
  press('.', true)
  press('.', true)
  expect(preview()).toBe('•')
  expect(pendingTask()).toBe(mode === 'none' ? 'bullet' : undefined)
  expect(editor.state.doc.eq(empty)).toBe(true)
  editor.commands.insertContent('Anotação')
  expect(listKindAtSelection(editor.state)).toBe('bulletList')
  expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBe(mode === 'none' ? false : null)
  expect(editor.state.doc.firstChild!.firstChild!.attrs.taskChecked).toBe(true)
  expect(editor.state.doc.lastChild!.attrs.start).toBe(8)
})

it('Ctrl+. revela o glifo de uma sugestão que já tem bullet e caixa', () => {
  start('<ul><li data-marker-style="square" data-task-checked="true"><p>Origem</p></li></ul>', 'Origem')
  expect(pendingTask()).toBe('bullet')
  press('.', true)
  expect(pendingTask()).toBeUndefined()
  expect(preview()).toBe('▪')
  editor.commands.insertContent('Anotação')
  expect(editor.state.selection.$from.node(-1).attrs.taskChecked).toBeNull()
  expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBe('square')
})

it('Ctrl+. e Ctrl+; escolhem o marcador provisório até digitar e preservam a contagem dos vizinhos', () => {
  start('7. Origem\n8. Seguinte', 'Origem')
  const empty = editor.state.doc
  expect(preview()).toBe('8.')
  press('.', true)
  expect(preview()).toBe('•')
  expect(editor.state.doc.eq(empty)).toBe(true)
  press(';', true)
  expect(preview()).toBe('8.')
  press(';', true)
  expect(preview()).toBe('8.')
  expect(editor.state.doc.eq(empty)).toBe(true)
  editor.commands.insertContent('Incluída')
  expect(markerOrdinal(editor)).toBe(8)
  expect(editor.state.doc.firstChild!.child(2).textContent).toBe('Seguinte')
})

it('confirma um bullet no meio da lista somente ao digitar e conserva a numeração seguinte', () => {
  start('7. Antes\n8. Depois', 'Antes')
  const empty = editor.state.doc
  press('.', true)
  editor.commands.insertContent('Observação')
  expect(listKindAtSelection(editor.state)).toBe('bulletList')
  expect(editor.state.doc.lastChild!.attrs.start).toBe(8)
  press('z', true)
  expect(editor.state.doc.eq(empty)).toBe(true)
})

it('sair da sugestão após trocar o marcador mantém os filhos da linha de origem', () => {
  start('1. Origem\n   - Filho\n2. Seguinte', 'Origem')
  const empty = editor.state.doc
  press('.', true)
  expect(preview()).toBe('•')
  editor.view.dom.dispatchEvent(new FocusEvent('blur'))
  expect(preview()).toBeUndefined()
  expect(editor.state.doc.eq(empty)).toBe(true)
  editor.commands.insertContent('Livre')
  expect(listKindAtSelection(editor.state)).toBeNull()
})

it('ao mudar o recuo de uma sugestão escolhida, retoma o marcador do nível alcançado', () => {
  start('1. Copiar o texto\n   - Apagar página 10', 'Apagar página 10')
  press('Tab', false, true)
  expect(preview()).toBe('2.')
  press(';', true)
  press('Tab')
  expect(preview()).toBe('◦')
  editor.commands.insertContent('Subitem')
  expect(listKindAtSelection(editor.state)).toBe('bulletList')
})

it('restaura o romano de cima ao voltar para numeração entre dois estilos', () => {
  start('<ol start="7"><li data-marker-style="upper-roman"><p>Origem</p></li><li><p>Decimal</p></li></ol>', 'Origem')
  expect(preview()).toBe('VIII.')
  press('.', true)
  expect(preview()).toBe('•')
  press(';', true)
  expect(preview()).toBe('VIII.')
  editor.commands.insertContent('Seguinte')
  expect(markerOrdinal(editor)).toBe(8)
  expect(editor.state.selection.$from.node(-1).attrs.markerStyle).toBe('upper-roman')
  expect(editor.view.dom.querySelector('[data-list-marker="8."] > p')?.textContent).toBe('Decimal')
})

it.each([
  ['', '8.'],
  ['<p data-indent="4"></p>', '1.'],
  ['<p data-indent="4">detalhe<br><br>outro detalhe</p>', '1.'],
])('Ctrl+; procura a numeração acima dos bullets até uma linha vazia (%s)', (separator, marker) => {
  start(['7. Antes', separator, '- Observação\n- Detalhe'].filter(Boolean).join('\n\n'), 'Detalhe')
  press(';', true)
  expect(preview()).toBe(marker)
  editor.commands.insertContent('Seguinte')
  expect(markerOrdinal(editor)).toBe(Number.parseInt(marker))
})
