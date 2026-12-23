import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { headingFoldLevels, headingSectionsFromLevel, hiddenHeadingSections, readHeadingFoldEnds, readHeadingFolds, restoreHeadingFolds,
  revealHeadingPosition, setHeadingFoldingEnabled, setHeadingFolds, setSubheadingFolds, subheadingFolds } from '../src/editor/heading-fold'
import { organizeHeadings } from '../src/editor/organize-headings'
import { applyBlockLevel } from '../src/editor/headings'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
const open = (markdown: string) => editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
const select = (pos: number) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)))
const positions = () => readHeadingFolds(editor.state)
afterEach(() => editor.destroy())

it('o menu distingue subtítulos de ramos de lista, trechos e títulos dentro de citações', () => {
  const passage = ['Resumo', 'Detalhe'].map(text =>
    '<p data-fold-group="0edba6a3-d4bf-499e-8791-000000000009">' + text + '</p>')
  open(['# Guia', '- Lista\n  - Item', ...passage, '> ## Citação\n>\n> ### Interno\n>\n> Texto',
    '1. ## Tema', 'Conteúdo', '# Outra', '## Parte', 'Fim'].join('\n\n'))
  const { view } = editor
  const [guide, quote, inner, topic, other, part] = headingSectionsFromLevel(editor.state, 1)
  view.dom.querySelector<HTMLButtonElement>('.list-fold-toggle')!.click()
  view.dom.querySelector<HTMLButtonElement>('.paragraph-fold-toggle')!.click()
  const independent = positions()
  expect(independent).toHaveLength(2)
  restoreHeadingFolds(view, [...independent, other, part])
  const original = editor.state.doc
  setSubheadingFolds(view, guide, true)
  expect(positions()).toEqual([...independent, topic, other, part])
  setSubheadingFolds(view, quote, true)
  expect(positions()).toEqual([...independent, inner, topic, other, part])
  setSubheadingFolds(view, guide, false)
  expect(positions()).toEqual([...independent, inner, other, part])
  expect(editor.state.doc).toBe(original)
})

