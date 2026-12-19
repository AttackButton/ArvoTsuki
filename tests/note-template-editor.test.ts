import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { documentAnchors } from '../src/editor/heading-anchors'
import { ListEditing } from '../src/editor/lists'
import { captureNoteTemplate, insertNoteTemplate } from '../src/editor/note-templates'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
function open(source: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(source) })
  return editor.state.doc
}
afterEach(() => editor?.destroy())

function select(from: number, to = from) {
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)))
}
function reopen() {
  const doc = editor.state.doc
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
}

const sample = [
  '## Ficha',
  '<p data-indent="2" style="text-align:right"><strong>Resumo</strong></p>',
  '- Tarefa\n  - Detalhe',
  '| Item | Página |\n| --- | --- |\n| Exemplo | 42 |',
].join('\n\n')

it('salva uma cópia da nota, inclusive os metadados preservados e os blocos desconhecidos', () => {
  const source = '---\ntitle: Livro\n---\n\n' + sample + '\n\n<aside>Outro</aside>'
  const original = open(source)
  const snapshot = captureNoteTemplate(editor, false)
  expect(parseDocument(snapshot, editor.schema).eq(original)).toBe(true)
  expect(original.firstChild?.attrs.source).toContain('title: Livro')
  expect(original.lastChild?.attrs.source).toBe('<aside>Outro</aside>')
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(original, original.content.size - 1)))
  expect(() => insertNoteTemplate(editor, snapshot)).toThrow(/Markdown/)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.commands.undo()).toBe(false)
  insertNoteTemplate(editor, '<aside>Um bloco preservado</aside>')
  expect(editor.state.doc.lastChild?.attrs.source).toBe('<aside>Um bloco preservado</aside>')
  reopen()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('captura somente o intervalo formatado e preserva a orientação da seleção em modo de leitura', () => {
  const original = open('Leia **[este trecho](https://example.org/)** hoje')
  select(17, 6)
  editor.setEditable(false)
  const before = editor.state.selection
  const fragment = parseDocument(captureNoteTemplate(editor, true))
  expect(fragment.textContent).toBe('este trecho')
  expect(fragment.firstChild!.firstChild!.marks.map(m => m.type.name).sort()).toEqual(['bold', 'link'])
  expect(() => insertNoteTemplate(editor, sample)).toThrow(/edição/)
  expect(editor.state.selection.eq(before)).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('preserva o início da numeração e exclui o texto fora dos itens selecionados', () => {
  const doc = open('3. Alfa\n4. Beta\n5. Gama')
  const start = 3 + doc.firstChild!.firstChild!.nodeSize
  select(start, start + 4)
  const note = parseDocument(captureNoteTemplate(editor, true))
  expect(note.textContent).toBe('Beta')
  expect(note.firstChild!.attrs.start).toBe(4)
})

it('extrai a região selecionada de uma tabela e mantém o formato das células', () => {
  const table = open('| A | B |\n|---|---|\n| **X** | Y |').firstChild!
  const map = TableMap.get(table)
  const selection = CellSelection.create(editor.state.doc, map.map[0] + 1, map.map[2] + 1)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const captured = parseDocument(captureNoteTemplate(editor, true)).firstChild!
  expect(captured.textContent).toBe('AX')
  expect(TableMap.get(captured).width).toBe(1)
  expect(captured.lastChild!.firstChild!.firstChild!.firstChild!.marks[0].type.name).toBe('bold')
  expect(() => insertNoteTemplate(editor, sample)).toThrow(/cursor/)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('insere uma referência depois do texto selecionado sem substituir e separa a digitação de cada lado no histórico', () => {
  open('Livro')
  select(6)
  editor.commands.insertContent(' A')
  select(8, 1)
  const previous = editor.state
  insertNoteTemplate(editor, '**(p. 4)**')
  expect(editor.state.doc.textContent).toBe('Livro A(p. 4)')
  expect(editor.state.doc.firstChild!.lastChild!.marks[0].type.name).toBe('bold')
  const result = editor.state.doc
  editor.commands.insertContent('!')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(result)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(previous.doc)).toBe(true)
  expect(editor.state.selection.eq(previous.selection)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(result)).toBe(true)
})

it('insere os blocos entre duas metades da frase e desfaz em um passo', () => {
  const before = open('AntesDepois')
  select(6)
  insertNoteTemplate(editor, sample)
  const result = editor.state.doc
  expect(result.firstChild!.textContent).toBe('Antes')
  expect(result.lastChild!.textContent).toBe('Depois')
  expect(result.content.cut(result.firstChild!.nodeSize, result.content.size - result.lastChild!.nodeSize)
    .eq(parseDocument(sample, editor.schema).content)).toBe(true)
  reopen()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(editor.state.selection.from).toBe(6)
})

it('insere em uma nota vazia sem parágrafos excedentes', () => {
  open('')
  insertNoteTemplate(editor, sample)
  expect(editor.state.doc.eq(parseDocument(sample, editor.schema))).toBe(true)
})

it('mantém o cursor fora da tabela final para a próxima inserção', () => {
  open('')
  insertNoteTemplate(editor, sample)
  expect(editor.state.selection.empty).toBe(true)
  expect(editor.state.selection.from).toBe(editor.state.doc.content.size)
  insertNoteTemplate(editor, '**Fim**')
  expect(editor.state.doc.lastChild!.textContent).toBe('Fim')
  expect(editor.state.doc.lastChild!.type.name).toBe('paragraph')
  reopen()
})

it('evita roubar âncoras e compartilhar rodapés com a nota original ou com outra inserção', () => {
  const key = 'a2d1f230-55b7-466a-a340-215e5c22e4bc'
  const source = [
    '<h2 data-heading-id="' + key + '">Fonte</h2>',
    '<table data-table-id="' + key + '"><tr><td><p>Nome</p></td></tr></table>',
    '[Original](arvotsuki://note/' + key + '#heading-' + key + ') [^a] e [^a]',
    '[^a]: Livro',
  ].join('\n\n')
  const original = open(source)
  const template = captureNoteTemplate(editor, false)
  expect(documentAnchors(original)).toEqual(['heading-' + key, 'table-' + key])
  select(original.content.size - 1)
  insertNoteTemplate(editor, template)
  insertNoteTemplate(editor, template)
  const notes: string[] = []
  const links: string[] = []
  editor.state.doc.descendants(node => {
    if (node.type.name === 'footnoteReference') notes.push(node.attrs.id)
    if (node.marks[0]?.type.name === 'link') links.push(node.marks[0].attrs.href)
  })
  expect(notes).toHaveLength(6)
  expect(notes[0]).toBe('a')
  expect(notes[2]).toBe(notes[3])
  expect(notes[4]).toBe(notes[5])
  expect(new Set(notes).size).toBe(3)
  expect(documentAnchors(editor.state.doc)).toEqual(documentAnchors(original))
  expect(links).toEqual(Array(3).fill('arvotsuki://note/' + key + '#heading-' + key))
  reopen()
})

it('preserva imagens ao capturá-las sozinhas e inseri-las em outra posição', () => {
  const original = open('Veja ![Foto](../assets/1982f8fe-cb45-4c7f-8f75-ea66e7d17ed5.png) aqui')
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(original, 6)))
  const template = captureNoteTemplate(editor, true)
  expect(template).toContain('![Foto]')
  expect(template).not.toContain('Veja')
  select(1)
  insertNoteTemplate(editor, template)
  expect(editor.state.doc.firstChild!.firstChild!.eq(original.nodeAt(6)!)).toBe(true)
  reopen()
})

it('recusa seleções vazias e inserções incompatíveis sem tocar no documento', () => {
  const original = open('```\ntexto\n```')
  select(3)
  expect(() => captureNoteTemplate(editor, true)).toThrow(/Selecione/)
  expect(() => insertNoteTemplate(editor, sample)).toThrow(/cursor/)
  expect(() => insertNoteTemplate(editor, '')).toThrow(/conteúdo/)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.commands.undo()).toBe(false)
})
