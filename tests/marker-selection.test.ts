import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { EDIT_ORDINAL_EVENT, editOrdinalAt, hasPickedMarkers, pickedLinePositions, selectedLines, setPickedLines } from '../src/editor/line-selection'
import { lineDepth, MAX_INDENT_LEVEL } from '../src/editor/list-depth'
import { applyMarkerStyle, changeIndent, ListEditing, markerOrdinal } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'
import { refreshTaskMarkerHints } from '../src/editor/task-marker-gap'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { MarkerTextSelection, selectedMarkerParts, spanForTextSelection, textSelectionForSpan } from '../src/editor/marker-text-selection'
import { contextClipboardContent } from '../src/editor/outline-clipboard'

let editor: Editor

function open(source: string, position?: 'before' | 'after', replacement?: 'none' | 'bullets' | 'all') {
  const element = document.createElement('div')
  if (position) element.dataset.taskCheckboxPosition = position
  if (replacement) element.dataset.taskMarkerReplacement = replacement
  document.body.append(element)
  editor = new Editor({
    element,
    content: parseMarkdown(source),
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    editorProps: { handleScrollToSelection: () => true },
  })
}

afterEach(() => {
  editor?.destroy()
  document.body.replaceChildren()
})

function markerEvent(text: string, type: 'mousedown' | 'dblclick', detail = 1, ctrlKey = false) {
  const items = editor.view.dom.querySelectorAll('li[data-list-marker]')
  const item = [...items].find(li => li.firstElementChild?.textContent === text)
  expect(item).toBeDefined()
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: -1, detail, ctrlKey })
  item!.dispatchEvent(event)
  return event
}

function clickMarker(text: string, ctrlKey = false) {
  expect(markerEvent(text, 'mousedown', 1, ctrlKey).defaultPrevented).toBe(true)
}

function ctrlText(text: string, from: number, to = from) {
  const { view } = editor
  const line = [...view.dom.querySelectorAll('p')].find(p => p.textContent === text)!
  const pos = view.posAtDOM(line, 0)
  const coords = vi.spyOn(view, 'posAtCoords').mockImplementation(({ left }) => ({
    pos: pos + (left ? to : from), inside: pos - 1, affinity: 0,
  }))
  try {
    line.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true }))
    line.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, ctrlKey: true, clientX: to === from ? 0 : 20 }))
  } finally { coords.mockRestore() }
}

function keyOn(element: Element, key: string) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

it('um Ctrl+arraste mantém a linha vazia e a mídia de bloco previamente escolhidas pelos marcadores', () => {
  open('<ol start="6"><li><p></p><figure data-notarium="media"><a href="https://example.org/a.mp4">Vídeo</a></figure>' +
    '<p>Continuar</p></li><li><p></p></li></ol>\n\nIntervalo\n\nProva')
  const { view } = editor, original = view.state.doc
  const heads = [...view.dom.querySelectorAll('li > p:first-child')].map(p => view.posAtDOM(p, 0) - 1)
  expect(heads).toHaveLength(2)
  view.dispatch(setPickedLines(view.state.tr, heads, true))
  ctrlText('Prova', 0, 2)
  const selection = view.state.selection.getBookmark().resolve(original)
  const data = contextClipboardContent(view, selection)
  expect(data.text.split('\n')).toEqual(['6. Vídeo', '7. ', 'Pr'])
  expect(data.html).toContain('https://example.org/a.mp4')
  view.dispatch(view.state.tr.deleteSelection())
  expect(view.state.doc.textContent).toBe('ContinuarIntervaloova')
  expect(view.dom.querySelector('figure')).toBeNull()
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(original)).toBe(true)
})

