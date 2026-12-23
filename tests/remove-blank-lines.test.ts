import { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { Step } from '@tiptap/pm/transform'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { lineDepth } from '../src/editor/list-depth'
import { ListEditing } from '../src/editor/lists'
import { removeBlankLinesTransaction } from '../src/editor/remove-blank-lines'
import { editorExtensions } from '../src/editor/schema'

const schema = parseDocument('').type.schema
const doc = (...blocks: PMNode[]) => schema.node('doc', null, blocks)
const p = (text = '', indent = 0) => schema.node('paragraph', { indent }, text ? schema.text(text) : undefined)
const line = (...content: PMNode[]) => schema.node('paragraph', { indent: 2 }, content)
const br = schema.node('hardBreak')
const group = (itemIndent: number, ...blocks: PMNode[]) => schema.node('unmarkedItem', { itemIndent }, blocks)
const item = (...blocks: PMNode[]) => schema.node('listItem', null, blocks)
const ol = (start: number, ...items: PMNode[]) => schema.node('orderedList', { start }, items)

function positions(source: PMNode) {
  const rows: [string, number][] = []
  source.descendants((node, pos) => {
    if (node.isTextblock && node.textContent.trim()) rows.push([node.textContent, lineDepth(source.resolve(pos), node)])
  })
  return rows
}

function clean(source: PMNode, expected: number) {
  const { tr, count } = removeBlankLinesTransaction(EditorState.create({ doc: source }))
  expect(count).toBe(expected)
  expect(tr.docChanged).toBe(expected > 0)
  tr.doc.check()
  expect(removeBlankLinesTransaction(EditorState.create({ doc: tr.doc })).count).toBe(0)
  expect(parseDocument(serializeMarkdown(tr.doc)).eq(tr.doc)).toBe(true)
  let restored = tr.doc
  for (let i = tr.steps.length - 1; i >= 0; i--) {
    const inverse = tr.steps[i].invert(tr.docs[i]).toJSON()
    restored = Step.fromJSON(schema, inverse).apply(restored).doc!
  }
  expect(restored.eq(source)).toBe(true)
  return tr.doc
}

it('apaga linhas com espaços, tabulação e recuo sem juntar parágrafos ou duas listas numeradas', () => {
  const first = ol(7, item(p('A')), item(p('B')))
  const second = ol(9, item(p('C')), item(p('D')))
  const source = doc(p(), p(' Um ', 3), p(' \t\u00a0', 4), group(3, p()), p('Dois', 1),
    first, p('  ', 2), second, p())
  const result = clean(source, 5)
  expect(result.eq(doc(p(' Um ', 3), p('Dois', 1), first, second))).toBe(true)
  expect(positions(result)).toEqual(positions(source))
})

it('preserva bullets, números, tarefas e caixas combinadas mesmo quando a primeira linha está em branco', () => {
  const bullet = schema.node('bulletList', null, item(p(' ')))
  const task = schema.node('taskList', null, schema.node('taskItem', { checked: true }, p()))
  const combined = schema.node('listItem', { taskChecked: false }, p('', 4))
  const source = doc(ol(17, combined, item(p(), p(), bullet, p('   '), task), item(p('Fim'))))
  const result = clean(source, 2)
  expect(result.eq(doc(ol(17, combined, item(p(), bullet, task), item(p('Fim')))))).toBe(true)
})

it('preserva o separador, as marcas e o recuo em linhas com Shift+Enter, inclusive após um marcador vazio', () => {
  const a = schema.text('A', [schema.mark('italic')]), b = schema.text('B', [schema.mark('bold')])
  const space = schema.text('  \u00a0')
  const source = doc(line(br, a, br, space, br, br, b, br), ol(1, item(line(br, br, b, br))))
  expect(clean(source, 6).eq(doc(line(a, br, b), ol(1, item(line(br, b)))))).toBe(true)
})

it('não junta duas linhas separadas por quebras literais do Markdown nem muda a posição do cursor', () => {
  const source = doc(p(' \nUm\r\n\t\r\nDois\n', 2))
  const state = EditorState.create({ doc: source, selection: TextSelection.create(source, source.textContent.indexOf('Dois') + 3) })
  const { tr, count } = removeBlankLinesTransaction(state)
  expect(count).toBe(3)
  expect(tr.doc.eq(doc(p('Um\r\nDois', 2)))).toBe(true)
  expect(tr.selection.$from.parentOffset).toBe('Um\r\nDo'.length)
})

it('ao excluir a primeira linha vazia, preserva a largura reservada às continuações', () => {
  const source = doc(schema.node('unmarkedItem', { markerGutter: 'children 5 0.3' },
    [p(), p('Detalhe'), ol(4, item(p('Filho')))]))
  const result = clean(source, 1)
  expect(result.firstChild!.attrs.markerGutter).toBe('5 0.3')
  expect(positions(result)).toEqual(positions(source))
})

it('conserva a coluna de continuações e de sublistas ao retirar grupos vazios com margens positivas e negativas', () => {
  const source = doc(group(3, p(), p('Antes'), ol(6, item(p('Pai'), group(-2, p(), p('À esquerda'),
    ol(3, item(p('Subitem'))), p('Detalhe', 1))), item(p('Seguinte')))), p('Fim', 2))
  const result = clean(source, 2)
  expect(positions(result)).toEqual(positions(source))
  for (const name of ['Antes', 'À esquerda', 'Subitem', 'Detalhe', 'Seguinte', 'Fim']) {
    let cursor = 0
    source.descendants((node, pos) => { if (node.isTextblock && node.textContent === name) cursor = pos + 2 })
    const state = EditorState.create({ doc: source, selection: TextSelection.create(source, cursor) })
    const { tr } = removeBlankLinesTransaction(state)
    expect(tr.selection.$from.parent.textContent).toBe(name)
    expect(tr.selection.$from.parentOffset).toBe(1)
  }
})

it('resguarda imagens, blocos de código, títulos com destino de link e o parágrafo estrutural das mídias', () => {
  const image = schema.node('image', { src: '../assets/11111111-1111-1111-1111-111111111111.png' })
  const code = schema.node('codeBlock', null, schema.text('  a\n\n  b'))
  const heading = schema.node('heading', { headingId: '11111111-1111-1111-1111-111111111111' })
  const media = group(2, p(), schema.node('horizontalRule'))
  const source = doc(line(image), p(), code, heading, media, group(3, p(), code))
  expect(clean(source, 1).eq(doc(line(image), code, heading, media, group(3, p(), code)))).toBe(true)
})

it('evita que um objeto de bloco passe para a linha de um marcador vazio vizinho', () => {
  const rule = schema.node('horizontalRule')
  const source = doc(ol(1, item(p(), p(), rule), item(p(), rule)), p('Fim'))
  expect(clean(source, 1).eq(doc(ol(1, item(p(), group(0, p(), rule)), item(p(), rule)), p('Fim')))).toBe(true)
})

it('não deixa o parágrafo estrutural de uma citação vazia como uma nova linha em branco', () => {
  const source = doc(group(3, p(), schema.node('blockquote', null, p())), p('Fim', 2))
  expect(clean(source, 1).eq(doc(p('Fim', 2)))).toBe(true)
})

it('mantém a grade e um parágrafo editável em cada célula que ficar vazia', () => {
  const table = (...rows: PMNode[]) => schema.node('table', null, schema.node('tableRow', null, rows))
  const cell = (...blocks: PMNode[]) => schema.node('tableCell', null, blocks)
  const source = doc(table(cell(p()), cell(p(' '), p('', 3)), cell(p(), p('Texto', 2), p())))
  expect(clean(source, 4).eq(doc(table(cell(p()), cell(p()), cell(p('Texto', 2)))))).toBe(true)
})

it('deixa só um parágrafo editável nas notas em branco e ignora uma nota já vazia', () => {
  expect(clean(doc(p(), group(3, p(' ')), p()), 2).eq(doc(p()))).toBe(true)
  expect(clean(doc(p('', 4)), 1).eq(doc(p()))).toBe(true)
  expect(clean(doc(p()), 0).eq(doc(p()))).toBe(true)
})

let editor: Editor | undefined
afterEach(() => editor?.destroy())

it('preserva seções recolhidas e desfaz a limpeza em um único passo no editor aberto', () => {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing],
    content: '<p>Topo</p><p></p><h2>Título</h2><p></p><p>Corpo</p><p></p>' })
  const { state, view } = editor
  const title = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize
  restoreHeadingFolds(view, [title])
  const { tr } = removeBlankLinesTransaction(editor.state)
  view.dispatch(tr)
  expect(readHeadingFolds(editor.state)).toEqual([state.doc.firstChild!.nodeSize])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(state.doc)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(tr.doc)).toBe(true)
})
