import { Editor } from '@tiptap/core'
import { TableMap } from '@tiptap/pm/tables'
import { expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { copyTableNode } from '../src/editor/copy-table'
import { imageBulletModel, imageTableNode, imageTablePlainText, imageTextLines, insertImageTable, insertImageText } from '../src/editor/image-text'
import { encodeListFormat, STANDARD_LIST_FORMAT } from '../src/shared/list-format'
import * as clipboard from '../src/editor/write-editor-clipboard'
import type { ImageTextTable } from '../src/editor/image-text-table'
import { ListEditing } from '../src/editor/lists'
import type { MediaOccurrence } from '../src/editor/media-actions'
import { editorExtensions } from '../src/editor/schema'
import { cellTextTone } from '../src/shared/cell-color'
import { OCR_HIGHLIGHTS } from '../src/shared/highlights'

const src = '../assets/11111111-1111-1111-1111-111111111111.png'

function image(editor: Editor) {
  let item!: MediaOccurrence
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image') item = { node, pos }
  })
  return item
}

function roundTrip(editor: Editor) {
  const { doc } = editor.state
  doc.check()
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
}

it.each([true, false])('usa o modelo local na posição da imagem mesmo com o cursor fora da lista (níveis %s)', byLevel => {
  const format = encodeListFormat({ ...STANDARD_LIST_FORMAT, bullets: ['heart', 'diamond', 'spade', 'club'] })
  const editor = new Editor({
    extensions: [...editorExtensions(), ListEditing.configure({ listMarkersByLevel: () => byLevel })],
    content: '<p>Fora</p><ul data-list-format="' + format + '"><li><p><img src="' + src + '"></p></li></ul>',
    editorProps: { handleScrollToSelection: () => true },
  })
  try {
    const target = image(editor)
    const model = imageBulletModel(editor.view, target)
    expect(model).toEqual({ label: byLevel ? '♦' : '♥', listFormat: format })
    expect(insertImageText(editor.view, target, 'Introdução\n\nExemplo', undefined, false, 'literal', model)).toBe(true)
    const list = editor.state.doc.lastChild!.firstChild!.lastChild!
    expect(list.attrs.listFormat).toBe(format)
    expect(list.firstChild!.attrs.markerStyle).toBeNull()
    roundTrip(editor)
  } finally { editor.destroy() }
})

it('insere o texto na mesma célula, sem herdar o link da imagem ou mesclar o texto seguinte', () => {
  const editor = new Editor({
    extensions: editorExtensions(),
    content: '<table><tr><td><p><a href="https://example.org"><img src="' + src + '"></a>Fim</p></td></tr></table>',
    editorProps: { handleScrollToSelection: () => true },
  })
  try {
    const before = editor.state.doc
    const target = image(editor)
    expect(target.node.marks[0]?.type.name).toBe('link')
    expect(insertImageText(editor.view, target, 'ABC\r\n\n123')).toBe(true)
    const { doc } = editor.state
    const { parent } = doc.resolve(target.pos)
    expect(parent.textBetween(0, parent.content.size, '', n => n.type.name === 'image' ? '*' : '\n')).toBe('*\nABC\n\n123\nFim')
    expect(parent.child(2).marks).toHaveLength(0)
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally {
    editor.destroy()
  }
})

it('recusa uma imagem removida durante o reconhecimento e uma transcrição vazia', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: '<p><img src="' + src + '"></p>' })
  try {
    const item = { pos: 1, node: editor.state.doc.nodeAt(1)! }
    expect(insertImageText(editor.view, item, ' \n')).toBe(false)
    editor.commands.setContent('<p>Outro conteúdo</p>')
    expect(insertImageText(editor.view, item, 'ABC')).toBe(false)
    expect(editor.state.doc.textContent).toBe('Outro conteúdo')
  } finally {
    editor.destroy()
  }
})