it('mantém a escolha de caixa e numeração ao acrescentar faixas e mapear o bookmark do menu', () => {
  open('Antes\n\n1. [x] Alpha\n2. [ ] Beta\n3. [x] Gamma')
  const { view } = editor, doc = view.state.doc
  const [a, , c] = [...view.dom.querySelectorAll('li > p')].map(p => view.posAtDOM(p, 0))
  const checkbox = { marker: false, task: true }
  const number = { marker: true, task: false }
  const first = spanForTextSelection(new MarkerTextSelection(doc.resolve(a + 2), doc.resolve(a), undefined, checkbox))
  const second = spanForTextSelection(new MarkerTextSelection(doc.resolve(c), doc.resolve(c + 2), number))
  const picked = DisjointTextSelection.create(doc, [second, first], c + 2, true)
  const tr = view.state.tr.insertText('X', 1)
  const mapped = picked.getBookmark().map(tr.mapping).resolve(tr.doc)
  expect(mapped).toBeInstanceOf(DisjointTextSelection)
  const [one, two] = (mapped as DisjointTextSelection).spans.map(span => textSelectionForSpan(tr.doc, span))
  expect(selectedMarkerParts(one, a)).toEqual(checkbox)
  expect(selectedMarkerParts(two, c)).toEqual(number)
  expect([one.$from.parent.textBetween(one.$from.parentOffset, one.$to.parentOffset),
    two.$from.parent.textBetween(two.$from.parentOffset, two.$to.parentOffset)]).toEqual(['Al', 'Ga'])
})

it('unir um arraste à faixa da mídia mantém o limite textual no item vizinho', () => {
  open('<ol start="5"><li><p>Antes</p></li><li><p></p><figure data-notarium="media">' +
    '<a href="https://example.org/a.mp4">Vídeo</a></figure></li><li><p>Depois</p></li></ol>')
  const { view } = editor, doc = view.state.doc
  const [first, media, last] = [...view.dom.querySelectorAll('li > p')].map(el => view.posAtDOM(el, 0))
  const block = { from: media - 1, to: media + 1 + doc.resolve(media).node(-1).child(1).nodeSize, wholeBlock: true }
  for (const [from, to, expectText] of [[media, last + 2, '6. Vídeo\nDe'], [first + 3, media, 'es\n6. Vídeo']] as const) {
    const selection = DisjointTextSelection.create(doc, [block, { from, to }], to, true)
    const copied = contextClipboardContent(view, selection.getBookmark().resolve(doc))
    expect(copied.text).toBe(expectText)
    expect(copied.html).toContain('https://example.org/a.mp4')
  }
})

