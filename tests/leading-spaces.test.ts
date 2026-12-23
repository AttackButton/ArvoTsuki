import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { applyBlockLevel } from '../src/editor/headings'
import type { LeadingSpacePreferences } from '../src/editor/leading-spaces'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { ListEditing } from '../src/editor/lists'
import { pending } from '../src/editor/pending-list'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

const enabled = { preventHeadingLeadingSpaces: true, preventBulletLeadingSpaces: true, preventNumberLeadingSpaces: true }
let editor: Editor
function open(markdown: string, prefs: LeadingSpacePreferences = enabled) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing.configure({ leadingSpacePreferences: () => prefs }), EditorShortcuts],
    content: parseMarkdown(markdown),
  })
  return editor.view
}
afterEach(() => editor.destroy())

function blocks() {
  const result: { pos: number; text: string }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) result.push({ pos, text: node.textContent })
  })
  return result
}
const texts = () => blocks().map(block => block.text)
function caret(index: number, offset = 0) {
  const { tr, doc } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, blocks()[index].pos + 1 + offset)))
}
function type(text: string) {
  const { view } = editor
  const { from, to } = view.state.selection
  const insert = () => view.state.tr.insertText(text, from, to)
  if (!view.someProp('handleTextInput', fn => fn(view, from, to, text, insert))) view.dispatch(insert())
}

it('reconstruir uma lista preserva irmãos, subitens e títulos intocados com espaços antigos', () => {
  const view = open('<ol start="5"><li><p>  Primeiro</p></li><li><p>  Converter</p>' +
    '<ul><li><p>  Filho</p></li></ul></li><li><h2>  Último</h2></li></ol>')
  const original = view.state.doc
  caret(1, 4)
  expect(runEditorAction(editor, 'bulletList')).toBe(true)
  expect(texts()).toEqual(['  Primeiro', 'Converter', '  Filho', '  Último'])
  expect(view.state.selection.$head.parentOffset).toBe(2)
  const serialized = serializeMarkdown(view.state.doc)
  expect(parseMarkdown(serialized)).toEqual(view.state.doc.toJSON())
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(view.state.doc.eq(original)).toBe(true)
  expect(view.state.selection.$head.parentOffset).toBe(4)
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(serializeMarkdown(view.state.doc)).toBe(serialized)
})

it('a conversão de linhas distantes conserva a seleção e os espaços no título entre elas', () => {
  const view = open('<p>  A</p>\n\n<h2>  B</h2>\n\n<p>  C</p>')
  const rows = blocks()
  view.dispatch(setPickedLines(view.state.tr, [rows[0].pos, rows[2].pos]))
  applyBlockLevel(editor, 2)
  expect(texts()).toEqual(['A', '  B', 'C'])
  expect(pickedLinePositions(view.state)).toEqual([0, blocks()[2].pos])
  expect(editor.commands.undo()).toBe(true)
  expect(texts()).toEqual(['  A', '  B', '  C'])
})

it('preserva tabulação, quebra interna e formatação mesmo se os espaços cruzarem marcas', () => {
  const view = open('<h2> <strong>\u00a0 Texto</strong>  final<br>  Nova linha</h2>\n\n<h2>\t  Outro</h2>')
  caret(0, 5)
  type('!')
  expect(texts()[0]).toBe('Te!xto  final  Nova linha')
  expect(view.state.doc.firstChild!.firstChild!.marks[0].type.name).toBe('bold')
  caret(1, 3)
  type('!')
  expect(texts()[1]).toBe('\t  !Outro')
})

it('o segundo parágrafo de um item, o texto comum e as caixas de tarefa avulsas não têm marcador protegido', () => {
  open('<ul><li><p>Item</p><p>Outro</p></li></ul>\n\nNormal\n\n- [ ] Tarefa')
  for (const index of [0, 1, 2, 3]) {
    caret(index)
    type('  ')
  }
  expect(texts()).toEqual(['Item', '  Outro', '  Normal', '  Tarefa'])
})

it('reativar a opção não altera texto, trocar o recuo e desfazer também preservam a escrita anterior', () => {
  const prefs = { ...enabled, preventHeadingLeadingSpaces: false }
  const view = open('## Texto', prefs)
  type('  ')
  prefs.preventHeadingLeadingSpaces = true
  caret(0, 3)
  view.dispatch(view.state.tr.setNodeAttribute(0, 'indent', 2))
  expect(texts()).toEqual(['  Texto'])
  type('!')
  expect(texts()).toEqual(['T!exto'])
  editor.commands.undo()
  expect(texts()).toEqual(['  Texto'])
  prefs.preventHeadingLeadingSpaces = false
  caret(0)
  type(' ')
  expect(texts()).toEqual(['   Texto'])
})

it.each([true, false])('a sugestão de numeração criada por Enter respeita a opção %s', active => {
  const view = open('5. Plano', { ...enabled, preventNumberLeadingSpaces: active })
  caret(0, 5)
  view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  expect(pending.getState(view.state)?.marker).toBe('6.')
  type('  ')
  type('Fim')
  expect(texts()).toEqual(['Plano', active ? 'Fim' : '  Fim'])
  expect(view.state.doc.firstChild!.childCount).toBe(2)
})
