import { Editor } from '@tiptap/core'
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { setPickedLines } from '../src/editor/line-selection'
import { foldedCut, ListEditing } from '../src/editor/lists'
import { contextClipboardContent } from '../src/editor/outline-clipboard'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => editor.destroy())

function open(markdown: string, ...labels: string[]) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown(markdown),
    editorProps: { handleScrollToSelection: () => true },
  })
  const { view } = editor
  for (const label of labels) {
    const toggle = [...view.dom.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')]
      .find(button => button.title.endsWith(': ' + label))
    expect(toggle, label).toBeDefined()
    toggle!.click()
  }
  return view
}

function at(text: string) {
  let start = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) start = pos + 1
  })
  expect(start, text).toBeGreaterThan(0)
  return start
}

function type(text: string) {
  const event = new InputEvent('beforeinput', {
    inputType: 'insertText', data: text, bubbles: true, cancelable: true,
  })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

const passage = ['Plano', 'Detalhe'].map(s =>
  '<p data-fold-group="c1a2cd97-2d7a-408b-9f0c-33d7b40f0451">' + s + '</p>').join('\n\n')

it.each(['- Plano\n  - Detalhe', '8. ## Plano\n   - Detalhe', '## Plano\n\nDetalhe', passage])(
  'copiar a primeira linha inteira inclui o ramo, sem levar o próximo título de %s', source => {
    const view = open(source + '\n\n# Fora\n\nÚltima', 'Plano', 'Fora')
    const { doc } = view.state
    const closed = readHeadingFolds(view.state)
    const start = at('Plano')
    for (const end of [start, start + 5, at('Detalhe') + 2, at('Fora')]) {
      for (const [a, b] of [[start, end], [end, start]]) {
        const selection = TextSelection.create(doc, a, b)
        const { text, html } = contextClipboardContent(view, selection)
        expect(text).toMatch(/Plano[\s\S]+Detalhe$/)
        expect(html).not.toContain('<h1')
        if (source.startsWith('8.')) expect(text).toMatch(/^8\. Plano/)
      }
    }
    expect(contextClipboardContent(view, TextSelection.create(doc, start + 5, start + 2)).text).toBe('ano')
    expect(readHeadingFolds(view.state)).toEqual(closed)
    expect(view.state.doc).toBe(doc)
  })

it('cópia de linhas avulsas e intervalos separados inclui o ramo fechado uma única vez', () => {
  const view = open('## Plano\n\n### Meio\n\nDetalhe\n\n## Fora\n\nOutra', 'Meio', 'Plano')
  const { doc } = view.state
  const start = at('Plano'), end = at('Outra')
  view.dispatch(setPickedLines(view.state.tr, [start - 1, end - 1]))
  expect(contextClipboardContent(view).text.split(/\n+/)).toEqual(['Plano', 'Meio', 'Detalhe', 'Outra'])
  const selection = DisjointTextSelection.create(doc, [
    { from: start, to: start + 5 }, { from: at('Meio'), to: at('Meio') + 4 }, { from: end, to: end + 3 },
  ], start, false)
  expect(contextClipboardContent(view, selection).text.split(/\n+/)).toEqual(['Plano', 'Meio', 'Detalhe', 'Out'])
  expect(readHeadingFolds(view.state)).toHaveLength(2)
})

it.each(['- Plano\n  - Detalhe', '8. ## Plano\n   - Detalhe', '## Plano\n\nDetalhe', passage])(
  'recortar a primeira linha fechada prepara uma remoção completa sem abrir %s', source => {
    const view = open('Antes\n\n' + source + '\n\n# Fora\n\nÚltima', 'Plano', 'Fora')
    const { doc } = view.state
    const start = at('Plano')
    const closed = readHeadingFolds(view.state)
    for (const end of [start + 5, at('Detalhe') + 7, at('Fora')]) {
      for (const [a, b] of [[start, end], [end, start]]) {
        const selection = TextSelection.create(doc, a, b)
        view.dispatch(view.state.tr.setSelection(selection))
        const cut = foldedCut(editor)!
        expect(cut.doc.content.content.map(node => node.textContent)).toEqual(['Antes', 'Fora', 'Última'])
        expect(cut.selection.empty).toBe(true)
        expect(view.state.selection.eq(selection)).toBe(true)
        expect(readHeadingFolds(view.state)).toEqual(closed)
        expect(view.state.doc).toBe(doc)
      }
    }
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, start + 5, start + 2)))
    expect(foldedCut(editor)).toBeUndefined()
  })

