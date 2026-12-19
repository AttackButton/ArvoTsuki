import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { ListEditing } from '../src/editor/lists'
import { canOrganizeLines, organizeLines } from '../src/editor/organize-lines'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({
    content: parseMarkdown(markdown),
    extensions: [...editorExtensions(), ListEditing],
    editorProps: { handleScrollToSelection: () => true },
  })
}
afterEach(() => editor?.destroy())

function position(line: string, offset = 0) {
  let result = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === line) result = pos + 1 + offset
  })
  expect(result, line).toBeGreaterThan(0)
  return result
}
function rows() {
  const names: string[] = []
  editor.state.doc.descendants(node => { if (node.isTextblock) names.push(node.textContent) })
  return names
}

it('ordena filhos diretos do cursor com seus ramos, preserva o cursor, a numeração e o histórico', () => {
  open('7. Raiz\n\n   3. **Zulu**\n      - [x] Neto de Zulu\n   4. Alfa\n8. Vizinha\n   - Fora')
  editor.commands.setTextSelection(position('Raiz', 2))
  const original = editor.state
  const list = original.doc.firstChild!.firstChild!.child(1)
  expect(canOrganizeLines(original)).toBe(true)
  expect(organizeLines(editor, 'alphabetical')).toBe(true)
  expect(rows()).toEqual(['Raiz', 'Alfa', 'Zulu', 'Neto de Zulu', 'Vizinha', 'Fora'])
  const sorted = editor.state
  const reordered = sorted.doc.firstChild!.firstChild!.child(1)
  expect(reordered.attrs.start).toBe(3)
  expect(reordered.firstChild!.eq(list.child(1))).toBe(true)
  expect(reordered.child(1).eq(list.firstChild!)).toBe(true)
  expect(sorted.doc.firstChild!.attrs.start).toBe(7)
  expect(sorted.selection.head).toBe(position('Raiz', 2))
  expect(sorted.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(sorted.doc))).eq(sorted.doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original.doc)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(sorted.doc)).toBe(true)
})

it('ao desmarcar o movimento de subitens, mantém os netos nos lugares apesar da troca das linhas', () => {
  open('- Raiz\n  - Zulu\n    - Neto do primeiro lugar\n  - Alfa\n    - Neto do segundo lugar')
  editor.commands.setTextSelection(position('Raiz'))
  expect(organizeLines(editor, 'reverse', false)).toBe(true)
  expect(rows()).toEqual(['Raiz', 'Alfa', 'Neto do primeiro lugar', 'Zulu', 'Neto do segundo lugar'])
  const children = editor.state.doc.firstChild!.firstChild!.child(1)
  expect(children.firstChild!.child(1).textContent).toBe('Neto do primeiro lugar')
  expect(children.child(1).child(1).textContent).toBe('Neto do segundo lugar')
})

it('traz as tarefas para o topo entre listas de tipos diferentes no mesmo recuo', () => {
  open('- Raiz\n  - Normal\n    - [ ] Tarefa mais profunda\n  - [x] Zulu\n  - Outra\n  - [ ] Alfa\n- Fim')
  editor.commands.setTextSelection(position('Raiz'))
  expect(organizeLines(editor, 'checkbox-first')).toBe(true)
  expect(rows()).toEqual(['Raiz', 'Zulu', 'Alfa', 'Normal', 'Tarefa mais profunda', 'Outra', 'Fim'])
  const markdown = serializeMarkdown(editor.state.doc)
  expect(markdown).toContain('[x] Zulu')
  expect(markdown).toContain('[ ] Alfa')
  expect(editor.schema.nodeFromJSON(parseMarkdown(markdown)).eq(editor.state.doc)).toBe(true)
})

