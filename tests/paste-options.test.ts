import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { transformPaste } from '../src/editor/paste-options'
import { defaultPasteOptions, type PasteOptions } from '../src/editor/paste-settings'

const state = EditorState.create({ doc: parseDocument('Destino') })
const { schema } = state
const { nodes, marks } = schema
const highlight = marks.highlight.create({ color: '#ffe082' })
const link = marks.link.create({ href: 'https://example.org/origem' })
const textStyle = marks.textStyle.create({ color: '#111111', fontFamily: 'Georgia', fontSize: '16pt' })
const decorated = schema.text('Trecho', [highlight, textStyle, link, marks.bold.create()])
const image = nodes.image.create({ src: 'https://example.org/imagem.gif', width: 234 }, null, [link])
const video = nodes.mediaFile.create({ src: 'https://example.org/aula.mp4', name: 'aula.mp4' })
const pdf = nodes.documentFile.create({ src: 'https://example.org/aula.pdf', name: 'aula.pdf' })
const cell = nodes.tableCell.create({ colwidth: [150], backgroundColor: '#ffe082' },
  [nodes.paragraph.create({ indent: 2 }, decorated), nodes.paragraph.create()])
const table = nodes.table.create({ tableIndent: 3 }, nodes.tableRow.create({ rowHeight: 89 }, cell))
const paragraph = (text: string, indent = 0) => nodes.paragraph.create({ indent }, text ? schema.text(text) : null)
const clip = (blocks: PMNode[], open = 0) => new Slice(Fragment.fromArray(blocks), open, open)
function change(blocks: PMNode[], options: Partial<PasteOptions>) {
  const result = transformPaste(clip(blocks), { ...defaultPasteOptions, ...options }, state)
  if (result.content.size) schema.topNodeType.createChecked(null, result.content).check()
  return result.content.content
}

it('preserva o recorte original e a abertura de texto parcial ao remover só o marca-texto', () => {
  const source = clip([nodes.paragraph.create(null, decorated)], 1)
  expect(transformPaste(source, defaultPasteOptions, state)).toBe(source)
  const result = transformPaste(source, { ...defaultPasteOptions, highlight: false }, state)
  expect([result.openStart, result.openEnd]).toEqual([1, 1])
  const text = result.content.firstChild!.firstChild!
  expect(text.eq(decorated.mark(highlight.removeFromSet(decorated.marks)))).toBe(true)
  expect(source.content.firstChild!.firstChild!.marks).toContain(highlight)
})

it('filtra cores, fontes e links independentemente e usa o estilo de destino sem herdar seu link', () => {
  const p = nodes.paragraph.create(null, decorated)
  const colors = change([p], { colors: false })[0].firstChild!.marks
  expect(marks.textStyle.isInSet(colors)?.attrs).toMatchObject({ color: null, fontSize: '16pt', fontFamily: 'Georgia' })
  expect(marks.highlight.isInSet(colors)).toBe(highlight)
  const font = change([p], { typography: false, links: false })[0].firstChild!.marks
  expect(marks.textStyle.isInSet(font)?.attrs).toMatchObject({ color: '#111111', fontSize: null, fontFamily: null })
  expect(marks.link.isInSet(font)).toBeUndefined()
  const plain = change([p], { typography: false, colors: false, highlight: false, emphasis: false })
  expect(plain[0].firstChild!.marks).toEqual([link])
  const destination = state.apply(state.tr.setStoredMarks([
    marks.link.create({ href: 'https://example.org/destino' }), marks.italic.create(),
  ]))
  const pasted = transformPaste(clip([p]), { ...defaultPasteOptions, destinationStyle: true }, destination)
  expect(pasted.content.firstChild!.firstChild!.marks).toEqual(schema.text('x', [link, marks.italic.create()]).marks)
})

const branch = nodes.bulletList.create(null, [
  nodes.listItem.create(null, [paragraph('Raiz'),
    nodes.orderedList.create({ start: 4 }, nodes.listItem.create(null, [paragraph('Filha'), paragraph('Neta'), table])),
    nodes.unmarkedItem.create({ itemIndent: 3 }, [paragraph(''), video])]),
  nodes.listItem.create(null, paragraph('Irmã')),
])

it('sem marcadores conserva cada margem e os objetos promovidos, sem aplicar recuos às células', () => {
  const result = change([branch], { bullets: false, numbers: false })
  expect(result.slice(0, 3).map(node => [node.textContent, node.attrs.indent]))
    .toEqual([['Raiz', 0], ['Filha', 1], ['Neta', 2]])
  expect(result[3].attrs.itemIndent).toBe(2)
  expect(result[3].lastChild).toBe(table)
  expect(result[4].attrs.itemIndent).toBe(4)
  expect(result[4].lastChild).toBe(video)
  expect(result[5].textContent).toBe('Irmã')
  const doc = schema.topNodeType.createChecked(null, result)
  expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
})

it('sem recuos mantém números, marcadores e ordem, apenas as tabelas conservam suas margens', () => {
  const flat = change([branch], { indent: false })
  expect(flat.map(node => node.type.name)).toEqual(['bulletList', 'orderedList', 'paragraph', 'unmarkedItem', 'mediaFile', 'bulletList'])
  expect(flat[1].attrs.start).toBe(4)
  expect(flat[3].lastChild).toBe(table)
  const plain = change([branch], { bullets: false, numbers: false, indent: false })
  expect(plain.map(node => node.type.name)).toEqual(['paragraph', 'paragraph', 'paragraph', 'unmarkedItem', 'mediaFile', 'paragraph'])
  expect(plain.filter(n => n.isTextblock).every(p => !p.attrs.indent)).toBe(true)
})