it.each([
  { position: undefined, toCheckbox: 'ArrowRight', toGap: 'ArrowLeft', removeBox: 'Delete' },
  { position: 'before' as const, toCheckbox: 'ArrowLeft', toGap: 'ArrowRight', removeBox: 'Backspace' },
])('a posição $position permite alcançar a caixa e $removeBox retira só a caixa numerada', ({ position, toCheckbox, toGap, removeBox }) => {
  open('8. Anterior\n9. [x] Atual\n10. [ ] Seguinte', position)
  const item = editor.view.dom.querySelector<HTMLElement>('li[data-task-checked=true]')!
  const start = editor.view.posAtDOM(item.querySelector('p')!, 0)
  editor.commands.setTextSelection(start)
  editor.view.focus()
  const original = editor.state.doc
  const gap = item.querySelector<HTMLElement>('.task-marker-gap')!
  keyOn(editor.view.dom, 'ArrowLeft')
  expect(document.activeElement).toBe(gap)
  expect(editor.state.selection.head).toBe(start)
  keyOn(gap, 'ArrowDown')
  expect(document.activeElement).toBe(editor.view.dom)
  // jsdom has no native vertical movement. Electron navigates from this caret.
  keyOn(editor.view.dom, 'ArrowLeft')
  keyOn(gap, toCheckbox)
  const box = item.querySelector<HTMLInputElement>('.list-task-checkbox')!
  expect(document.activeElement).toBe(box)
  keyOn(box, toGap)
  expect(document.activeElement).toBe(gap)
  keyOn(gap, 'Escape')
  expect(document.activeElement).toBe(editor.view.dom)
  expect(editor.state.doc).toBe(original)
  keyOn(editor.view.dom, 'ArrowLeft')
  keyOn(gap, removeBox)
  const list = editor.state.doc.firstChild!
  expect(list.type.name).toBe('orderedList')
  expect(list.childCount).toBe(3)
  expect(list.attrs.start).toBe(8)
  expect(list.child(1).attrs.taskChecked).toBeNull()
  expect(list.child(2).attrs.taskChecked).toBe(false)
  expect(document.activeElement).toBe(editor.view.dom)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it.each([
  { position: undefined, removeMarker: 'Backspace' },
  { position: 'before' as const, removeMarker: 'Delete' },
])('na posição $position clicar no intervalo e usar $removeMarker preserva tarefa e filhos', ({ position, removeMarker }) => {
  open('<ul><li data-task-checked="true"><p>Pai</p><ol><li><p>Filho</p></li></ol></li><li><p>Último</p></li></ul>', position, 'none')
  const original = editor.state.doc
  editor.commands.focus('end')
  const gap = editor.view.dom.querySelector<HTMLElement>('.task-marker-gap')!
  gap.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(document.activeElement).toBe(gap)
  expect(editor.state.selection.$from.parent.textContent).toBe('Pai')
  expect(editor.state.selection.$from.parentOffset).toBe(0)
  keyOn(gap, removeMarker)
  const task = editor.state.doc.firstChild!
  expect(task.type.name).toBe('taskList')
  expect(task.firstChild!.attrs.checked).toBe(true)
  expect(task.firstChild!.child(1).eq(original.firstChild!.firstChild!.child(1))).toBe(true)
  expect(editor.state.doc.lastChild!.type.name).toBe('bulletList')
  expect(editor.state.doc.lastChild!.textContent).toBe('Último')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('trocar as preferências atualiza a dica e devolve o cursor ao texto quando a caixa substitui o marcador', () => {
  open('1. [ ] Primeira\n2. Segunda')
  const view = editor.view
  const container = view.dom.parentElement!
  const original = editor.state.doc
  const gap = view.dom.querySelector<HTMLElement>('.task-marker-gap')!
  const input = view.dom.querySelector<HTMLInputElement>('.list-task-checkbox')!
  expect(gap.title).toContain('Backspace remove o marcador')
  container.dataset.taskCheckboxPosition = 'before'
  refreshTaskMarkerHints(view)
  expect(gap.getAttribute('aria-label')).toContain('Backspace remove a caixa')
  keyOn(view.dom, 'ArrowLeft')
  expect(document.activeElement).toBe(gap)
  container.dataset.taskMarkerReplacement = 'all'
  refreshTaskMarkerHints(view)
  expect(document.activeElement).toBe(view.dom)
  keyOn(view.dom, 'ArrowLeft')
  expect(document.activeElement).not.toBe(gap)
  gap.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(document.activeElement).not.toBe(gap)
  input.focus()
  keyOn(input, 'ArrowRight')
  expect(document.activeElement).toBe(view.dom)
  expect(editor.state.doc).toBe(original)
  expect(markerEvent('Primeira', 'dblclick').defaultPrevented).toBe(false)
  expect(hasPickedMarkers(editor.state)).toBe(false)
  clickMarker('Segunda')
  expectPicked(['Primeira', 'Segunda'])
  input.click()
  expect(editor.state.doc.firstChild!.firstChild!.attrs.taskChecked).toBe(true)
  container.dataset.taskMarkerReplacement = 'none'
  const restored = view.dom.querySelector<HTMLElement>('.task-marker-gap')!
  restored.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(document.activeElement).toBe(restored)
})

it.each([
  { position: 'after' as const, replaces: 'bullets' as const, removeBox: true },
  { position: 'before' as const, replaces: 'none' as const, removeBox: false },
  { position: 'before' as const, replaces: 'bullets' as const, removeBox: false },
  { position: 'after' as const, replaces: 'all' as const, removeBox: true },
  { position: 'before' as const, replaces: 'all' as const, removeBox: true },
])('Backspace no início do texto apaga o vizinho visível em $position (substituição $replaces)', ({ position, replaces, removeBox }) => {
  open('8. Anterior\n9. [x] Atual\n10. Seguinte', position, replaces)
  const view = editor.view
  const original = editor.state.doc
  const paragraph = view.dom.querySelector('li[data-task-checked] > p')!
  editor.commands.setTextSelection(view.posAtDOM(paragraph, 0))
  keyOn(view.dom, 'Backspace')
  const { $from } = editor.state.selection
  expect($from.parent.textContent).toBe('Atual')
  expect($from.parentOffset).toBe(0)
  if (removeBox) {
    expect($from.node(-2).type.name).toBe('orderedList')
    expect($from.node(-2).attrs.start).toBe(8)
    expect($from.node(-2).childCount).toBe(3)
    expect($from.node(-1).attrs.taskChecked).toBeNull()
  } else {
    expect($from.node(-2).type.name).toBe('taskList')
    expect($from.node(-1).attrs.checked).toBe(true)
  }
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('no padrão, a caixa substitui apenas o bullet do nível atual, inclusive em listas aninhadas', () => {
  open('<ul><li data-task-checked="true"><p>Bullet</p><ol><li data-task-checked="true"><p>Número</p></li></ol></li></ul>', 'before')
  const view = editor.view
  const original = editor.state.doc
  const bullet = view.dom.querySelector<HTMLElement>('ul > li > .task-marker-gap')!
  const number = view.dom.querySelector<HTMLElement>('ol > li > .task-marker-gap')!
  bullet.focus()
  expect(document.activeElement).not.toBe(bullet)
  number.focus()
  expect(document.activeElement).toBe(number)
  keyOn(number, 'Escape')
  const text = view.dom.querySelector('ul > li > p')!
  editor.commands.setTextSelection(view.posAtDOM(text, 0))
  keyOn(view.dom, 'Backspace')
  const plain = editor.state.doc.firstChild!
  expect(plain.type.name).toBe('unmarkedItem')
  expect(plain.content.eq(original.firstChild!.firstChild!.content)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

function expectPicked(labels: string[]) {
  expect(hasPickedMarkers(editor.state)).toBe(labels.length > 0)
  expect(pickedLinePositions(editor.state).map(pos => editor.state.doc.nodeAt(pos)?.textContent)).toEqual(labels)
  const decorations = editor.view.dom.querySelectorAll('li > .marker-line-picked')
  expect(Array.from(decorations, line => line.textContent)).toEqual(labels)
}

it('um clique no marcador escolhe números e bullets do mesmo nível nos dois sentidos', () => {
  open('1. Antes\n   - Isolado\n2. Pai\n   - Alfa\n     1. Neto\n   - Beta\n   1. Gama\n3. Depois\n   1. Outro')
  const original = editor.state.doc
  clickMarker('Beta')
  expectPicked(['Alfa', 'Beta', 'Gama'])
  clickMarker('Outro')
  expectPicked(['Outro'])
  expect(editor.state.doc).toBe(original)
})

it('alterna todos ou um no último grupo e mantém os grupos acrescentados com Ctrl', () => {
  open('1. Pai\n   - Alfa\n   - Beta\n2. Irmã\n\nIntervalo\n\n- Norte\n- Sul')
  const original = editor.state.doc
  clickMarker('Irmã')
  expectPicked(['Pai', 'Irmã'])
  clickMarker('Norte', true)
  expectPicked(['Pai', 'Irmã', 'Norte', 'Sul'])
  clickMarker('Beta', true)
  expectPicked(['Pai', 'Alfa', 'Beta', 'Irmã', 'Norte', 'Sul'])
  clickMarker('Alfa')
  expectPicked(['Pai', 'Alfa', 'Irmã', 'Norte', 'Sul'])
  clickMarker('Alfa')
  expectPicked(['Pai', 'Alfa', 'Beta', 'Irmã', 'Norte', 'Sul'])
  clickMarker('Sul')
  expectPicked(['Norte', 'Sul'])
  expect(editor.state.doc).toBe(original)
})

it('Ctrl inclui o grupo inteiro na primeira vez e depois retira ou inclui cada marcador', () => {
  open('- Um\n- Dois\n- Três\n\nIntervalo\n\n1. Quatro\n2. Cinco')
  clickMarker('Dois', true)
  expectPicked(['Um', 'Dois', 'Três'])
  clickMarker('Quatro', true)
  expectPicked(['Um', 'Dois', 'Três', 'Quatro', 'Cinco'])
  clickMarker('Dois', true)
  expectPicked(['Um', 'Três', 'Quatro', 'Cinco'])
  clickMarker('Dois', true)
  expectPicked(['Um', 'Dois', 'Três', 'Quatro', 'Cinco'])
  clickMarker('Cinco', true)
  clickMarker('Quatro', true)
  expectPicked(['Um', 'Dois', 'Três'])
  clickMarker('Cinco', true)
  expectPicked(['Um', 'Dois', 'Três', 'Quatro', 'Cinco'])
})

it.each([
  'linha marcador trecho', 'linha trecho marcador', 'trecho linha marcador',
  'trecho marcador linha', 'marcador linha trecho', 'marcador trecho linha',
])('Ctrl combina linhas, marcadores e trechos na ordem %s', order => {
  open('Alfa\n\n1. Pai\n   - Beta\n   - Irmão\n\nIntervalo\n\nGama')
  const { view } = editor, original = view.state.doc
  for (const step of order.split(' ')) {
    if (step === 'linha') ctrlText('Alfa', 1)
    if (step === 'trecho') ctrlText('Gama', 3, 1)
    if (step === 'marcador') {
      clickMarker('Beta', true)
      if (order.startsWith('marcador')) {
        expectPicked(['Beta', 'Irmão'])
        clickMarker('Beta')
      }
    }
  }
  const selection = view.state.selection.getBookmark().resolve(original)
  expect(selection).toBeInstanceOf(DisjointTextSelection)
  const lines = selectedLines({ doc: original, selection })
  expect(lines.map(pos => original.nodeAt(pos)!.textContent).sort()).toEqual(['Alfa', 'Beta', 'Gama'])
  expect(view.dom.querySelector('li.text-marker-selected > p')?.textContent).toBe('Beta')
  expect(contextClipboardContent(view, selection).text.split('\n')).toEqual(['Alfa', '  ◦ Beta', 'am'])
  clickMarker('Beta', true)
  expect(contextClipboardContent(view, view.state.selection).text).toBe('Alfa\nam')
  expect(view.state.doc).toBe(original)
})

it('Ctrl no marcador de uma mídia alterna o bloco sem perder o texto selecionado', () => {
  open('<ol start="6"><li><p></p><figure data-notarium="media"><a href="https://example.org/a.mp4">Vídeo</a></figure>' +
    '<p>Continuar</p></li><li><p>Fim</p></li></ol>\n\nProva')
  const { view } = editor
  ctrlText('Prova', 0, 2)
  clickMarker('', true)
  expect(contextClipboardContent(view, view.state.selection).text).toBe('6. Vídeo\nPr')
  clickMarker('', true)
  expect(contextClipboardContent(view, view.state.selection).text).toBe('Pr')
})

it('Ctrl na caixa de tarefa alterna a tarefa sem iniciar a seleção de marcadores', () => {
  open('1. [ ] Tarefa\n2. Outra', 'after', 'all')
  const input = editor.view.dom.querySelector<HTMLInputElement>('.list-task-checkbox')!
  for (const type of ['mousedown', 'mouseup', 'click']) {
    input.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ctrlKey: true }))
  }
  expect(editor.state.doc.firstChild!.firstChild!.attrs.taskChecked).toBe(true)
  expectPicked([])
})

function depths() {
  const levels: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) levels.push(lineDepth(editor.state.doc.resolve(pos), node))
  })
  return levels
}

it.each([true, false])('cada marcador selecionado muda um nível com Incluir subitens %s', include => {
  open('1. Pai\n   - Um\n     - Neto\n   - Dois\n2. Irmã\n\nIntervalo\n\n- Última')
  clickMarker('Pai')
  clickMarker('Pai')
  clickMarker('Dois', true)
  clickMarker('Dois', true)
  clickMarker('Última', true)
  const chosen = ['Pai', 'Um', 'Última']
  expectPicked(chosen)
  const original = depths()
  expect(changeIndent(editor, 1, include)).toBe(true)
  expect(depths()).toEqual([2, 3, include ? 4 : 3, include ? 3 : 2, 1, 0, 2])
  expectPicked(chosen)
  expect(changeIndent(editor, -1, include)).toBe(true)
  expect(depths()).toEqual(original)
  expectPicked(chosen)
})

it('o marcador de uma citação dentro do ramo selecionado recebe um único passo de recuo', () => {
  open('<ul><li><p>Principal</p><blockquote><ol><li><p>Citada</p></li></ol></blockquote></li>' +
    '<li><p>Vizinha</p></li></ul>')
  expect(editor.view.dom.querySelector('li > blockquote ol p')?.textContent).toBe('Citada')
  clickMarker('Principal')
  clickMarker('Principal')
  clickMarker('Citada', true)
  const original = editor.state.doc
  const [parent, quoted, sibling] = depths()
  expect(changeIndent(editor, 1, true)).toBe(true)
  expect(depths()).toEqual([parent + 1, quoted + 1, sibling])
  expectPicked(['Principal', 'Citada'])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expectPicked(['Principal', 'Citada'])
})

it('preserva todo o grupo se qualquer marcador esgotou o recuo', () => {
  open('<ul><li data-item-indent="' + (MAX_INDENT_LEVEL - 1) + '"><p>No limite</p></li>' +
    '<li><p>Na margem</p></li></ul>')
  clickMarker('No limite')
  clickMarker('Na margem', true)
  const original = editor.state.doc
  expect(changeIndent(editor, 1)).toBe(false)
  expect(changeIndent(editor, -1)).toBe(false)
  expect(editor.state.doc).toBe(original)
  expectPicked(['No limite', 'Na margem'])
})

it('Tab recua os marcadores escolhidos em células distintas e mantém a seleção', () => {
  open('<table><tbody><tr><td><ul><li><p>Alfa</p></li></ul></td>' +
    '<td><ol><li><p>Beta</p></li><li><p>Gama</p></li></ol></td></tr></tbody></table>')
  clickMarker('Alfa')
  clickMarker('Beta', true)
  clickMarker('Gama', true)
  keyOn(editor.view.dom, 'Tab')
  expect(depths()).toEqual([2, 2, 1])
  expectPicked(['Alfa', 'Beta'])
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  }))
  expect(depths()).toEqual([1, 1, 1])
  expectPicked(['Alfa', 'Beta'])
})

