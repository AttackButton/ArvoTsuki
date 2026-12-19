import { Editor, type Content } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { editorExtensions } from '../src/editor/schema'
import { applyTextColor, textColorTarget } from '../src/editor/text-color'

let editor: Editor
afterEach(() => editor?.destroy())
function open(content: Content) {
  editor = new Editor({ extensions: editorExtensions(), content })
  return editor.state.doc
}

const color = '#ae3467'
function styleAt(pos: number) {
  return editor.schema.marks.textStyle.isInSet(editor.state.doc.nodeAt(pos)!.marks)?.attrs
}

describe('cor do texto', () => {
  it('consulta a linha do clique ou as marcas da digitação sem editar a nota', () => {
    const doc = open('<p>abc<span style="color: #345">de</span><br>f</p>')
    editor.commands.setTextSelection(5)
    expect(textColorTarget(editor)).toEqual({ scope: 'typing', color: '#334455' })
    expect(textColorTarget(editor, true)).toEqual({ scope: 'line', color: 'mixed' })
    editor.commands.setTextSelection(8)
    expect(textColorTarget(editor, true)).toEqual({ scope: 'line', color: null })
    expect(editor.state.doc).toBe(doc)
  })

  it('indica cores mistas na seleção, sem contar a formatação dos trechos fora dela', () => {
    open('<p><span style="color: #345">a</span>b<span style="color: #abc">c</span></p>')
    const selection = DisjointTextSelection.create(editor.state.doc, [{ from: 1, to: 2 }, { from: 3, to: 4 }], 4, true)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    expect(textColorTarget(editor, true)).toEqual({ scope: 'selection', color: 'mixed' })
    applyTextColor(editor, color)
    expect(textColorTarget(editor)).toEqual({ scope: 'selection', color })
    applyTextColor(editor, null)
    expect(textColorTarget(editor)).toEqual({ scope: 'selection', color: null })
  })

  it('mantém fontes e marcas distintas por trecho ao aplicar e retirar a cor em vários parágrafos', () => {
    const doc = open('<p>a<strong><span style="font-family: Georgia">bc</span></strong></p>' +
      '<p><span style="font-size: 18pt">de</span>fg</p>')
    const selection = TextSelection.create(doc, 9, 2)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    expect(applyTextColor(editor, color, true)).toBe(true)
    expect(styleAt(1)).toBeUndefined()
    expect(styleAt(2)).toMatchObject({ color, fontFamily: 'Georgia', fontSize: null })
    expect(styleAt(6)).toMatchObject({ color, fontFamily: null, fontSize: '18pt' })
    expect(styleAt(8)?.color).toBe(color)
    expect(styleAt(9)).toBeUndefined()
    expect(editor.state.selection.eq(selection)).toBe(true)
    const colored = editor.state.doc
    expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(colored))).eq(colored)).toBe(true)
    expect(applyTextColor(editor, null)).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(colored)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(doc)).toBe(true)
    editor.commands.redo()
    expect(editor.state.doc.eq(colored)).toBe(true)
  })

  it('respeita as palavras selecionadas separadamente e a direção da seleção', () => {
    const doc = open('<p>um e dois</p>')
    const selection = DisjointTextSelection.create(doc, [{ from: 1, to: 3 }, { from: 6, to: 10 }], 1, false)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    expect(applyTextColor(editor, color, true)).toBe(true)
    expect([1, 3, 6].map(pos => styleAt(pos)?.color)).toEqual([color, undefined, color])
    expect(editor.state.selection.eq(selection)).toBe(true)
    editor.commands.undo()
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(editor.state.selection.eq(selection)).toBe(true)
  })

  it('troca apenas a cor dos links e reconhece uma escolha repetida sem criar um passo de histórico', () => {
    const doc = open('<p><a href="https://example.org/"><span style="color: #345">abc</span></a></p>')
    editor.commands.setTextSelection({ from: 1, to: 4 })
    expect(applyTextColor(editor, color)).toBe(true)
    expect(applyTextColor(editor, color)).toBe(true)
    expect(styleAt(1)?.color).toBe(color)
    expect(editor.getAttributes('link').href).toBe('https://example.org/')
    editor.commands.undo()
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

  it('mantém as linhas escolhidas com Ctrl e permite desfazer todas de uma vez', () => {
    const doc = open('<p>a</p><p>b</p><p>c</p>')
    editor.view.dispatch(setPickedLines(editor.state.tr, [6, 0]))
    expect(applyTextColor(editor, color)).toBe(true)
    expect(textColorTarget(editor, true)).toEqual({ scope: 'selection', color })
    expect([1, 4, 7].map(pos => styleAt(pos)?.color)).toEqual([color, undefined, color])
    expect(pickedLinePositions(editor.state)).toEqual([6, 0])
    editor.commands.undo()
    expect(editor.state.doc.eq(doc)).toBe(true)
    expect(pickedLinePositions(editor.state)).toEqual([6, 0])
  })

  it('no menu de contexto sem seleção, usa só a linha lógica entre quebras', () => {
    open(parseMarkdown('a\nbc  \nd'))
    editor.commands.setTextSelection(4)
    expect(applyTextColor(editor, color, true)).toBe(true)
    expect(textColorTarget(editor, true)).toEqual({ scope: 'line', color })
    expect([1, 2, 3, 4, 5, 6].map(pos => styleAt(pos)?.color))
      .toEqual([undefined, undefined, color, color, undefined, undefined])
    expect(editor.state.selection.head).toBe(4)
    expect(applyTextColor(editor, null, true)).toBe(true)
    expect(styleAt(3)).toBeUndefined()
  })

  it.each([false, true])('preserva as marcas para a próxima digitação (linha vazia no contexto = %s)', context => {
    const doc = open(context ? '<p></p>' : '<p>ab</p>')
    editor.commands.setTextSelection(context ? 1 : 2)
    editor.chain().setFontFamily('Arial').setBold().run()
    expect(applyTextColor(editor, color, context)).toBe(true)
    expect(textColorTarget(editor, context)).toEqual({ scope: 'typing', color })
    expect(editor.state.doc.eq(doc)).toBe(true)
    editor.commands.insertContent('x')
    expect(applyTextColor(editor, null)).toBe(true)
    editor.commands.insertContent('y')
    const pos = context ? 1 : 2
    expect(styleAt(pos)).toMatchObject({ fontFamily: 'Arial', color })
    expect(styleAt(pos + 1)).toMatchObject({ fontFamily: 'Arial', color: null })
    expect(editor.isActive('bold')).toBe(true)
  })

  it('ignora imagens e código mesmo quando a seleção inclui texto formatável', () => {
    const doc = open('<p>a<img src="https://example.org/a.png"><code>b</code></p><pre><code>c</code></pre>')
    editor.commands.setNodeSelection(2)
    expect(textColorTarget(editor, true)).toBeNull()
    expect(applyTextColor(editor, color, true)).toBe(false)
    editor.commands.setTextSelection(6)
    expect(textColorTarget(editor)).toBeNull()
    expect(textColorTarget(editor, true)).toBeNull()
    expect(applyTextColor(editor, color)).toBe(false)
    editor.commands.selectAll()
    expect(applyTextColor(editor, color)).toBe(true)
    expect(textColorTarget(editor)).toEqual({ scope: 'selection', color })
    expect(styleAt(1)?.color).toBe(color)
    for (const pos of [2, 3, 6]) expect(editor.state.doc.nodeAt(pos)!.eq(doc.nodeAt(pos)!)).toBe(true)
  })

  it('recusa cores inválidas e editores em modo de leitura', () => {
    const doc = open('<p>texto</p>')
    editor.commands.selectAll()
    expect(applyTextColor(editor, 'inválida')).toBe(false)
    editor.setEditable(false)
    expect(textColorTarget(editor)).toBeNull()
    expect(applyTextColor(editor, color)).toBe(false)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })
})
