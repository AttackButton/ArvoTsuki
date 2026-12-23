import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { headingSectionsFromLevel, hiddenHeadingSections, readHeadingFoldEnds, readHeadingFolds,
  restoreHeadingFolds, revealHeadingPosition, setHeadingFolds } from '../src/editor/heading-fold'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor.destroy())
const gap = '<p></p>'
function open(...lines: string[]) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(lines.join('\n\n')),
    editorProps: { handleScrollToSelection: () => true } })
  setHeadingFolds(editor.view, 'all', true)
}
function enter(pos: number) {
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)))
  return !editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
}
const hidden = () => [...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(el => el.textContent)
const limits = () => readHeadingFoldEnds(editor.state)
const closed = () => readHeadingFolds(editor.state)

it('só separa os parágrafos vazios finais, inclusive com recuo e no fim da nota', () => {
  open('# Início', gap, 'Conteúdo', '<p data-indent="2"></p>', gap, '# Sem corpo', gap, gap, '# Fim', 'Último', gap)
  expect(hidden()).toEqual(['', 'Conteúdo', 'Último'])
  expect(headingSectionsFromLevel(editor.state, 1)).toHaveLength(2)
  expect(limits()).toBeUndefined()
})

it('respeita os limites locais de uma citação e mantém um marcador vazio no corpo', () => {
  open('> ## Citação\n>\n> Texto\n>\n> <p></p>', '# Lista', '1. ', gap)
  expect(closed()).toHaveLength(2)
  expect(editor.view.dom.querySelector('blockquote p:last-child')?.classList.contains('heading-fold-hidden')).toBe(false)
  expect(editor.view.dom.querySelector('ol.heading-fold-hidden')).not.toBeNull()
})

it('só incorpora subtítulo externo ao fechar o pai de novo e respeita o irmão seguinte', () => {
  open('# Pai', 'Conteúdo', gap, '# Irmão', 'Fim')
  const [{ end }] = hiddenHeadingSections(editor.state)
  const { schema, tr } = editor.state
  editor.view.dispatch(tr.insert(end, [schema.nodes.heading.create({ level: 2 }, schema.text('Novo')),
    schema.nodes.paragraph.create(null, schema.text('Adendo'))]))
  expect(hidden()).toEqual(['Conteúdo', 'Fim'])
  expect(limits()).toEqual({ 0: end })
  setHeadingFolds(editor.view, 'all', true)
  expect(hidden()).toEqual(['Conteúdo', 'Adendo', 'Fim'])
  expect(limits()).toEqual({ 0: end })
  revealHeadingPosition(editor.view, end + 1)
  expect(closed()).toHaveLength(3)
  setHeadingFolds(editor.view, 1, false)
  expect(limits()).toBeUndefined()
  setHeadingFolds(editor.view, 1, true)
  expect(hidden()).toEqual(['Conteúdo', 'Novo', 'Adendo', 'Fim'])
  expect(limits()).toBeUndefined()
})

it('rejeita limites salvos no meio do texto, no cabeçalho ou além do irmão', () => {
  open('# Um', 'Texto', '# Dois', 'Corpo')
  const [{ body, end }] = hiddenHeadingSections(editor.state)
  for (const invalid of [0, body, body + 2, end + 1, 99999]) {
    restoreHeadingFolds(editor.view, [0], { 0: invalid })
    expect(limits()).toBeUndefined()
    expect(hidden()).toEqual(['Texto'])
  }
})

it.each(['acima', 'abaixo'])('insere %s de um título no meio de uma mesma lista e desfaz sem perder os irmãos', where => {
  open('1. # Um\n2. Corpo\n3. # Dois\n4. Conteúdo\n5. # Três\n6. Final')
  const original = serializeMarkdown(editor.state.doc)
  const section = hiddenHeadingSections(editor.state)[1]
  expect(enter(where === 'acima' ? section.pos + 1 : section.caret)).toBe(true)
  expect(closed()).toHaveLength(3)
  expect(editor.state.selection.$head.parent.type.name).toBe('paragraph')
  expect(editor.state.selection.$head.depth).toBe(1)
  expect(editor.commands.undo()).toBe(true)
  expect(serializeMarkdown(editor.state.doc)).toBe(original)
  expect(closed()).toHaveLength(3)
})