it('ao abrir o pai para recolher os subtítulos, mantém fora o texto inserido depois da dobra', () => {
  open('# Guia\n\n## Tema\n\nGuardado\n\nFora\n\n### Independente\n\nOutro texto')
  const [guide, topic, external] = headingSectionsFromLevel(editor.state, 1)
  const end = editor.state.doc.resolve(0).posAtIndex(3)
  restoreHeadingFolds(editor.view, [guide], { [guide]: end })
  setSubheadingFolds(editor.view, guide, true)
  expect(positions()).toEqual([topic])
  expect(readHeadingFoldEnds(editor.state)).toEqual({ [topic]: end })
  expect([...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(el => el.textContent)).toEqual(['Guardado'])
  restoreHeadingFolds(editor.view, [guide, topic, external], { [guide]: end, [topic]: end })
  setSubheadingFolds(editor.view, guide, false)
  expect(positions()).toEqual([external])
  expect(readHeadingFoldEnds(editor.state)).toBeUndefined()
})

it('sem subtítulos ou sem a preferência de recolher títulos, o menu não oferece nem executa os comandos', () => {
  open('# Guia\n\n## Tema\n\nTexto\n\n# Outro\n\nFinal')
  const [guide, topic, other] = headingSectionsFromLevel(editor.state, 1)
  expect(subheadingFolds(editor.state, topic)).toBeUndefined()
  expect(subheadingFolds(editor.state, other)).toBeUndefined()
  setHeadingFoldingEnabled(editor.view, false)
  expect(subheadingFolds(editor.state, guide)).toBeUndefined()
  const before = editor.state
  setSubheadingFolds(editor.view, guide, true)
  expect(editor.state).toBe(before)
})

it('um título em uma célula só controla as subseções da própria célula', () => {
  open('# Fora\n\n<table><tr><td><h2>Um</h2><h3>A</h3><p>Texto A</p></td>' +
    '<td><h2>Dois</h2><h3>B</h3><p>Texto B</p></td></tr></table>')
  const [outer, first, a, second, b] = headingSectionsFromLevel(editor.state, 1)
  expect(subheadingFolds(editor.state, outer)).toBeUndefined()
  setSubheadingFolds(editor.view, first, true)
  expect(positions()).toEqual([a])
  setSubheadingFolds(editor.view, second, true)
  setSubheadingFolds(editor.view, first, false)
  expect(positions()).toEqual([b])
})

it('muda o nível exato sem abrir pais nem alterar os outros níveis e as listas', () => {
  open('# A\n\n## B\n\n### C\n\n- Item\n  - Filho\n\n## D\n\nTexto\n\n# Vazio')
  const { view } = editor
  const [a, b, c, d] = headingSectionsFromLevel(editor.state, 1)
  view.dom.querySelector<HTMLButtonElement>('.list-fold-toggle')!.click()
  const [list] = positions()
  restoreHeadingFolds(view, [list, a, b, c])
  expect(headingFoldLevels(editor.state)).toEqual([
    { level: 1, total: 1, closed: 1 },
    { level: 2, total: 2, closed: 1 },
    { level: 3, total: 1, closed: 1 },
  ])
  setHeadingFolds(view, 2, true)
  expect(positions()).toEqual([a, b, c, list, d])
  setHeadingFolds(view, 2, false)
  expect(positions()).toEqual([a, c, list])
  setHeadingFolds(view, 1, false)
  expect(positions()).toEqual([c, list])
  setHeadingFolds(view, 'all', false)
  expect(positions()).toEqual([list])
  const before = editor.state
  setHeadingFolds(view, 'all', false)
  setHeadingFolds(view, 6, true)
  expect(editor.state).toBe(before)
})

it('recolhe de uma vez até H6 e mantém o cursor visível sem incluir a operação no desfazer', () => {
  open('# Pai\n\n## Parte\n\n###### Anexo\n\nDetalhe')
  const { view } = editor
  const [parent, child, nested] = headingSectionsFromLevel(editor.state, 1)
  select(editor.state.doc.content.size - 1)
  view.dispatch(editor.state.tr.insertText('!'))
  let changes = 0
  editor.on('transaction', () => changes++)
  setHeadingFolds(view, 'all', true)
  expect(changes).toBe(1)
  expect(positions()).toEqual([parent, child, nested])
  expect(editor.state.selection.$from.parent.textContent).toBe('Pai')
  setHeadingFoldingEnabled(view, false)
  setHeadingFolds(view, 'all', false)
  expect(positions()).toEqual([parent, child, nested])
  setHeadingFoldingEnabled(view, true)
  setHeadingFolds(view, 'all', false)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('PaiParteAnexoDetalhe')
  expect(positions()).toEqual([])
})

it.each([1, 2, 3, 4, 5, 6])('delimita H%i pelo nível entre linhas com e sem marcador, mesmo com nomes repetidos', level => {
  const h = '#'.repeat(level)
  const source = [h + ' Plano', 'Primeiro', '1. ' + h + ' Plano', 'Segundo',
    '<div data-notarium="unmarked-item"><h' + level + '>Plano</h' + level + '></div>', 'Terceiro'].join('\n\n')
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(source) })
  const heads = headingSectionsFromLevel(editor.state, 1)
  expect(heads).toHaveLength(3)
  for (const [index, label] of ['Primeiro', 'Segundo', 'Terceiro'].entries()) {
    restoreHeadingFolds(editor.view, [heads[index]])
    const hidden = editor.view.dom.querySelectorAll('.heading-fold-hidden')
    expect(Array.from(hidden, el => el.textContent)).toEqual([label])
    expect(editor.view.dom.querySelectorAll('.heading-fold-toggle')).toHaveLength(3)
  }
})

it('um título sem corpo não ganha uma seta de lista para esconder o título irmão', () => {
  open('- # Pai\n  - # Igual\n\nCorpo')
  expect(editor.view.dom.querySelector('.list-fold-toggle')).toBeNull()
  expect(editor.view.dom.querySelector('.heading-fold-toggle')?.getAttribute('aria-label')).toMatch(/Igual$/)
})