it('mantém o estilo numérico de um descendente quando o pai perde o marcador e respeita recuos negativos', () => {
  const nested = nodes.orderedList.create({ start: 6 }, nodes.listItem.create({ itemIndent: 2 }, paragraph('Lição')))
  const negative = nodes.orderedList.create(null, nodes.listItem.create({ lineIndent: -1 }, paragraph('Detalhe')))
  const outer = nodes.bulletList.create(null, nodes.listItem.create(null, [paragraph('Pai'), nested, negative]))
  const [plain, ordered] = change([outer], { bullets: false })
  expect(plain.textContent).toBe('Pai')
  expect(ordered.attrs.start).toBe(6)
  expect(ordered.firstChild!.attrs.itemIndent).toBe(3)
  const [kept] = change([outer], { numbers: false })
  const last = kept.firstChild!.lastChild!
  expect(last.type.name).toBe('unmarkedItem')
  expect(last.attrs.itemIndent).toBe(-1)
  expect(last.firstChild!.attrs.indent).toBe(0)
})

it('mantém as tabelas como objetos opacos mesmo entre textos e mídias filtrados', () => {
  const blocks = [nodes.paragraph.create(null, [decorated, image]), table, video, pdf, paragraph('Fim')]
  const clean = change(blocks, { colors: false, typography: false, links: false, indent: false, blankLines: false })
  expect(clean[1]).toBe(table)
  expect(clean[0].lastChild!.marks).toEqual([])
  expect(clean[0].lastChild!.attrs).toEqual(image.attrs)
  const objects = change(blocks, { mediaOnly: true })
  expect(objects.map(n => n.type.name)).toEqual(['paragraph', 'table', 'mediaFile', 'documentFile'])
  expect(objects[0].childCount).toBe(1)
  expect(objects[0].firstChild!.eq(image)).toBe(true)
  expect(objects[1]).toBe(table)
  expect(objects[2]).toBe(video)
  expect(objects[3]).toBe(pdf)
  const text = change(blocks, { textOnly: true })
  expect(text.map(n => n.textContent)).toEqual(['Trecho', 'Fim'])
  expect(text[0].firstChild!.marks).toEqual([])
  expect(change(blocks, { images: false, videos: false, documents: false }).map(n => n.type.name))
    .toEqual(['paragraph', 'table', 'paragraph'])
})

it('preserva os estados das caixas de tarefa separadamente da numeração', () => {
  const numbered = nodes.orderedList.create({ start: 5 }, nodes.listItem.create({ taskChecked: true }, paragraph('Passo')))
  const task = nodes.taskList.create(null, nodes.taskItem.create({ checked: true }, paragraph('Tarefa')))
  const noNumbers = change([numbered], { numbers: false })
  expect(noNumbers[0].type.name).toBe('taskList')
  expect(noNumbers[0].firstChild!.attrs.checked).toBe(true)
  const unchecked = change([numbered, task], { uncheck: true })
  expect(unchecked[0].firstChild!.attrs.taskChecked).toBe(false)
  expect(unchecked[1].firstChild!.attrs.checked).toBe(false)
  const bare = change([numbered, task], { tasks: false })
  expect(bare[0].firstChild!.attrs.taskChecked).toBeNull()
  expect(bare[0].attrs.start).toBe(5)
  expect(bare[1].eq(paragraph('Tarefa'))).toBe(true)
})

it('seleciona linhas principais em listas e parágrafos recuados', () => {
  const result = change([branch, paragraph('Topo'), paragraph('Detalhe', 2), paragraph('Fim')], { topOnly: true })
  expect(result.map(n => n.textContent)).toEqual(['RaizIrmã', 'Topo', 'Fim'])
})

it('extrai o texto de todos os parágrafos de uma citação recuada e preserva a ordem dos blocos', () => {
  const quote = nodes.blockquote.create(null, [paragraph('Linha A'), table, paragraph('Linha B')])
  const wrapped = nodes.unmarkedItem.create({ itemIndent: 2 }, [paragraph(''), quote, paragraph('Linha C')])
  const result = change([wrapped, paragraph('Linha D')], { textOnly: true })
  expect(result.map(line => line.textContent)).toEqual(['Linha A', 'Linha B', 'Linha C', 'Linha D'])
})

it('tira linhas em branco sem descartar o parágrafo obrigatório de uma mídia ou editar blocos de código', () => {
  const text = nodes.paragraph.create(null, [schema.text(' A'), nodes.hardBreak.create(), schema.text('  \n\nB\n')])
  const card = nodes.unmarkedItem.create({ itemIndent: 1 }, [paragraph(''), video])
  const code = nodes.codeBlock.create(null, schema.text('linha\n\nlinha'))
  const result = change([paragraph(' '), text, paragraph(''), card, code], { blankLines: false })
  expect(result.length).toBe(3)
  expect(result[0].textContent).toBe(' AB')
  expect(result[0].child(1).type.name).toBe('hardBreak')
  expect(result[1].eq(card)).toBe(true)
  expect(result[2]).toBe(code)
})

it('extrai destinos explícitos e URLs em ordem, ignorando as células e a origem dos anexos', () => {
  const text = nodes.paragraph.create(null, [
    schema.text('https://example.org/visível '), decorated, schema.text(' extra', [link]), schema.text(' '), image,
  ])
  const links = change([text, table, video, nodes.websiteCard.create({ src: 'https://example.org/site' }),
    nodes.youtubeCard.create({ videoId: 'dQw4w9WgXcQ', start: 191, resume: false })], { linksOnly: true })
  expect(links.map(node => node.textContent)).toEqual([
    'https://example.org/visível', link.attrs.href, link.attrs.href, 'https://example.org/site',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=191s',
  ])
  expect(transformPaste(clip([table]), { ...defaultPasteOptions, linksOnly: true }, state)).toBe(Slice.empty)
})
