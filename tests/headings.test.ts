import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { applyBlockLevel, blockLevels, selectedBlockLevel } from '../src/editor/headings'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { ListEditing } from '../src/editor/lists'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
function open(source: string) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown(source),
  })
}
function select(a: number, b = a) {
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, a, b)))
}
afterEach(() => editor?.destroy())

describe('prefixo de título com Backspace', () => {
  function key(key: string, flags: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...flags })
    editor.view.dom.dispatchEvent(event)
    return event.defaultPrevented
  }
  const prefix = () => editor.view.dom.querySelector('[data-heading-prefix]')?.getAttribute('data-heading-prefix')

  it('o título na continuação de um item revela os # sem remover o bullet da linha anterior', () => {
    open('<ul><li><p>Pai</p><h2>Plano</h2></li></ul>')
    let start = 0
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') start = pos + 1 })
    select(start)
    const original = editor.state.doc
    expect(key('Backspace')).toBe(true)
    expect(prefix()).toBe('##')
    expect(editor.state.doc).toBe(original)
    key('#')
    key(' ')
    expect(editor.view.dom.querySelector('ul > li > h3')?.textContent).toBe('Plano')
    expect(editor.view.dom.querySelector('ul > li > p')?.textContent).toBe('Pai')
  })

  it('não inicia durante repetição, composição, leitura ou no meio de um título', () => {
    open('## Plano')
    select(1)
    const original = editor.state.doc
    expect(key('Backspace', { repeat: true })).toBe(true)
    key('Backspace', { isComposing: true })
    expect(prefix()).toBeUndefined()
    editor.setEditable(false)
    key('Backspace')
    expect(prefix()).toBeUndefined()
    editor.setEditable(true)
    select(3)
    key('Backspace')
    expect(prefix()).toBeUndefined()
    expect(editor.state.doc).toBe(original)
  })

  it('mudar o cursor ou confirmar o mesmo nível não grava o rascunho nem consome o histórico', () => {
    open('## Plano\n\nTexto')
    select(1)
    const original = editor.state.doc
    key('Backspace')
    key('#', { shiftKey: true })
    expect(prefix()).toBe('###')
    expect(serializeMarkdown(editor.state.doc).trim()).toBe('## Plano\n\nTexto')
    select(2)
    expect(prefix()).toBeUndefined()
    select(1)
    key('Backspace')
    key(' ')
    expect(prefix()).toBeUndefined()
    expect(editor.state.doc).toBe(original)
    expect(editor.can().undo()).toBe(false)
  })

  it('limita a edição à célula atual e não deixa a prévia escapar para o texto', () => {
    open('<table><tr><td><h2>Plano</h2></td><td><p>Vizinha</p></td></tr></table>')
    let start = 0
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') start = pos + 1 })
    select(start)
    key('Backspace')
    key('Backspace')
    key(' ')
    expect(editor.state.selection.from).toBe(start)
    expect(editor.view.dom.querySelector('td h1')?.textContent).toBe('Plano')
    key('Backspace')
    editor.commands.insertContent('Meu ')
    expect(prefix()).toBeUndefined()
    expect(editor.view.dom.querySelector('td h1')?.textContent).toBe('Meu Plano')
    expect(editor.view.dom.querySelector('td + td p')?.textContent).toBe('Vizinha')
  })
})