it('usa o recuo real de cada linha e encerra no primeiro parágrafo menos recuado', () => {
  open('<ol><li data-item-indent="1"><p>Anterior</p></li>' +
    '<li><p>Pai</p></li><li data-item-indent="1"><p>Alfa</p></li>' +
    '<li data-line-indent="2"><p>Descendente</p></li><li data-line-indent="1"><p>Beta</p>' +
    '<p>Continuação sem recuo local</p></li><li data-line-indent="1"><p>Outro</p></li></ol>')
  clickMarker('Beta')
  expectPicked(['Alfa', 'Beta'])
  clickMarker('Outro')
  expectPicked(['Outro'])
})

it('combina listas de raiz adjacentes até que um parágrafo encerre a sequência', () => {
  open('1. Números\n\n- Bullets\n\nIntervalo\n\n1. Nova sequência')
  clickMarker('Números')
  expectPicked(['Números', 'Bullets'])
})

it('mantém a escolha na barra e no menu flutuante e desfaz ao pressionar fora', () => {
  open('- Primeiro\n- Segundo')
  const toolbar = document.createElement('div')
  toolbar.setAttribute('role', 'toolbar')
  const trigger = document.createElement('button')
  toolbar.append(trigger)
  const portal = document.createElement('div')
  portal.setAttribute('data-editor-toolbar-popup', '')
  const option = document.createElement('button')
  portal.append(option)
  document.body.append(toolbar, portal)
  clickMarker('Segundo')
  for (const button of [trigger, option]) {
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expectPicked(['Primeiro', 'Segundo'])
  }
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expectPicked([])
})

