import { Editor } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { applyBlockLevel, toggleTextBlocks } from '../src/editor/headings'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => { editor?.destroy(); document.body.replaceChildren() })

function open(markdown: string, chosen: [string, string][]) {
  editor = new Editor({
    content: parseMarkdown(markdown), extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    editorProps: { handleScrollToSelection: () => true },
  })
  const { doc, tr } = editor.state
  const spans = chosen.map(([line, term]) => {
    let from = -1
    doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === line) from = pos + 1 + line.indexOf(term)
    })
    expect(from).toBeGreaterThan(0)
    return { from, to: from + term.length }
  })
  editor.view.dispatch(tr.setSelection(DisjointTextSelection.create(doc, spans, spans.at(-1)!.from, false)))
}

function selectedText() {
  const { selection, doc } = editor.state
  expect(selection).toBeInstanceOf(DisjointTextSelection)
  return (selection as DisjointTextSelection).spans.map(s => doc.textBetween(s.from, s.to))
}

it('mantém palavras, espaços e extremidades inversas após marcas, títulos, listas e histórico', () => {
  open('Muito ABC agora\n\nIntacta\n\n- três  aqui', [['Muito ABC agora', 'ABC'], ['três  aqui', '  ']])
  runEditorAction(editor, 'bold')
  expect([...editor.view.dom.querySelectorAll('strong')].map(el => el.textContent)).toEqual(['ABC', '  '])
  expect(selectedText()).toEqual(['ABC', '  '])
  expect(editor.state.selection.anchor).toBeGreaterThan(editor.state.selection.head)
  editor.commands.setColor('#ff0000')
  applyBlockLevel(editor, 2)
  expect(editor.view.dom.querySelectorAll('h2')).toHaveLength(2)
  runEditorAction(editor, 'orderedList')
  const numbered = editor.state.doc
  expect([...editor.view.dom.querySelectorAll('ol > li > h2')].map(el => el.textContent)).toEqual(['Muito ABC agora', 'três  aqui'])
  expect(selectedText()).toEqual(['ABC', '  '])
  runEditorAction(editor, 'undo')
  expect(selectedText()).toEqual(['ABC', '  '])
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(numbered)).toBe(true)
  const selection = editor.state.selection
  expect(Selection.fromJSON(editor.state.doc, selection.toJSON()).eq(selection)).toBe(true)
  expect(selection.getBookmark().resolve(editor.state.doc).eq(selection)).toBe(true)
  expect(selection.content().content.textBetween(0, selection.content().content.size, '\n')).toBe('ABC\n  ')
})

it('move somente as linhas escolhidas e mantém os trechos para o comando seguinte', () => {
  open('Antes\n\nLinha Um\n\nCentro\n\nLinha Dois\n\nDepois', [['Linha Um', 'Um'], ['Linha Dois', 'oi']])
  const original = editor.state.doc
  runEditorAction(editor, 'indent')
  expect(editor.state.doc.content.content.map(node => node.attrs.indent)).toEqual([0, 1, 0, 1, 0])
  expect(selectedText()).toEqual(['Um', 'oi'])
  runEditorAction(editor, 'moveLineDown')
  expect(editor.state.doc.content.content.map(node => node.textContent)).toEqual(['Antes', 'Centro', 'Linha Um', 'Depois', 'Linha Dois'])
  expect(selectedText()).toEqual(['Um', 'oi'])
  runEditorAction(editor, 'moveLineUp')
  runEditorAction(editor, 'outdent')
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(selectedText()).toEqual(['Um', 'oi'])
})

it.each(['blockquote', 'codeBlock'] as const)('aplica e remove %s nas linhas intercaladas conservando as faixas', kind => {
  open('Uma frase\n\nIntacta\n\nOutra frase', [['Uma frase', 'ma'], ['Outra frase', 'Out']])
  toggleTextBlocks(editor, kind)
  expect(editor.state.doc.content.content.map(node => node.type.name)).toEqual([kind, 'paragraph', kind])
  expect(selectedText()).toEqual(['ma', 'Out'])
  toggleTextBlocks(editor, kind)
  expect(editor.state.doc.content.content.map(node => node.type.name)).toEqual(['paragraph', 'paragraph', 'paragraph'])
  expect(selectedText()).toEqual(['ma', 'Out'])
})