describe('títulos por linhas lógicas', () => {
  it('restaura as linhas avulsas em voltas repetidas e mantém o histórico da edição seguinte independente', () => {
    open('Alfa\n\nBeta\n\nGama')
    const original = editor.state.doc
    const picks = [0, original.child(0).nodeSize + original.child(1).nodeSize]
    editor.view.dispatch(setPickedLines(editor.state.tr, picks))
    applyBlockLevel(editor, 2)
    for (let i = 0; i < 2; i++) {
      runEditorAction(editor, 'undo')
      expect(editor.state.doc.eq(original)).toBe(true)
      expect(pickedLinePositions(editor.state)).toEqual(picks)
      runEditorAction(editor, 'redo')
      expect(pickedLinePositions(editor.state)).toEqual(picks)
      expect(editor.state.doc.child(0).attrs.level).toBe(2)
      expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    }
    select(original.child(0).nodeSize + 2)
    editor.commands.insertContent('x')
    expect(pickedLinePositions(editor.state)).toEqual([])
    runEditorAction(editor, 'undo')
    expect(editor.state.doc.child(1).textContent).toBe('Beta')
    expect(pickedLinePositions(editor.state)).toEqual([])
    runEditorAction(editor, 'redo')
    expect(pickedLinePositions(editor.state)).toEqual([])
  })
  it('preserva seleção invertida, recuo, alinhamento e marcas em listas e parágrafos', () => {
    open('<ul><li><p data-indent="2" style="text-align:right"><strong>Primeiro</strong></p></li><li><p>Segundo</p></li></ul>\n\nTerceiro')
    const before = editor.state.doc
    const a = before.content.size - 3
    const b = 5
    select(a, b)
    expect(selectedBlockLevel(editor.state)).toBe(0)
    expect(applyBlockLevel(editor, 3)).toBe(true)
    expect(selectedBlockLevel(editor.state)).toBe(3)
    expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([a, b])
    const list = editor.state.doc.firstChild!
    expect(list.type.name).toBe('bulletList')
    const first = list.firstChild!.firstChild!
    expect(first.attrs).toMatchObject({ level: 3, indent: 2, textAlign: 'right' })
    expect(first.firstChild!.marks.map(m => m.type.name)).toEqual(['bold'])
    expect(list.lastChild!.firstChild!.attrs.level).toBe(3)
    expect(editor.state.doc.lastChild!.attrs.level).toBe(3)
    const markdown = serializeMarkdown(editor.state.doc)
    expect(editor.schema.nodeFromJSON(parseMarkdown(markdown)).eq(editor.state.doc)).toBe(true)
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(runEditorAction(editor, 'redo')).toBe(true)
    expect([editor.state.selection.anchor, editor.state.selection.head]).toEqual([a, b])
  })
  it('converte somente as linhas atingidas, inclusive as vazias entre as extremidades', () => {
    open('Alfa\n\n<p></p>\n\nGama')
    // End at offset zero of Gama. Alfa and the blank paragraph are covered.
    select(2, 9)
    applyBlockLevel(editor, 2)
    expect(editor.getJSON().content?.map(node => node.type)).toEqual(['heading', 'heading', 'paragraph'])
    select(10)
    expect(selectedBlockLevel(editor.state)).toBe(0)
    for (const level of blockLevels) {
      applyBlockLevel(editor, level)
      expect(selectedBlockLevel(editor.state)).toBe(level)
      expect(editor.state.selection.anchor).toBe(10)
    }
  })
  it('deixa código e blocos de fonte intactos em uma seleção mista', () => {
    open('## Alfa\n\n```js\nconst a = 1\n```\n\n<details><summary>Alfa</summary>Detalhes</details>\n\nBeta')
    const before = editor.state.doc
    expect(before.child(2).type.name).toBe('rawMarkdown')
    editor.commands.selectAll()
    expect(selectedBlockLevel(editor.state)).toBe('mixed')
    applyBlockLevel(editor, 1)
    expect(editor.state.doc.child(1).eq(before.child(1))).toBe(true)
    expect(editor.state.doc.child(2).eq(before.child(2))).toBe(true)
    expect(editor.state.doc.firstChild!.attrs.level).toBe(1)
    expect(editor.state.doc.lastChild!.attrs.level).toBe(1)
  })
  it('reaplica o mesmo nível sem criar uma entrada redundante no histórico', () => {
    open('Alfa\n\nBeta')
    select(3)
    const before = editor.state.doc
    applyBlockLevel(editor, 1)
    const edited = editor.state.doc
    applyBlockLevel(editor, 1)
    expect(editor.state.doc).toBe(edited)
    expect(runEditorAction(editor, 'undo')).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  })
})
