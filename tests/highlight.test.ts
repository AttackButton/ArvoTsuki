import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { HIGHLIGHTS } from '../src/shared/highlights'
import { applyContextHighlight, applyTextColor, textColorTarget } from '../src/editor/text-color'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'

const [yellow, green] = HIGHLIGHTS.map(entry => entry.color)
let editor: Editor
afterEach(() => editor?.destroy())

function mark(content: string, color = yellow) {
  return `<mark data-color="${color}">${content}</mark>`
}

function open(markdown: string) {
  editor = new Editor({
    extensions: [...editorExtensions(), EditorShortcuts], content: parseMarkdown(markdown),
    editorProps: { handleScrollToSelection: () => true },
  })
}

function expectContent(markdown: string) {
  expect(editor.getJSON()).toEqual(editor.schema.nodeFromJSON(parseMarkdown(markdown)).toJSON())
}

it('completa o último espaço sem marca-texto e conserva o negrito na seleção', () => {
  open(`<p>${mark('a<strong>bc</strong>')} d</p>`)
  editor.commands.setTextSelection({ from: 1, to: 5 })
  editor.commands.toggleHighlight({ color: yellow })
  expectContent(`<p>${mark('a<strong>bc</strong> ')}d</p>`)
})

it('desfaz e refaz a cor com a seleção inversa, sem estender o fundo à digitação', () => {
  open('<p>a<strong>bc</strong>d</p>')
  const original = editor.state.doc
  const selection = TextSelection.create(original, 4, 2)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  editor.commands.toggleHighlight({ color: yellow })
  for (let i = 0; i < 2; i++) {
    expect(editor.state.selection).toMatchObject({ anchor: 4, head: 4 })
    expect(editor.isActive('highlight')).toBe(false)
    expect(editor.isActive('bold')).toBe(true)
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.eq(original)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
    runEditorAction(editor, 'redo')
  }
  editor.commands.insertContent('!')
  expectContent('<p>a<strong>' + mark('bc') + '!</strong>d</p>')
})

it('mantém a seleção quando o texto não aceita marca-texto', () => {
  open('antes `abc`')
  editor.commands.setTextSelection({ from: 7, to: 10 })
  const { selection, doc } = editor.state
  editor.commands.toggleHighlight({ color: green })
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('o marca-texto ignora objetos isolados e só altera o texto formatável da seleção mista', () => {
  open('<p>a<img src="https://example.org/a.png"><code>b</code>c</p>')
  const before = editor.state.doc
  editor.commands.setNodeSelection(2)
  expect(editor.can().toggleHighlight()).toBe(false)
  expect(editor.commands.toggleHighlight()).toBe(false)
  expect(applyContextHighlight(editor, null)).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
  editor.commands.selectAll()
  expect(editor.can().toggleHighlight()).toBe(true)
  expect(editor.commands.toggleHighlight({ color: green })).toBe(true)
  for (const pos of [1, 4]) expect(editor.state.doc.nodeAt(pos)!.marks[0].attrs.color).toBe(green)
  for (const pos of [2, 3]) expect(editor.state.doc.nodeAt(pos)!.eq(before.nodeAt(pos)!)).toBe(true)
  expect(editor.commands.toggleHighlight({ color: green })).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('o menu completa o realce parcial da linha e reaplicar remove só o fundo', () => {
  open('<p><strong>abc</strong> d</p>')
  editor.commands.setTextSelection({ from: 1, to: 4 })
  applyTextColor(editor, '#ff1234')
  const before = editor.state.doc
  expect(applyContextHighlight(editor, yellow)).toBe(true)
  editor.commands.setTextSelection(2)
  expect(textColorTarget(editor, true, 'highlight')).toEqual({ scope: 'line', color: 'mixed' })
  expect(applyContextHighlight(editor, yellow)).toBe(true)
  expect(textColorTarget(editor, true, 'highlight')).toEqual({ scope: 'line', color: yellow })
  expect(applyContextHighlight(editor, yellow)).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(editor.state.selection.head).toBe(2)
})

it('o menu do marca-texto preserva as linhas escolhidas pelos marcadores e ignora o código', () => {
  open('a\n\nb\n\nc `d`')
  editor.view.dispatch(setPickedLines(editor.state.tr, [0, 6]))
  const original = editor.state.doc
  expect(applyContextHighlight(editor, green)).toBe(true)
  expectContent('<p>' + mark('a', green) + '</p>\n\nb\n\n<p>' + mark('c ', green) + '<code>d</code></p>')
  expect(pickedLinePositions(editor.state)).toEqual([0, 6])
  expect(applyContextHighlight(editor, null)).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('na linha vazia realça a próxima digitação, sem aceitar cores externas à paleta ou modo leitura', () => {
  open('')
  const original = editor.state.doc
  expect(applyContextHighlight(editor, '#123456')).toBe(false)
  expect(applyContextHighlight(editor, green)).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(textColorTarget(editor, true, 'highlight')).toEqual({ scope: 'typing', color: green })
  editor.commands.insertContent('Texto')
  editor.setEditable(false)
  expect(applyContextHighlight(editor, null)).toBe(false)
  expectContent('<p>' + mark('Texto', green) + '</p>')
})

it('substitui a cor entre parágrafos e a reaplicação remove somente a parte selecionada', () => {
  open(`<p>${mark('abc')}</p>\n\n<p>${mark('def')}</p>`)
  editor.commands.setTextSelection({ from: 2, to: 8 })
  editor.commands.toggleHighlight({ color: green })
  expectContent(`<p>${mark('a')}${mark('bc', green)}</p>\n\n<p>${mark('de', green)}${mark('f')}</p>`)
  expect(editor.state.selection).toMatchObject({ from: 8, to: 8 })
  editor.commands.setTextSelection({ from: 2, to: 8 })
  editor.commands.toggleHighlight({ color: green })
  expectContent(`<p>${mark('a')}bc</p>\n\n<p>de${mark('f')}</p>`)
})

it('considera todas as faixas intercaladas ao alternar a cor e preserva o intervalo entre elas', () => {
  open(`<p>${mark('AB')}${mark('CD', green)}${mark('E')}F</p>`)
  const original = editor.state.doc
  const spans = [{ from: 1, to: 3 }, { from: 5, to: 7 }]
  const selection = DisjointTextSelection.create(original, spans, spans[0].from, false)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  editor.commands.toggleHighlight({ color: yellow })
  expectContent(`<p>${mark('AB')}${mark('CD', green)}${mark('EF')}</p>`)
  expect(editor.state.selection.eq(selection)).toBe(true)
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(original)).toBe(true)
  runEditorAction(editor, 'redo')
  editor.commands.toggleHighlight({ color: yellow })
  expectContent(`<p>AB${mark('CD', green)}EF</p>`)
})