it('mantém títulos e subtítulos como estilos locais com uma linha vazia entre grupos', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: '<p><img src="' + src + '"></p>',
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const before = editor.state.doc
    const item = { pos: 1, node: before.nodeAt(1)! }
    expect(insertImageText(editor.view, item, 'Título\n\nSubtítulo\n\n<script>literal</script>', new Map([[0, 1], [2, 2]]))).toBe(true)
    const { doc } = editor.state
    const marks = doc.firstChild!.content.content.filter(node => node.isText).map(n => n.marks)
    expect(editor.schema.marks.textStyle.isInSet(marks[0])?.attrs.fontSize).toBe('18pt')
    expect(editor.schema.marks.textStyle.isInSet(marks[1])?.attrs.fontSize).toBe('14pt')
    expect(marks[2]).toHaveLength(0)
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally { editor.destroy() }
})

it('usa uma cor clara por parágrafo, conservando a cor entre linhas e alternando a paleta', () => {
  const value = '📍 Lista\n• Um\n• Dois\n\n\nResumo'
  const lines = imageTextLines(value)
  const [first, second] = OCR_HIGHLIGHTS
  expect(lines.filter(l => l.line).map(l => l.color)).toEqual([first, first, first, second])
  for (const { line, start } of lines) expect(value.slice(start, start + line.length)).toBe(line)
  expect(new Set(OCR_HIGHLIGHTS).size).toBe(OCR_HIGHLIGHTS.length)
  for (const color of OCR_HIGHLIGHTS) expect(cellTextTone(color)).toBe('dark')
  const long = imageTextLines(Array(OCR_HIGHLIGHTS.length + 1).fill('Bloco').join('\n\n'))
  expect(long.at(-1)?.color).toBe(first)
})

it('remove o marca-texto sem mexer no título, nas quebras, na imagem ou no restante da nota', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: '<p>Antes<img src="' + src + '">Depois</p>',
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const before = editor.state.doc, item = image(editor)
    expect(insertImageText(editor.view, item, 'Título\n\nUma linha\noutra', new Map([[0, 1]]), true)).toBe(true)
    const inserted = editor.state.doc
    const { highlight, bold, textStyle } = editor.schema.marks
    const texts = inserted.firstChild!.content.content.filter(n => n.isText)
    const [a, b] = OCR_HIGHLIGHTS
    expect(texts.map(n => highlight.isInSet(n.marks)?.attrs.color)).toEqual([undefined, a, b, b, undefined])
    roundTrip(editor)
    expect(editor.chain().selectAll().unsetHighlight().run()).toBe(true)
    const plain = editor.state.doc
    expect(plain.rangeHasMark(0, plain.content.size, highlight)).toBe(false)
    expect(plain.nodeAt(item.pos)?.eq(item.node)).toBe(true)
    const heading = plain.firstChild!.content.content.find(n => n.text === 'Título')!
    expect(bold.isInSet(heading.marks)).toBeDefined()
    expect(textStyle.isInSet(heading.marks)?.attrs.fontSize).toBe('18pt')
    expect(plain.textBetween(0, plain.content.size, '', n => n.type.name === 'image' ? '*' : '\n'))
      .toBe('Antes*\nTítulo\n\nUma linha\noutra\nDepois')
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(inserted)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally { editor.destroy() }
})

const grid: ImageTextTable = {
  columns: 3,
  rows: [
    [{ text: 'Resultados', column: 0, span: 2, level: 1 }, { text: 'Nota', column: 2, span: 1, level: 2 }],
    [{ text: 'Ana\nLia', column: 0, span: 1 }, { text: '', column: 1, span: 1 }, { text: '9', column: 2, span: 1 }],
  ],
}

