import { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import {
  applyBulletModelToSelection, applyListFormat, applyMarkerStyle, cycleTaskState, hasLineMarker, hasLineTask, hasTaskAtSelection,
  ListEditing, listKindAtSelection, removeLineMarkers, selectedMarkerStyle, setLineTask, taskStateAtSelection,
} from '../src/editor/lists'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { hasPickedMarkers, setPickedLines } from '../src/editor/line-selection'
import { CHESS_2_BULLETS, encodeListFormat, LEGAL_LIST_FORMAT, STANDARD_LIST_FORMAT } from '../src/shared/list-format'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor

function open(source: string, autoRenumberFollowing?: () => boolean) {
  const element = document.createElement('div')
  document.body.append(element)
  editor = new Editor({
    element,
    content: parseMarkdown(source),
    extensions: [...editorExtensions(), ListEditing.configure({ autoRenumberFollowing }), EditorShortcuts],
    editorProps: { handleScrollToSelection: () => true },
  })
}

afterEach(() => {
  editor?.destroy()
  document.body.replaceChildren()
})

function lines() {
  const rows: { node: PMNode; pos: number }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') rows.push({ node, pos })
  })
  return rows
}

function markers() {
  return lines().map(({ pos }) => {
    const $line = editor.state.doc.resolve(pos + 1)
    const owner = $line.depth - 1
    if (owner < 1 || $line.index(owner) !== 0) return null
    const name = $line.node(owner).type.name
    return name === 'listItem' || name === 'taskItem' ? $line.node(owner - 1).type.name : null
  })
}

function select(fromRow: number, fromOffset: number, toRow = fromRow, toOffset = fromOffset) {
  const rows = lines()
  const selection = TextSelection.create(
    editor.state.doc, rows[fromRow].pos + 1 + fromOffset, rows[toRow].pos + 1 + toOffset,
  )
  editor.view.dispatch(editor.state.tr.setSelection(selection))
}

function pick(first: number, ...others: number[]) {
  const { view } = editor
  select(first, 0)
  view.focus()
  const rows = lines()
  for (const index of others) {
    const pos = rows[index].pos
    const line = view.nodeDOM(pos) as HTMLElement
    const coords = vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: pos + 1, inside: pos, affinity: 0 })
    try {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true })
      line.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      line.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, ctrlKey: true }))
    } finally {
      coords.mockRestore()
    }
  }
}

function checkEndpoints(anchorRow: number, anchorOffset: number, headRow: number, headOffset: number) {
  const { anchor, head } = editor.state.selection
  const rows = lines()
  expect([anchor, head]).toEqual([rows[anchorRow].pos + 1 + anchorOffset, rows[headRow].pos + 1 + headOffset])
}