it('a última linha de um ramo fechado não protege um parágrafo externo que continua visível', () => {
  open('- Pai\n  - ## Plano\n\nExterno\n\n## Fim')
  const [heading] = headingSectionsFromLevel(editor.state, 1)
  restoreHeadingFolds(editor.view, [heading])
  const external = hiddenHeadingSections(editor.state)[0].end - 2
  expect(editor.view.dom.querySelector('.heading-fold-hidden')?.textContent).toBe('Externo')
  editor.view.dom.querySelector<HTMLButtonElement>('.list-fold-toggle')!.click()
  expect(hiddenHeadingSections(editor.state).map(s => s.node.type.name)).toEqual(['listItem'])
  expect(editor.view.dom.querySelector('p.heading-fold-hidden')).toBeNull()
  revealHeadingPosition(editor.view, external)
  expect(positions()).toHaveLength(2)
  select(external)
  editor.view.dom.querySelector<HTMLButtonElement>('.list-fold-toggle')!.click()
  expect(positions()).toEqual([heading])
  expect(editor.state.selection.$from.parent.textContent).toBe('Plano')
  expect(editor.view.dom.querySelector('.heading-fold-hidden')?.textContent).toBe('Externo')
})

it('o comando Parágrafo transfere o recolhimento do título para o item e de volta ao desfazer', () => {
  editor = new Editor({
    extensions: [...editorExtensions(), EditorShortcuts],
    content: parseMarkdown('1. # Plano\n   - Filho\n2. Entrega'),
  })
  const [head] = headingSectionsFromLevel(editor.state, 1)
  select(head + 1)
  restoreHeadingFolds(editor.view, [head])
  expect(positions()).toEqual([head])
  expect(applyBlockLevel(editor, 0)).toBe(true)
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  expect(positions()).toEqual([head - 1])
  expect(editor.view.dom.querySelector('.list-fold-toggle[aria-expanded=false]')).not.toBeNull()
  runEditorAction(editor, 'undo')
  expect(positions()).toEqual([head])
  expect(editor.view.dom.querySelector('.heading-fold-toggle[aria-expanded=false]')).not.toBeNull()
  runEditorAction(editor, 'redo')
  expect(positions()).toEqual([head - 1])
})

it('o primeiro Backspace retira a numeração de um título recolhido sem abrir os filhos', () => {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown('1. # Plano\n   - Filho\n2. Entrega'),
  })
  const [head] = headingSectionsFromLevel(editor.state, 1)
  select(head + 1)
  restoreHeadingFolds(editor.view, [head])
  const press = () => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Backspace', bubbles: true, cancelable: true,
  }))
  press()
  expect(editor.state.selection.$from.parent.type.name).toBe('heading')
  expect(positions()).toEqual([head - 1])
  press()
  expect(editor.view.dom.querySelector('h1')?.getAttribute('data-heading-prefix')).toBe('#')
  expect(positions()).toEqual([head - 1])
  runEditorAction(editor, 'undo')
  expect(editor.view.dom.querySelector('[data-heading-prefix]')).toBeNull()
  runEditorAction(editor, 'undo')
  expect(positions()).toEqual([head])
})

it('encontra títulos com corpo dentro de cada contêiner e revela apenas ancestrais da posição', () => {
  open('# Pai\n\n> ## Interno\n>\n> Texto\n\n### Outro\n\nCorpo\n\n## Vazio\n\n# Fim')
  const all = headingSectionsFromLevel(editor.state, 1)
  expect(all.map(pos => editor.state.doc.nodeAt(pos)?.textContent)).toEqual(['Pai', 'Interno', 'Outro'])
  expect(headingSectionsFromLevel(editor.state, 3)).toEqual([all[2]])
  const original = serializeMarkdown(editor.state.doc)
  restoreHeadingFolds(editor.view, [...all, all[0], -1, 99999])
  expect(positions()).toEqual(all)
  const nestedBody = all[1] + editor.state.doc.nodeAt(all[1])!.nodeSize + 1
  revealHeadingPosition(editor.view, nestedBody)
  expect(positions()).toEqual([all[2]])
  expect(serializeMarkdown(editor.state.doc)).toBe(original)
})