it('o duplo clique no número solicita a edição somente da linha clicada e conserva o caret', () => {
  open('1. Outra linha\n2. Numerada\n\n- Bullet')
  const original = editor.state.doc
  const text = editor.view.dom.querySelectorAll('ol p')[1].firstChild!
  const caret = editor.view.posAtDOM(text, 3)
  editor.commands.setTextSelection(caret)
  let requests = 0
  editor.view.dom.addEventListener(EDIT_ORDINAL_EVENT, () => {
    requests++
    expectPicked([])
    expect(editor.state.selection.head).toBe(caret)
  })
  clickMarker('Numerada')
  expectPicked(['Outra linha', 'Numerada', 'Bullet'])
  expect(requests).toBe(0)
  markerEvent('Numerada', 'mousedown', 2)
  expect(markerEvent('Numerada', 'dblclick', 2).defaultPrevented).toBe(true)
  expect(requests).toBe(1)
  expectPicked([])
  clickMarker('Bullet')
  markerEvent('Bullet', 'mousedown', 2)
  expect(markerEvent('Bullet', 'dblclick', 2).defaultPrevented).toBe(false)
  expect(requests).toBe(1)
  expect(editor.state.doc).toBe(original)
})

it('o número pertence à primeira linha, mesmo quando o cursor veio de uma continuação', () => {
  open('7. Início\\\n   Continuação')
  const original = editor.state.doc
  const paragraph = editor.view.dom.querySelector('ol p')!
  editor.commands.setTextSelection(editor.view.posAtDOM(paragraph.lastChild!, 2))
  expect(markerOrdinal(editor)).toBeNull()
  clickMarker('InícioContinuação')
  markerEvent('InícioContinuação', 'dblclick', 2)
  expect(markerOrdinal(editor)).toBe(7)
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  expect(applyMarkerStyle(editor, 'orderedList')).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('a edição aberta pelo menu usa o número apontado dentro da seleção de marcadores', () => {
  open('5. Primeira\n6. Segunda\n\n- Bullet')
  const original = editor.state.doc
  const { view } = editor
  const head = view.dom.querySelectorAll('ol p')[1]
  const bullet = view.dom.querySelector('ul p')!
  const ordinals: (number | null)[] = []
  view.dom.addEventListener(EDIT_ORDINAL_EVENT, () => ordinals.push(markerOrdinal(editor)))
  clickMarker('Primeira')
  expectPicked(['Primeira', 'Segunda', 'Bullet'])
  expect(editOrdinalAt(view, bullet)).toBe(false)
  expect(editOrdinalAt(view, head)).toBe(true)
  expect(ordinals).toEqual([6])
  expectPicked([])
  expect(view.state.selection.$head.parent.textContent).toBe('Segunda')
  expect(view.state.doc).toBe(original)
  editor.commands.clearContent()
  expect(editOrdinalAt(view, head)).toBe(false)
  expect(ordinals).toEqual([6])
})