it('cola a tabela da prévia com mescla, títulos, cores, textos literais e a última quebra de linha', () => {
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: '<p>Anterior</p>',
    editorProps: { handleScrollToSelection: () => true } })
  const write = vi.spyOn(clipboard, 'writeEditorClipboard').mockReturnValue(true)
  try {
    editor.commands.selectAll()
    const before = editor.state.doc
    const draft = { ...grid, rows: [grid.rows[0], [
      { ...grid.rows[1][0], text: 'Ana\n<b>"Lia"</b>\n' }, grid.rows[1][1], grid.rows[1][2],
    ]] }
    const table = imageTableNode(editor.schema, draft, true, true, { highlight: 'both' })
    expect(copyTableNode(editor.view, table, imageTablePlainText(draft, 'literal'))).toBe(true)
    expect(editor.state.doc).toBe(before)
    const [, html, text] = write.mock.calls[0]
    expect(text).toBe('Resultados\t\tNota\nAna\n<b>"Lia"</b>\n\t\t9')
    expect(html).toContain('colspan="2"')
    expect(html).not.toContain('<b>')
    editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
    expect(editor.state.doc.firstChild!.toJSON()).toEqual(table.toJSON())
    roundTrip(editor)
  } finally {
    write.mockRestore()
    editor.destroy()
  }
})

it('não altera a nota se a tabela ficar vazia, a edição for bloqueada ou a imagem for removida', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: '<p><img src="' + src + '"></p>' })
  try {
    const before = editor.state.doc, item = image(editor)
    const empty = { columns: 2, rows: [[{ text: '  ', column: 0, span: 2 }]] }
    expect(insertImageTable(editor.view, item, empty, false, true)).toBe(false)
    editor.setEditable(false)
    expect(insertImageTable(editor.view, item, grid, false, true)).toBe(false)
    expect(editor.state.doc.eq(before)).toBe(true)
    editor.setEditable(true)
    editor.commands.setContent('<p>Outro conteúdo</p>')
    expect(insertImageTable(editor.view, item, grid, false, true)).toBe(false)
    expect(editor.state.doc.textContent).toBe('Outro conteúdo')
  } finally { editor.destroy() }
})

it('atribui cores pela coluna física, inclusive depois de uma célula mesclada', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: '<p><img src="' + src + '"></p>',
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const before = editor.state.doc
    const item = image(editor)
    expect(insertImageTable(editor.view, item, grid, true, true)).toBe(true)
    const inserted = editor.state.doc, table = inserted.child(1)
    expect(TableMap.get(table)).toMatchObject({ width: 3, height: 2, problems: null })
    const [top, bottom] = table.content.content
    expect(top.child(0).attrs.colspan).toBe(2)
    expect(bottom.child(1).firstChild!.childCount).toBe(0)
    const { highlight, textStyle } = editor.schema.marks
    const cells = [top.child(0), top.child(1), bottom.child(0), bottom.child(2)]
    const texts = cells.flatMap(c => c.firstChild!.content.content.filter(n => n.isText))
    const [a, , c] = OCR_HIGHLIGHTS
    expect(texts.map(n => highlight.isInSet(n.marks)?.attrs.color)).toEqual([a, c, a, a, c])
    expect(texts.map(n => textStyle.isInSet(n.marks)?.attrs.fontSize)).toEqual(['18pt', '14pt', undefined, undefined, undefined])
    roundTrip(editor)
    expect(editor.chain().selectAll().unsetHighlight().run()).toBe(true)
    expect(editor.state.doc.child(1).eq(imageTableNode(editor.schema, grid, true, false))).toBe(true)
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(inserted)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally { editor.destroy() }
})