it('acompanha a mesma seção ao inserir texto antes dela, reordenar blocos e desfazer a ordenação', () => {
  open('Prefixo\n\n# Zulu\n\nZ\n\n# Alfa\n\nA')
  const [zulu] = headingSectionsFromLevel(editor.state, 1)
  restoreHeadingFolds(editor.view, [zulu])
  select(2)
  editor.commands.insertContent('123')
  expect(positions()).toEqual([zulu + 3])
  expect(organizeHeadings(editor, 'alphabetical', true)).toBe(true)
  const [first, second] = headingSectionsFromLevel(editor.state, 1)
  expect(editor.state.doc.nodeAt(first)?.textContent).toBe('Alfa')
  expect(positions()).toEqual([second])
  expect(editor.commands.undo()).toBe(true)
  expect(positions()).toEqual([zulu + 3])
})

it('desativa a interação e mostra todo o conteúdo; ao reativar, reaplica os ramos nas novas posições', () => {
  open('Prefixo\n\n# Pai\n\n## Interno\n\nConteúdo\n\n# Outro\n\nFim')
  const { view } = editor
  const [head, child] = headingSectionsFromLevel(editor.state, 1)
  restoreHeadingFolds(view, [head, child])
  expect(view.dom.querySelector('.heading-fold-hidden')).not.toBeNull()
  setHeadingFoldingEnabled(view, false)
  expect(view.dom.querySelector('.heading-fold-toggle, .heading-fold-hidden')).toBeNull()
  select(2)
  editor.commands.insertContent('123')
  const body = child + 3 + view.state.doc.nodeAt(child + 3)!.nodeSize + 1
  select(body)
  revealHeadingPosition(view, body)
  expect(positions()).toEqual([head + 3, child + 3])
  expect(view.dom.querySelector('.heading-fold-toggle, .heading-fold-hidden')).toBeNull()
  setHeadingFoldingEnabled(view, true)
  expect(positions()).toEqual([head + 3, child + 3])
  expect(view.state.selection.$head.parent.textContent).toBe('Pai')
  expect(view.dom.querySelector('.heading-fold-toggle[aria-expanded=false]')).not.toBeNull()
  expect(view.dom.querySelector('.heading-fold-hidden')).not.toBeNull()
})

it('Delete volta a unir as linhas normalmente com o recolhimento desativado', () => {
  open('# Pai\n\nTexto')
  restoreHeadingFolds(editor.view, [0])
  setHeadingFoldingEnabled(editor.view, false)
  select(editor.state.doc.firstChild!.nodeSize - 1)
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
  expect(editor.state.doc.firstChild!.textContent).toBe('PaiTexto')
})

it('revela antes de apagar na borda e mantém o cursor visível ao criar um parágrafo no título recolhido', () => {
  open('# Pai\n\nTexto protegido\n\n# Irmão\n\nFim')
  const [head, next] = headingSectionsFromLevel(editor.state, 1)
  const original = editor.state.doc
  const key = (key: string) => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  select(headingEnd())
  restoreHeadingFolds(editor.view, [head])
  expect(key('Delete')).toBe(false)
  expect(positions()).toEqual([])
  select(next + 1)
  restoreHeadingFolds(editor.view, [head])
  expect(key('Backspace')).toBe(false)
  expect(positions()).toEqual([])
  expect(editor.state.doc).toBe(original)
  select(headingEnd())
  restoreHeadingFolds(editor.view, [head])
  expect(editor.commands.splitBlock()).toBe(true)
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  expect(positions()).toEqual([])

  function headingEnd() { return head + original.nodeAt(head)!.nodeSize - 1 }
})
