import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { mathDraft, saveMath, formatMath } from '../src/editor/math-commands'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { renderMath } from '../src/editor/math-render'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor?.destroy())

it('divide o parágrafo na seleção, mantém as marcas e aceita converter o bloco em fórmula na linha', () => {
  editor = new Editor({ extensions: editorExtensions(), content: '<p><strong>A</strong>x<em>B</em></p>' })
  editor.commands.setTextSelection({ from: 2, to: 3 })
  const draft = mathDraft(editor.state)!
  expect(draft.tex).toBe('x')
  saveMath(editor, draft, 'x^2', true, '{}')
  const { doc, selection } = editor.state
  expect(doc.childCount).toBe(3)
  expect(doc.child(0).firstChild!.marks[0].type.name).toBe('bold')
  expect(doc.child(2).firstChild!.marks[0].type.name).toBe('italic')
  expect(selection.$from.parent.textContent).toBe('B')
  expect(selection.$from.parentOffset).toBe(0)
  const block = mathDraft(editor.state, doc.child(0).nodeSize)!
  expect(block).toMatchObject({ tex: 'x^2', graph: '{}', editing: true, block: true })
  saveMath(editor, block, 'x^3', false, null)
  const inline = editor.state.doc.child(1).firstChild!
  expect(inline.type.name).toBe('inlineMath')
  expect(inline.attrs).toMatchObject({ tex: 'x^3', graph: null })
  expect(editor.state.selection.$from.nodeBefore).toBe(inline)
})

it('recusa um rascunho desatualizado ou uma nota protegida sem alterar o conteúdo', () => {
  editor = new Editor({ extensions: editorExtensions(), content: '<p>Texto</p>' })
  const old = mathDraft(editor.state)!
  editor.commands.insertContent('Outro ')
  const current = mathDraft(editor.state)!
  expect(() => saveMath(editor, old, 'x', false, null)).toThrow()
  editor.setEditable(false, false)
  expect(() => saveMath(editor, current, 'x', false, null)).toThrow()
  expect(editor.state.doc).toBe(current.doc)
})

it.each(['**$x$**', 'A **$x$**', '**$x$** B', 'A **$x$** B'])('recompõe o parágrafo %s com as marcas e o cursor após a fórmula', text => {
  editor = new Editor({ extensions: editorExtensions(), content: parseDocument(text).toJSON() })
  const original = editor.state.doc
  const from = text.indexOf('**') + 1
  saveMath(editor, mathDraft(editor.state, from)!, 'x', true, null)
  const block = from > 1 ? editor.state.doc.child(0).nodeSize : 0
  const resized = formatMath(editor, mathDraft(editor.state, block)!, { size: 150, align: 'right' })
  expect(serializeMarkdown(editor.state.doc)).toContain('math-size=150')
  const reset = formatMath(editor, resized, { size: 100, align: null })
  saveMath(editor, reset, 'x', false, null)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.state.selection.from).toBe(from + 1)
})

it('mantém parágrafos modificados separados e rejeita tamanhos inválidos e desatualizados', () => {
  editor = new Editor({ extensions: editorExtensions(), content: parseDocument('A $x$ B').toJSON() })
  saveMath(editor, mathDraft(editor.state, 3)!, 'x', true, null)
  const block = editor.state.doc.child(0).nodeSize
  const draft = mathDraft(editor.state, block)!
  for (const size of [0, 49, 300.2, 110.5, 401, NaN]) expect(() => formatMath(editor, draft, { size })).toThrow()
  editor.commands.insertContent('Outro')
  expect(() => formatMath(editor, draft, { size: 120 })).toThrow()
  saveMath(editor, mathDraft(editor.state, block)!, 'x', false, null)
  expect(editor.state.doc.childCount).toBe(3)
  expect(editor.state.doc.lastChild!.textContent).toBe('Outro B')
  expect(() => formatMath(editor, mathDraft(editor.state, block + 1)!, { size: 120 })).toThrow()
})

it('renderiza MathML local, isola macros e impede links ou imagens externas pelo TeX', () => {
  const host = document.createElement('span')
  expect(renderMath(host, '\\gdef\\teste{a}\\teste', false)).toBe(true)
  expect(host.querySelector('math')).toBeTruthy()
  expect(renderMath(host, '\\teste', false)).toBe(false)
  expect(host.textContent).toBe('\\teste')
  for (const tex of ['\\href{https://example.org}{x}', '\\includegraphics{https://example.org/a.png}']) {
    renderMath(host, tex, true)
    expect(host.querySelector('a, img, [href], [src]')).toBeNull()
  }
})