it.each([
  ['lista', '<ul><li>', '</li><li><p>Outro item</p></li></ul>', 'listItem', 0],
  ['célula', '<table><tr><td>', '</td><td>Outra célula</td></tr></table>', 'tableCell', 2],
])('insere a tabela dentro da %s sem dividir o parágrafo da imagem vinculada', (_, open, close, parent, indent) => {
  const content = open + '<p data-indent="2">Antes<a href="https://example.org"><img src="' + src + '"></a>Depois</p>' + close
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content,
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const before = editor.state.doc, item = image(editor)
    const start = before.resolve(item.pos).after()
    expect(insertImageTable(editor.view, item, grid, false, false)).toBe(true)
    const { doc } = editor.state
    expect(doc.resolve(start).parent.type.name).toBe(parent)
    expect(doc.resolve(item.pos).parent.eq(before.resolve(item.pos).parent)).toBe(true)
    expect(doc.nodeAt(start)?.type.name).toBe('table')
    expect(doc.nodeAt(start)?.attrs.tableIndent).toBe(indent)
    doc.nodeAt(start)!.descendants(node => { if (node.isText) expect(node.marks).toHaveLength(0) })
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally { editor.destroy() }
})

it('insere listas nativas junto da imagem preservando o link e a legenda, com um único desfazer', () => {
  const content = '<table><tr><td><p>Antes<a href="https://example.org"><img src="' + src + '"></a>Legenda</p></td></tr></table>'
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content,
    editorProps: { handleScrollToSelection: () => true } })
  try {
    const before = editor.state.doc, item = image(editor)
    const text = 'Revisão\na) História\nb) Ciências\n☐ Estudar\n☑ Ler\n• Resumir'
    expect(insertImageText(editor.view, item, text, new Map([[0, 1]]), true, 'native')).toBe(true)
    const cell = editor.state.doc.firstChild!.firstChild!.firstChild!
    expect(cell.child(0).eq(before.resolve(item.pos).parent)).toBe(true)
    expect(cell.content.content.map(n => n.type.name)).toEqual(['paragraph', 'paragraph', 'orderedList', 'taskList', 'bulletList'])
    expect(cell.child(2).firstChild!.attrs.markerStyle).toBe('alpha-paren')
    expect(cell.child(3).content.content.map(n => n.attrs.checked)).toEqual([false, true])
    cell.child(3).descendants(node => {
      if (node.isText) expect(node.marks.map(mark => mark.type.name)).toEqual(['highlight'])
    })
    roundTrip(editor)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    roundTrip(editor)
  } finally { editor.destroy() }
})

it('em tabela, fundo e marca-texto têm controles independentes e conservam os títulos internos', () => {
  const schema = parseDocument('').type.schema
  const grid: ImageTextTable = { columns: 2, rows: [[
    { column: 0, span: 1, text: 'Material\nTítulo\na) Item', levels: new Map([[1, 1]]) },
    { column: 1, span: 1, text: '☑ Feito\n☐ Fazer' },
  ]] }
  for (const highlight of ['cell', 'text', 'both'] as const) {
    for (const shade of [true, false]) {
      const table = imageTableNode(schema, grid, true, shade, { highlight, lists: 'native' })
      const [left, right] = table.firstChild!.content.content
      expect(!!left.attrs.backgroundColor).toBe(shade && highlight !== 'text')
      if (left.attrs.backgroundColor) {
        expect(cellTextTone(left.attrs.backgroundColor)).toBe('auto')
        expect(left.attrs.backgroundColor).not.toBe(right.attrs.backgroundColor)
      }
      expect(table.rangeHasMark(0, table.content.size, schema.marks.highlight)).toBe(shade && highlight !== 'cell')
      expect(schema.marks.bold.isInSet(left.firstChild!.lastChild!.marks)).toBeDefined()
      expect(left.lastChild!.type.name).toBe('orderedList')
      expect(right.firstChild!.type.name).toBe('taskList')
      const doc = schema.topNodeType.createChecked(null, table)
      doc.check()
      expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
    }
  }
  const plain = imageTableNode(schema, grid, false, false, { lists: 'remove' })
  expect(plain.firstChild!.child(0).textBetween(0, plain.firstChild!.child(0).content.size, '', '\n')).toBe('Material\nTítulo\nItem')
  expect(plain.firstChild!.child(1).textContent).toBe('FeitoFazer')
})