it('o recorte inclui cada seção marcada uma vez e mantém as linhas entre as seleções', () => {
  const view = open('## Plano\n\n### Meio\n\nDetalhe\n\n## Fora\n\nOutra\n\n## Fim\n\nTrecho',
    'Meio', 'Plano', 'Fim')
  const { doc } = view.state
  const start = at('Plano'), end = at('Fim')
  view.dispatch(setPickedLines(view.state.tr, [start - 1, at('Outra') - 1, end - 1]))
  const picks = foldedCut(editor)!
  expect(picks.doc.content.content.map(node => node.textContent)).toEqual(['Fora'])
  const ranges = DisjointTextSelection.create(doc, [
    { from: start, to: start + 5 }, { from: at('Outra'), to: at('Outra') + 3 }, { from: end, to: end + 3 },
  ], start, false)
  view.dispatch(view.state.tr.setSelection(ranges))
  expect(foldedCut(editor)!.doc.content.content.map(node => node.textContent)).toEqual(['Fora', 'ra'])
  expect(view.state.doc).toBe(doc)
  expect(readHeadingFolds(view.state)).toHaveLength(3)
})

it('uma tentativa de recortar sem área de transferência mantém a seção intacta e fechada', () => {
  const view = open('## Plano\n\nDetalhe\n\n## Fora', 'Plano')
  const { doc } = view.state
  const start = at('Plano')
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, start, start + 5)))
  expect(view.dom.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))).toBe(false)
  const event = new InputEvent('beforeinput', { inputType: 'deleteByCut', bubbles: true, cancelable: true })
  expect(view.dom.dispatchEvent(event)).toBe(false)
  expect(view.state.doc).toBe(doc)
  expect(readHeadingFolds(view.state)).toEqual([start - 1])
})

it.each([
  '## Plano\n\n### Parte\n\nTexto',
  '1. ## Plano\n   - ### Parte\n     - Texto',
  '1. ## Plano\n\n### Parte\n\n> Texto',
  '1. ## Plano\n   ### Parte\n   > Texto',
  '1. ## Plano\n   ### Parte\n   ---',
  '## Plano\n\n### Parte\n\n---',
  '1. ## Plano\n\n### Parte\n\n| A | B |\n|---|---|\n| C | D |',
])('o evento de recorte mantém os vizinhos e restaura os dois títulos ao desfazer em %s', source => {
  const view = open('Antes\n\n' + source + '\n\n## Fora\n\nÚltima', 'Parte', 'Plano', 'Fora')
  const { doc } = view.state
  const closed = readHeadingFolds(view.state)
  const start = at('Plano')
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, start + 5, start)))
  const cut = new Event('cut', { bubbles: true, cancelable: true })
  const data = new Map<string, string>()
  Object.defineProperty(cut, 'clipboardData', { value: { setData: (key: string, value: string) => data.set(key, value) } })
  expect(view.dom.dispatchEvent(cut)).toBe(false)
  expect(data.get('text/html')).toContain('Parte')
  expect(data.get('text/html')).not.toContain('Fora')
  const remaining = view.state.doc
  expect(remaining.content.content.map(node => node.textContent)).toEqual(['Antes', 'Fora', 'Última'])
  expect(readHeadingFolds(view.state)).toEqual([at('Fora') - 1])
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(doc)).toBe(true)
  expect(readHeadingFolds(view.state)).toEqual(closed)
  expect(editor.commands.redo()).toBe(true)
  expect(view.state.doc.eq(remaining)).toBe(true)
  expect(readHeadingFolds(view.state)).toEqual([at('Fora') - 1])
})

it.each([
  ['1. Antes\n2. ## Plano\n   > Texto\n\nDetalhe', []],
  ['1. Antes\n2. ## Plano\n   ### Parte\n   > Texto', []],
  ['1. Antes\n2. ## Plano\n   ### Parte\n   > Texto\n3. ## Fora', ['Fora']],
  ['1. Antes\n2. ## Plano\n   ### Parte\n   > Texto\n3. ## Fora\n   > Após', ['Fora', 'Após']],
] as const)('recortar um título numerado com citação não deixa um marcador vazio em %s', (source, retained) => {
  const view = open(source + '\n\n# Fim', 'Plano')
  const start = at('Plano')
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, start + 5)))
  const cut = foldedCut(editor)!
  const labels: string[] = []
  cut.doc.descendants(node => { if (node.isTextblock) labels.push(node.textContent) })
  expect(labels).toEqual(['Antes', ...retained, 'Fim'])
})