function checkRoundTrip() {
  const { doc, schema } = editor.state
  expect(schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
}

function textPosition(text: string) {
  let result = -1
  editor.state.doc.descendants((node, pos) => {
    const offset = node.isText ? node.text!.indexOf(text) : -1
    if (offset >= 0) result = pos + offset
  })
  expect(result).toBeGreaterThan(0)
  return result
}

function labels() {
  return [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
    .map(item => item.dataset.listMarker)
}

describe('modelo de bullets da seleção', () => {
  it('troca todos os pais escolhidos sem alcançar o filho que ficou de fora', () => {
    open('- A\n  - Filho\n- B\n- C\n- D\n- E')
    const original = editor.state.doc
    const parents = lines().filter((_, index) => index !== 1).map(row => row.pos)
    editor.view.dispatch(setPickedLines(editor.state.tr, parents, true))
    expect(applyBulletModelToSelection(editor, CHESS_2_BULLETS)).toBe(true)
    expect(labels()).toEqual(['♚', '◦', '♚', '♚', '♚', '♚'])
    expect(serializeMarkdown(editor.state.doc)).not.toContain('data-list-format')
    expect(hasPickedMarkers(editor.state)).toBe(true)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('grava o modelo só na sublista completa, mesmo com seleção de trás para frente', () => {
    open('- Pai\n  - A\n  - B\n- Fim')
    select(2, 1, 1, 0)
    expect(applyBulletModelToSelection(editor, CHESS_2_BULLETS)).toBe(true)
    expect(labels()).toEqual(['•', '♛', '♛', '•'])
    const root = editor.state.doc.firstChild!
    expect(root.attrs.listFormat).toBeNull()
    expect(root.firstChild!.child(1).attrs.listFormat).toBe(encodeListFormat({
      ...STANDARD_LIST_FORMAT, bullets: CHESS_2_BULLETS,
    }))
    expect(serializeMarkdown(editor.state.doc)).not.toContain('data-marker-style')
    checkEndpoints(2, 1, 1, 0)
    checkRoundTrip()
  })

  it('substitui glifos fixos e preserva a numeração, o alinhamento e a distância de cada lista', () => {
    const local = { ...LEGAL_LIST_FORMAT, align: 'left' as const, gapCm: 0.45 }
    open('<ul data-list-format="' + encodeListFormat(local) + '"><li data-marker-style="heart"><p>Pai</p>' +
      '<ul data-list-format="' + encodeListFormat(STANDARD_LIST_FORMAT) + '">' +
      '<li data-marker-style="club"><p>Filho</p></li></ul></li></ul>')
    editor.commands.selectAll()
    expect(applyBulletModelToSelection(editor, CHESS_2_BULLETS)).toBe(true)
    const root = editor.state.doc.firstChild!
    expect(root.attrs.listFormat).toBe(encodeListFormat({ ...local, bullets: CHESS_2_BULLETS }))
    expect(root.firstChild!.child(1).attrs.listFormat).toBe(encodeListFormat({
      ...STANDARD_LIST_FORMAT, bullets: CHESS_2_BULLETS,
    }))
    expect(labels()).toEqual(['♚', '♛'])
    expect(serializeMarkdown(editor.state.doc)).not.toContain('data-marker-style')
    checkRoundTrip()
  })

  it('converte as linhas selecionadas e preserva os extremos do texto e as listas externas', () => {
    open('3. Antes\n4. Meio\n\nTexto\n\n- Depois')
    select(1, 1, 2, 3)
    const original = editor.state.doc
    expect(applyBulletModelToSelection(editor, CHESS_2_BULLETS)).toBe(true)
    expect(labels()).toEqual(['3.', '♚', '♚', '•'])
    checkEndpoints(1, 1, 2, 3)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })
})

it('retira bullets e números juntos, conserva a tarefa e seus filhos e atualiza o número seguinte', () => {
  open('7. Antes\n8. [x] **Meio**\n   - Filho\n9. Depois\n\n- Bullet\n\n- [ ] Só caixa\n\nAvulsa')
  const original = editor.state.doc
  select(1, 2)
  const chosen = [1, 4, 5, 6].map(i => lines()[i].pos)
  editor.view.dispatch(setPickedLines(editor.state.tr, chosen, true))
  const selection = editor.state.selection
  expect(hasLineMarker(editor, 'orderedList')).toBe(true)
  expect(hasLineMarker(editor, 'bulletList')).toBe(true)
  expect(removeLineMarkers(editor)).toBe(true)
  expect(markers()).toEqual(['orderedList', 'taskList', 'bulletList', 'orderedList', null, 'taskList', null])
  expect(labels()).toEqual(['7.', '◦', '8.'])
  const head = editor.state.doc.resolve(lines()[1].pos).parent
  expect(head.attrs.checked).toBe(true)
  expect(head.firstChild!.firstChild!.marks[0].type.name).toBe('bold')
  expect(head.child(1).textContent).toBe('Filho')
  expect(hasPickedMarkers(editor.state)).toBe(true)
  expect(hasLineMarker(editor)).toBe(false)
  expect(hasLineTask(editor)).toBe(true)
  expect(removeLineMarkers(editor)).toBe(false)
  checkEndpoints(1, 2, 1, 2)
  checkRoundTrip()
  const changed = editor.state.doc
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(changed)).toBe(true)
})

it('ao retirar somente os bullets selecionados mantém a numeração escolhida no mesmo grupo', () => {
  open('- Um\n\n3. Dois\n\n- Três')
  editor.view.dispatch(setPickedLines(editor.state.tr, lines().map(row => row.pos), true))
  expect(removeLineMarkers(editor, 'bulletList')).toBe(true)
  expect(markers()).toEqual([null, 'orderedList', null])
  expect(labels()).toEqual(['3.'])
  expect(hasLineMarker(editor, 'orderedList')).toBe(true)
  checkRoundTrip()
})

it('adiciona e retira somente as caixas da seleção, mesmo quando a preferência oculta o marcador', () => {
  open('- Bullet\n\n6. [x] Feita\n7. [ ] Pendente\n\nTexto\n\n- [x] Só caixa')
  editor.view.dom.dataset.taskMarkerReplacement = 'all'
  select(4, 2, 0, 1)
  const original = editor.state.doc
  const checked = () => lines().map(({ pos }) => {
    const item = editor.state.doc.resolve(pos).parent
    return item.attrs.taskChecked ?? item.attrs.checked ?? null
  })
  expect(hasLineTask(editor)).toBe(true)
  expect(setLineTask(editor, true)).toBe(true)
  expect(checked()).toEqual([false, true, false, false, true])
  expect(markers()).toEqual(['bulletList', 'orderedList', 'orderedList', 'taskList', 'taskList'])
  expect(setLineTask(editor, true)).toBe(false)
  const withBoxes = editor.state.doc
  expect(setLineTask(editor, false)).toBe(true)
  expect(checked()).toEqual([null, null, null, null, null])
  expect(markers()).toEqual(['bulletList', 'orderedList', 'orderedList', null, null])
  expect(labels()).toEqual(['•', '6.', '7.'])
  expect(setLineTask(editor, false)).toBe(false)
  checkEndpoints(4, 2, 0, 1)
  checkRoundTrip()
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(withBoxes)).toBe(true)
  expect(checked()).toEqual([false, true, false, false, true])
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('atua na linha após Shift+Enter sem retirar o marcador nem a caixa da primeira linha', () => {
  open('4. [x] Tarefa\\\n   Continuação\n5. Vizinha')
  editor.commands.setTextSelection(textPosition('Continuação') + 2)
  expect(hasLineMarker(editor)).toBe(false)
  expect(hasLineTask(editor)).toBe(false)
  const original = editor.state.doc
  expect(removeLineMarkers(editor)).toBe(false)
  expect(setLineTask(editor, false)).toBe(false)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(setLineTask(editor, true)).toBe(true)
  expect(markers()).toEqual(['orderedList', 'taskList', 'orderedList'])
  expect(editor.state.doc.resolve(lines()[0].pos).parent.attrs.taskChecked).toBe(true)
  expect(editor.state.doc.resolve(lines()[1].pos).parent.attrs.checked).toBe(false)
  checkRoundTrip()
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('retirar caixas com uma seleção entre continuações conserva as quebras inline originais', () => {
  open('4. [x] Uma\\\n   Detalhe A\n5. [x] Outra\\\n   Detalhe B')
  editor.commands.setTextSelection({ from: textPosition('Detalhe A'), to: textPosition('Detalhe B') + 2 })
  const original = editor.state.doc
  expect(setLineTask(editor, false)).toBe(true)
  expect(lines()).toHaveLength(2)
  expect(editor.state.doc.firstChild!.child(0)).toBe(original.firstChild!.child(0))
  expect(editor.state.doc.firstChild!.child(1).attrs.taskChecked).toBeNull()
  expect(editor.state.doc.firstChild!.child(1).content.eq(original.firstChild!.child(1).content)).toBe(true)
  checkRoundTrip()
})

it('retira os marcadores da nota inteira preservando um parágrafo avulso com Shift+Enter', () => {
  open('- Marcado\n\n<p>Texto<br>Continua</p>\n\n- [x] Só caixa')
  const original = editor.state.doc
  editor.commands.selectAll()
  expect(removeLineMarkers(editor)).toBe(true)
  expect(markers()).toEqual([null, null, 'taskList'])
  expect(editor.state.doc.child(1)).toBe(original.child(1))
  expect(editor.state.doc.lastChild).toBe(original.lastChild)
  checkRoundTrip()
})

it('alterna a caixa do grupo de marcadores sem desmarcar tarefas já concluídas nem incluir os filhos', () => {
  open('7. Alfa\n   - Filho\n8. Beta')
  const originalLabels = labels()
  const group = lines().filter(line => line.node.textContent !== 'Filho').map(line => line.pos)
  const first = editor.state.doc.resolve(group[0] + 1).before(-1)
  editor.view.dispatch(setPickedLines(editor.state.tr.setNodeAttribute(first, 'taskChecked', true), group, true))
  expect(hasTaskAtSelection(editor.state)).toBe(false)
  runEditorAction(editor, 'taskList')
  expect(hasTaskAtSelection(editor.state)).toBe(true)
  expect(hasPickedMarkers(editor.state)).toBe(true)
  const states = () => lines().map(line => editor.state.doc.resolve(line.pos + 1).node(-1).attrs.taskChecked)
  expect(states()).toEqual([true, null, false])
  runEditorAction(editor, 'taskList')
  expect(states()).toEqual([true, null, true])
  runEditorAction(editor, 'taskList')
  expect(states()).toEqual([null, null, null])
  expect(labels()).toEqual(originalLabels)
})

it('o ciclo considera somente os marcadores selecionados, inclusive quando há outra tarefa pendente entre eles', () => {
  open('7. [x] Alfa\n   - [ ] Filho\n8. Beta')
  const parentRows = lines().filter(line => line.node.textContent !== 'Filho').map(line => line.pos)
  editor.view.dispatch(setPickedLines(editor.state.tr, parentRows, true))
  const initialLabels = labels()
  for (const [first, second] of [[true, false], [true, true], [null, null]]) {
    expect(cycleTaskState(editor)).toBe(true)
    const rows = lines().map(({ pos }) => editor.state.doc.resolve(pos + 1).node(-1))
    expect([rows[0].attrs.taskChecked, rows[2].attrs.taskChecked]).toEqual([first, second])
    expect(rows[1].attrs.checked).toBe(false)
    expect(hasPickedMarkers(editor.state)).toBe(true)
    expect(labels()).toEqual(initialLabels)
  }
})

it('ciclar em faixas de caracteres intercaladas mantém as seleções e as linhas intermediárias', () => {
  open('- Alfa\n\nSem tarefa\n\n7. [x] Beta')
  const { doc } = editor.state
  const spans = ['Alfa', 'Beta'].map(word => ({ from: textPosition(word) + 1, to: textPosition(word) + 3 }))
  editor.view.dispatch(editor.state.tr.setSelection(DisjointTextSelection.create(doc, spans, spans[1].from, false)))
  for (const [checked, status] of [[false, 'pending'], [true, 'complete'], [null, 'missing']] as const) {
    expect(cycleTaskState(editor)).toBe(true)
    const { doc, selection } = editor.state
    expect(selection).toBeInstanceOf(DisjointTextSelection)
    expect((selection as DisjointTextSelection).spans.map(({ from, to }) => doc.textBetween(from, to))).toEqual(['lf', 'et'])
    expect(selection.head).toBe(textPosition('Beta') + 1)
    const rows = lines().map(({ pos }) => doc.resolve(pos + 1).node(-1))
    expect(taskStateAtSelection(editor.state)).toBe(status)
    expect(rows[0].type.name).toBe(checked == null ? 'doc' : 'taskItem')
    expect(rows[0].attrs.checked).toBe(checked ?? undefined)
    expect(rows[1].type.name).toBe('doc')
    expect(rows[2].attrs.taskChecked).toBe(checked == null ? null : true)
    expect(doc.lastChild!.attrs.start).toBe(7)
  }
})

it('o comando de bullet substitui caixas novas ou antigas nas linhas escolhidas e conserva os glifos dos vizinhos', () => {
  open('- [x] <!--notarium:bullet-->Antiga\n- Vizinha\n\n- [x] Simples')
  const old = editor.state.doc
  const picks = [lines()[0].pos, lines()[2].pos]
  editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
  expect(applyMarkerStyle(editor, 'bulletList', 'square')).toBe(true)
  expect(lines().map(({ pos }) => editor.state.doc.resolve(pos + 1).node(-1).attrs.taskChecked)).toEqual([null, null, null])
  expect(labels()).toEqual(['▪', '•', '▪'])
  expect(hasPickedMarkers(editor.state)).toBe(true)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(old)).toBe(true)
})

it('um grupo misto com caixa e bullet fica inativo e recupera o glifo oculto ao reaplicar o bullet', () => {
  open('<ul><li data-marker-style="square" data-task-checked="false"><p>Oculto</p></li><li><p>Visível</p></li></ul>')
  editor.view.dispatch(setPickedLines(editor.state.tr, lines().map(line => line.pos), true))
  expect(listKindAtSelection(editor.state, true)).toBeNull()
  expect(listKindAtSelection(editor.state, false)).toBe('bulletList')
  runEditorAction(editor, 'bulletList')
  expect(listKindAtSelection(editor.state, true)).toBe('bulletList')
  expect(labels()).toEqual(['▪', '•'])
})

it('uma seleção contínua inversa une tarefas e mantém os extremos dentro das palavras durante o ciclo', () => {
  open('- Bullet\n\nTexto\n\n8. [x] Oito\n9. Nove')
  select(2, 3, 0, 1)
  const selection = editor.state.selection
  const initial = editor.state.doc
  for (const [step, expected] of [['pending', false], ['complete', true], ['missing', null]] as const) {
    runEditorAction(editor, 'taskList')
    const owners = lines().map(({ pos }) => editor.state.doc.resolve(pos + 1).node(-1))
    expect(taskStateAtSelection(editor.state)).toBe(step)
    expect(owners.slice(0, 2).map(node => node.attrs.checked)).toEqual([expected ?? undefined, expected ?? undefined])
    expect(owners.slice(2).map(node => node.attrs.taskChecked)).toEqual([expected == null ? null : true, null])
    checkEndpoints(2, 3, 0, 1)
  }
  for (let i = 0; i < 3; i++) runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(initial)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

function numberShortcut() {
  const event = new KeyboardEvent('keydown', {
    key: ';', code: 'Semicolon', ctrlKey: true, bubbles: true, cancelable: true,
  })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

describe('marcadores nas linhas selecionadas', () => {
  it('marca apenas as linhas do intervalo entre quebras, inclusive na seleção inversa de um item', () => {
    open('7. Início\\\n   Contexto\\\n   **Primeira**\\\n   *Segunda*\\\n   Depois\\\n   Fim\n8. Irmã')
    const original = editor.state.doc
    const selection = TextSelection.create(original, textPosition('Depois'), textPosition('Primeira') + 2)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    expect(runEditorAction(editor, 'bulletList')).toBe(true)
    expect(lines().map(({ node }) => node.textBetween(0, node.content.size, '', '\n'))).toEqual([
      'Início\nContexto', 'Primeira', 'Segunda', 'Depois\nFim', 'Irmã',
    ])
    expect(markers()).toEqual(['orderedList', 'bulletList', 'bulletList', null, 'orderedList'])
    expect(lines()[1].node.firstChild!.marks[0].type.name).toBe('bold')
    expect(lines()[2].node.firstChild!.marks[0].type.name).toBe('italic')
    checkEndpoints(3, 0, 1, 2)
    checkRoundTrip()
    const changed = editor.state.doc
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    runEditorAction(editor, 'redo')
    expect(editor.state.doc.eq(changed)).toBe(true)
    checkEndpoints(3, 0, 1, 2)
  })

  it('aplica o estilo às linhas de duas faixas de caracteres separadas por quebras suaves e explícitas', () => {
    open('Antes\nEscolha um\\\nCentro\\\nEscolha dois\nDepois\n\nFora\\\nIntacta')
    const original = editor.state.doc
    const other = original.lastChild!
    const spans = ['um', 'dois'].map(word => ({ from: textPosition(word), to: textPosition(word) + word.length }))
    const selection = DisjointTextSelection.create(original, spans, spans[1].from, false)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    expect(applyMarkerStyle(editor, 'orderedList', 'upper-roman')).toBe(true)
    expect(labels()).toEqual(['I.', 'I.'])
    expect(lines().map(({ node }) => node.textBetween(0, node.content.size, '', '\n'))).toEqual([
      'Antes', 'Escolha um', 'Centro', 'Escolha dois', 'Depois', 'Fora\nIntacta',
    ])
    expect(markers()).toEqual([null, 'orderedList', null, 'orderedList', null, null])
    expect(editor.state.doc.lastChild!.eq(other)).toBe(true)
    expect(editor.state.selection).toBeInstanceOf(DisjointTextSelection)
    const { doc } = editor.state
    expect((editor.state.selection as DisjointTextSelection).spans.map(s => doc.textBetween(s.from, s.to))).toEqual(['um', 'dois'])
    expect(editor.state.selection.head).toBe(textPosition('dois'))
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
  })

  it('o preset na continuação preserva o numeral original e o cursor dentro da palavra', () => {
    open('7. Origem\\\n   Destino\n8. Outra')
    editor.commands.setTextSelection(textPosition('Destino') + 3)
    expect(listKindAtSelection(editor.state)).toBeNull()
    expect(selectedMarkerStyle(editor, 'orderedList')).toBeNull()
    expect(applyListFormat(editor, LEGAL_LIST_FORMAT)).toBe(true)
    expect(markers()).toEqual(['orderedList', 'orderedList', 'orderedList'])
    expect(labels()[0]).toBe('7.')
    expect(labels().at(-1)).toBe('8.')
    expect(editor.state.selection.head).toBe(textPosition('Destino') + 3)
    checkRoundTrip()
  })

  it('um marcador no espaço entre duas quebras pertence à linha vazia', () => {
    open('<p>Antes<br><br>Depois</p>')
    const before = editor.state.doc
    select(0, 'Antes'.length + 1)
    expect(runEditorAction(editor, 'bulletList')).toBe(true)
    expect(lines().map(({ node }) => node.textContent)).toEqual(['Antes', '', 'Depois'])
    expect(markers()).toEqual([null, 'bulletList', null])
    checkEndpoints(1, 0, 1, 0)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(before)).toBe(true)
    checkEndpoints(0, 'Antes'.length + 1, 0, 'Antes'.length + 1)
  })

  it('um grupo de marcadores mantém as continuações no mesmo item', () => {
    open('7. Uma\\\n   Continuação\n8. Outra')
    editor.view.dispatch(setPickedLines(editor.state.tr, lines().map(line => line.pos), true))
    expect(applyMarkerStyle(editor, 'bulletList', 'square')).toBe(true)
    expect(markers()).toEqual(['bulletList', 'bulletList'])
    expect(lines()[0].node.child(1).type.name).toBe('hardBreak')
    expect(hasPickedMarkers(editor.state)).toBe(true)
    checkRoundTrip()
  })

  it('selecionar tudo inclui parágrafos em torno do código e mantém o bloco de código intacto', () => {
    open('Primeira\n\n```ts\nconst linha = 3\n```\n\nÚltima')
    const code = editor.state.doc.child(1)
    editor.commands.selectAll()
    expect(runEditorAction(editor, 'orderedList')).toBe(true)
    expect(markers()).toEqual(['orderedList', 'orderedList'])
    expect(editor.state.doc.child(1)).toBe(code)
    const numbered = editor.state.doc
    numberShortcut()
    expect(editor.state.doc.eq(numbered)).toBe(true)
    checkRoundTrip()
  })
  it('Ctrl+A e Ctrl+; uniformizam a numeração por nível segundo as preferências e mantêm os reinícios', () => {
    open('4. Tema\n   1. Primeiro\n      1. Neto\n   2. Segundo\n5. Outro\n   - Filho')
    select(0, 1)
    applyListFormat(editor, LEGAL_LIST_FORMAT)
    select(1, 3)
    applyMarkerStyle(editor, 'orderedList', 'upper-alpha')
    const original = editor.state.doc
    editor.commands.selectAll()
    numberShortcut()
    expect(labels()).toEqual(['4.', 'a.', 'i.', 'b.', '5.', 'a.'])
    checkRoundTrip()
    numberShortcut()
    expect(labels()).toEqual(['4.', 'a.', 'i.', 'b.', '5.', 'a.'])
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
  })

  it('Ctrl+; em marcadores escolhidos usa o modelo da linha clicada inclusive nas listas adjacentes', () => {
    open('3. Tema\n4. Outro\n\n<!-- notarium:list-boundary -->\n\n8. Reinício')
    select(0, 1)
    applyListFormat(editor, LEGAL_LIST_FORMAT)
    applyMarkerStyle(editor, 'orderedList', 'ordinal')
    const original = editor.state.doc
    editor.view.dispatch(setPickedLines(editor.state.tr, lines().map(line => line.pos), true))
    numberShortcut()
    expect(labels()).toEqual(['III -', 'IV -', 'VIII -'])
    expect(hasPickedMarkers(editor.state)).toBe(true)
    checkRoundTrip()
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    runEditorAction(editor, 'redo')
    expect(hasPickedMarkers(editor.state)).toBe(true)
    expect(labels()).toEqual(['III -', 'IV -', 'VIII -'])
  })
  it.each(['Slash', 'Semicolon'])('Ctrl+. e Ctrl+; usam a mesma escolha de linhas com a tecla %s', (code) => {
    open('Primeira\n\nIntercalada\n\nÚltima')
    pick(0, 2)
    const markersViaKey = (key: string, physicalKey: string) => {
      const event = new KeyboardEvent('keydown', {
        key, code: physicalKey, ctrlKey: true, bubbles: true, cancelable: true,
      })
      editor.view.dom.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      return markers()
    }
    expect(markersViaKey('.', 'Period')).toEqual(['bulletList', null, 'bulletList'])
    expect(markersViaKey(';', code)).toEqual(['orderedList', null, 'orderedList'])
    expect(markersViaKey(';', code)).toEqual([null, null, null])
    checkRoundTrip()
  })
  it.each(['bulletList', 'orderedList'] as const)(
    'aplica %s a um intervalo misto e conserva as duas extremidades da seleção inversa no histórico',
    (kind) => {
      open('## **Título**\n\n- Segunda\n\nTerceira\n\nQuarta\n\nFora')
      const before = editor.state.doc
      select(3, 2, 0, 1)
      expect(runEditorAction(editor, kind)).toBe(true)
      expect(markers()).toEqual([kind, kind, kind, kind, null])
      expect(editor.state.doc.firstChild!.childCount).toBe(4)
      expect(lines()[0].node.eq(before.firstChild!)).toBe(true)
      expect(listKindAtSelection(editor.state)).toBe(kind)
      checkEndpoints(3, 2, 0, 1)
      checkRoundTrip()
      const changed = editor.state.doc
      expect(runEditorAction(editor, 'undo')).toBe(true)
      expect(editor.state.doc.eq(before)).toBe(true)
      checkEndpoints(3, 2, 0, 1)
      expect(runEditorAction(editor, 'redo')).toBe(true)
      expect(editor.state.doc.eq(changed)).toBe(true)
      checkEndpoints(3, 2, 0, 1)
      expect(runEditorAction(editor, kind)).toBe(true)
      expect(markers()).toEqual([null, null, null, null, null])
      checkEndpoints(3, 2, 0, 1)
    },
  )

  it('inclui parágrafos vazios internos e exclui a linha onde o intervalo termina no deslocamento zero', () => {
    open('A\n\n<p></p>\n\nB\n\nC')
    select(0, 0, 2, 0)
    runEditorAction(editor, 'bulletList')
    expect(markers()).toEqual(['bulletList', 'bulletList', null, null])
    checkEndpoints(0, 0, 2, 0)
    checkRoundTrip()
    runEditorAction(editor, 'bulletList')
    expect(markers()).toEqual([null, null, null, null])
  })

  it('mantém a escolha de ocorrências iguais ao trocar e remover os marcadores com Ctrl+clique', () => {
    open('Mesmo')
    // ProseMirror nodes are immutable. Multiple positions may legitimately
    // contain the very same paragraph object, e.g. when duplicating a block.
    const { doc, tr } = editor.state
    editor.view.dispatch(tr.replaceWith(0, doc.content.size, Array(5).fill(doc.firstChild!)).setMeta('addToHistory', false))
    pick(4, 0, 2)
    runEditorAction(editor, 'bulletList')
    expect(markers()).toEqual(['bulletList', null, 'bulletList', null, 'bulletList'])
    checkEndpoints(2, 0, 2, 0)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['orderedList', null, 'orderedList', null, 'orderedList'])
    expect(listKindAtSelection(editor.state)).toBe('orderedList')
    checkRoundTrip()
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(markers()).toEqual(['bulletList', null, 'bulletList', null, 'bulletList'])
    expect(runEditorAction(editor, 'redo')).toBe(true)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual([null, null, null, null, null])
    checkEndpoints(2, 0, 2, 0)
  })

  it('em uma escolha mista uniformiza os marcadores e conserva o filho e a continuação intercalados', () => {
    open('- ## Pai\n\n  **Ponte**\n\n  - Filho\n    1. Neto\n\n  Aparte\n- Irmão\n\nFim')
    expect(lines().map(({ node }) => node.textContent)).toEqual(['Pai', 'Ponte', 'Filho', 'Neto', 'Aparte', 'Irmão', 'Fim'])
    const before = editor.state.doc
    const originalRows = lines().map(({ node }) => node)
    pick(4, 0, 2)
    expect(listKindAtSelection(editor.state)).toBeNull()
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(['orderedList', null, 'orderedList', 'orderedList', 'orderedList', 'bulletList', null])
    expect(lines().every(({ node }, i) => node.eq(originalRows[i]))).toBe(true)
    const parent = editor.state.doc.firstChild!.firstChild!
    expect(parent.firstChild!.attrs.level).toBe(2)
    expect(parent.child(1).eq(originalRows[1])).toBe(true)
    expect(parent.child(2).firstChild!.child(1).firstChild!.textContent).toBe('Neto')
    checkEndpoints(2, 0, 2, 0)
    checkRoundTrip()
    const changed = editor.state.doc
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(runEditorAction(editor, 'redo')).toBe(true)
    expect(editor.state.doc.eq(changed)).toBe(true)
  })

  it.each([true, false])('a atualização automática (%s) respeita a interrupção depois das linhas escolhidas', enabled => {
    open('Antes\n\n9. Nove\n10. Dez\n\nDepois\n\n---\n\n42. Outra sequência', () => enabled)
    pick(0, 3)
    runEditorAction(editor, 'orderedList')
    expect(markers()).toEqual(Array(5).fill('orderedList'))
    const numberedRows = lines().map(({ pos }) => {
      const $row = editor.state.doc.resolve(pos + 1)
      return $row.node(-2).attrs.start + $row.index(-2)
    })
    expect([numberedRows[1], numberedRows[2], numberedRows[4]]).toEqual(enabled ? [2, 3, 42] : [9, 10, 42])
    checkRoundTrip()
  })

  it('conserva o ordinal e a tarefa filha do irmão pulado ao dividir a mesma lista numerada', () => {
    open('9. Alfa\n10. ## **Intacto**\n    - [x] Conferido\n11. Gama')
    const savedItem = editor.state.doc.firstChild!.child(1)
    pick(3, 0)
    runEditorAction(editor, 'bulletList')
    expect(markers()).toEqual(['bulletList', 'orderedList', 'taskList', 'bulletList'])
    const middle = editor.state.doc.child(1)
    expect(middle.attrs.start).toBe(10)
    expect(middle.firstChild!.eq(savedItem)).toBe(true)
    checkRoundTrip()
  })

  it.each([true, false])('a atualização automática (%s) controla o número intercalado na seleção mista', enabled => {
    open('Avulsa\n\n1. Um\n2. Dois\n3. Três', () => enabled)
    pick(0, 1, 3)
    runEditorAction(editor, 'orderedList')
    const $row = editor.state.doc.resolve(lines()[2].pos + 1)
    expect($row.node(-2).attrs.start + $row.index(-2)).toBe(enabled ? 3 : 2)
    checkRoundTrip()
  })
})
