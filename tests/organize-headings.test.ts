import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { canOrganizeHeadings, organizeHeadings } from '../src/editor/organize-headings'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({ content: parseMarkdown(markdown), extensions: editorExtensions(),
    editorProps: { handleScrollToSelection: () => true } })
}
afterEach(() => editor?.destroy())

function start(text: string) {
  let result = -1
  editor.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent === text) result = pos })
  expect(result, text).toBeGreaterThanOrEqual(0)
  return result
}
const blocks = () => editor.state.doc.content.content.map(node => node.textContent)

it('com o cursor no texto, corrige os níveis da nota toda e conserva seções, listas, marcas e cursor', () => {
  open('Prefácio\n\n### Tardio\n\n- [x] Fonte\n\n# Primeiro\n\n**Texto** principal\n\n## Subtítulo\n\nCorpo')
  editor.commands.setTextSelection(start('Texto principal') + 4)
  const original = editor.state
  expect(canOrganizeHeadings(original)).toBe(true)
  expect(organizeHeadings(editor, 'heading-level')).toBe(true)
  expect(blocks()).toEqual(['Prefácio', 'Primeiro', 'Texto principal', 'Subtítulo', 'Corpo', 'Tardio', 'Fonte'])
  expect(editor.state.selection.head).toBe(start('Texto principal') + 4)
  const sorted = editor.state.doc
  expect(serializeMarkdown(sorted)).toContain('**Texto**')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(sorted))).eq(sorted)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original.doc)).toBe(true)
  expect(editor.state.selection.eq(original.selection)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(sorted)).toBe(true)
})

it('com o cursor no pai organiza somente seu ramo, inclusive netos, conservando o conteúdo de cada título', () => {
  open('# Pai\n\nIntro\n\n#### Z\n\nTexto Z\n\n## X\n\n###### F\n\n### D\n\n# Outro\n\n##### Y\n\n## B')
  editor.commands.setTextSelection(start('Pai') + 2)
  organizeHeadings(editor, 'heading-level')
  expect(blocks()).toEqual(['Pai', 'Intro', 'X', 'D', 'F', 'Z', 'Texto Z', 'Outro', 'Y', 'B'])
  expect(editor.state.selection.head).toBe(start('Pai') + 2)
  organizeHeadings(editor, 'heading-level', true)
  expect(blocks().slice(-3)).toEqual(['Outro', 'B', 'Y'])
})

it('ordenação em títulos intercalados respeita os lugares dos demais ramos e restaura a escolha', () => {
  open('# Zulu\n\n## Descendente\n\n# Meio\n\nTrecho fixo\n\n# Alfa\n\nCorpo A')
  const positions = [start('Alfa'), start('Zulu')]
  editor.commands.setTextSelection(positions[0] + 2)
  editor.view.dispatch(setPickedLines(editor.state.tr, positions))
  expect(organizeHeadings(editor, 'alphabetical')).toBe(true)
  expect(blocks()).toEqual(['Alfa', 'Corpo A', 'Meio', 'Trecho fixo', 'Zulu', 'Descendente'])
  expect(pickedLinePositions(editor.state)).toEqual([start('Alfa'), start('Zulu')])
  expect(editor.state.selection.head).toBe(start('Alfa') + 2)
})

it('seleção encerrada no começo do título seguinte exclui esse título e inclui o corpo dos títulos movidos', () => {
  open('# Longe\n\n# Zulu\n\nTexto de Zulu\n\n# Alfa\n\nTexto de Alfa\n\n# Depois')
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, start('Zulu') + 2, start('Depois') + 1)))
  expect(organizeHeadings(editor, 'reverse')).toBe(true)
  expect(blocks()).toEqual(['Longe', 'Alfa', 'Texto de Alfa', 'Zulu', 'Texto de Zulu', 'Depois'])
})

it('uma hierarquia válida já está em ordem de nível e não ganha uma entrada no histórico', () => {
  open('Prefácio\n\n# A\n\n## Filho A\n\n# B\n\n## Filho B')
  const original = editor.state.doc
  expect(organizeHeadings(editor, 'heading-level')).toBe(true)
  expect(editor.state.doc).toBe(original)
  expect(editor.can().undo()).toBe(false)
  editor.commands.setTextSelection(start('Filho A') + 1)
  expect(canOrganizeHeadings(editor.state)).toBe(false)
  expect(canOrganizeHeadings(editor.state, true)).toBe(true)
})