it.each(['<h3></h3>', '<ol><li><p></p></li></ol>'])('um recorte inclui o bloco vazio interno %s', tail => {
  const view = open('## Plano\n\nTexto\n\n' + tail + '\n\n## Fora\n\nÚltima', 'Plano')
  const start = at('Plano')
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, start + 5)))
  const cut = foldedCut(editor)!
  expect(cut.doc.content.content.map(node => node.textContent)).toEqual(['Fora', 'Última'])
  const { html } = contextClipboardContent(view)
  expect(html).toContain(tail.startsWith('<h') ? '<h3' : '<li')
  expect(html).not.toContain('Fora')
})

it('copiar o título inclui o último objeto fechado e preserva o título vizinho', () => {
  const view = open('## Plano\n\nDetalhe\n\n---\n\n## Fora', 'Plano')
  const start = at('Plano')
  const { html } = contextClipboardContent(view, TextSelection.create(view.state.doc, start + 5, start))
  expect(html).toContain('<hr')
  expect(html).not.toContain('Fora')
})

it.each(['- Plano\n  - Detalhe', '8. ## Plano\n   - Detalhe', '## Plano\n\nDetalhe', passage])(
  'digitação e colagem sobre seleção invertida preservam o trecho fechado em %s', source => {
    const view = open(source + '\n\n# Fora\n\nÚltima', 'Plano', 'Fora')
    const { doc } = view.state
    const selection = TextSelection.create(doc, at('Detalhe') + 7, at('Plano'))
    view.dispatch(view.state.tr.setSelection(selection))
    const closed = readHeadingFolds(view.state)
    expect(closed).toHaveLength(2)
    expect(contextClipboardContent(view).text).toContain('Detalhe')
    expect(readHeadingFolds(view.state)).toEqual(closed)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    expect(view.dom.dispatchEvent(paste)).toBe(false)
    expect(view.state.doc).toBe(doc)
    expect(view.state.selection.eq(selection)).toBe(true)
    expect(readHeadingFolds(view.state)).toEqual(closed.slice(1))
    editor.commands.setTextSelection(at('Plano'))
    restoreHeadingFolds(view, closed)
    view.dispatch(view.state.tr.setSelection(selection))
    expect(type('Ação ')).toBe(true)
    expect(view.state.doc.textContent).toBe('Ação PlanoDetalheForaÚltima')
    expect(view.state.selection.head).toBe(at('Ação Plano') + 5)
    expect(readHeadingFolds(view.state)).toEqual([at('Fora') - 1])
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(view.state.doc))).eq(view.state.doc)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(view.state.doc.eq(doc)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(view.state.doc.textContent).toBe('Ação PlanoDetalheForaÚltima')
  },
)

it('Ctrl+T em título vazio seleciona o bloco, a seção fechada e só depois a nota', () => {
  const view = open('Antes\n\n<h2></h2>\n\nCorpo\n\n## Fim\n\nFora')
  const pos = at('')
  editor.commands.setTextSelection(pos)
  restoreHeadingFolds(view, [pos - 1])
  const expand = () => runEditorAction(editor, 'expandSelection')
  expand()
  expect(view.state.selection).toBeInstanceOf(NodeSelection)
  expand()
  expect(view.state.selection.from).toBe(pos)
  expect(view.state.selection.to).toBe(at('Corpo') + 5)
  expect(readHeadingFolds(view.state)).toEqual([pos - 1])
  expand()
  expect(view.state.selection).toBeInstanceOf(AllSelection)
})

it('uma composição começa antes da seleção, inclusive ao selecionar a nota inteira', () => {
  const view = open('## Plano\n\nTexto\n\n## Fim\n\nFora', 'Plano', 'Fim')
  const original = view.state.doc
  view.dispatch(view.state.tr.setSelection(new AllSelection(original)))
  expect(readHeadingFolds(view.state)).toHaveLength(2)
  view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  expect(view.state.doc).toBe(original)
  expect(view.state.selection.empty).toBe(true)
  expect(view.state.selection.head).toBe(at('Plano'))
  expect(readHeadingFolds(view.state)).toEqual([])
  view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
})