it('reconhece os filhos pelo recuo de parágrafos avulsos na nota', () => {
  open('Tema\n\n<p data-indent="1">Beta</p>\n\n<p data-indent="2">Detalhe</p>\n\n<p data-indent="1">Alfa</p>\n\nFim')
  editor.commands.setTextSelection(position('Tema'))
  expect(organizeLines(editor, 'alphabetical')).toBe(true)
  expect(rows()).toEqual(['Tema', 'Alfa', 'Beta', 'Detalhe', 'Fim'])
  expect(editor.state.doc.content.content.map(node => node.attrs.indent)).toEqual([0, 1, 1, 2, 0])
})

it('ordena somente as linhas dos trechos intercalados e conserva o intervalo ativo', () => {
  open('Zulu maior\n\nFixa\n\nAlfa')
  const { doc, tr } = editor.state
  const first = { from: position('Zulu maior', 1), to: position('Zulu maior', 4) }
  const last = { from: position('Alfa'), to: position('Alfa', 2) }
  const selection = DisjointTextSelection.create(doc, [first, last], first.from, false)
  editor.view.dispatch(tr.setSelection(selection))
  expect(organizeLines(editor, 'reverse')).toBe(true)
  expect(rows()).toEqual(['Alfa', 'Fixa', 'Zulu maior'])
  const after = editor.state.selection as DisjointTextSelection
  expect(after).toBeInstanceOf(DisjointTextSelection)
  expect(after.spans.map(span => editor.state.doc.textBetween(span.from, span.to))).toEqual(['Al', 'ulu'])
  expect([after.anchor, after.head]).toEqual([position('Zulu maior', 4), position('Zulu maior', 1)])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('uma seleção até o início da próxima linha não inclui essa linha', () => {
  open('Antes\n\nZulu\n\nAlfa\n\nDepois')
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, position('Zulu', 1), position('Depois'))))
  expect(organizeLines(editor, 'reverse')).toBe(true)
  expect(rows()).toEqual(['Antes', 'Alfa', 'Zulu', 'Depois'])
})

it('agrupa cartões PDF avulsos dentro da seleção e mantém a ordem e os vínculos dos anexos', () => {
  const pdf = '<figure data-notarium="document"><a href="https://exemplo.org/capitulo.pdf">Capítulo</a></figure>'
  const txt = '<figure data-notarium="document"><a href="https://exemplo.org/notas.txt">Notas</a></figure>'
  open(['Primeira', txt, pdf, 'Última'].join('\n\n'))
  const { doc, tr } = editor.state
  const original = [...doc.content.content]
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, position('Primeira'), position('Última', 3))))
  expect(organizeLines(editor, 'pdf-first')).toBe(true)
  expect(editor.state.doc.content.content.map(node => node.toJSON())).toEqual(
    [original[2], original[0], original[1], original[3]].map(node => node.toJSON()),
  )
})

it('o cursor em uma folha não modifica a nota nem abre um evento de histórico', () => {
  open('- Vizinha\n- Folha')
  editor.commands.setTextSelection(position('Folha'))
  const before = editor.state
  expect(canOrganizeLines(before)).toBe(false)
  expect(organizeLines(editor, 'reverse')).toBe(false)
  expect(editor.state.doc).toBe(before.doc)
  expect(editor.can().undo()).toBe(false)
})

it('o alcance da nota inteira move a tabela como um bloco e mantém o cursor na célula', () => {
  open('<table><tbody><tr><td><p>Primeira<br>Segunda</p></td></tr></tbody></table>\n\nZulu\n\nAlfa')
  const table = editor.state.doc.child(0)
  expect(table.type.name).toBe('table')
  editor.commands.setTextSelection(position('PrimeiraSegunda', 2))
  expect(organizeLines(editor, 'reverse', true, true)).toBe(true)
  expect(editor.state.doc.content.content.map(node => node.type.name)).toEqual(['paragraph', 'paragraph', 'table'])
  expect(editor.state.doc.child(0).textContent).toBe('Alfa')
  expect(editor.state.doc.lastChild!.eq(table)).toBe(true)
  expect(editor.state.selection.head).toBe(position('PrimeiraSegunda', 2))
})
