import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { documentLinks, LinkCountBadges, setLinkCount } from '../src/editor/link-occurrences'
import { PlainWebLinks, setWebAutoLinkEnabled } from '../src/editor/plain-web-links'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { readSearchDocument } from '../electron/search-document'
import { editorSearchEntries } from '../src/editor/search-content'
import { structuredTextSlice } from '../src/editor/clipboard-structured-text'
import { canConvertTextToWebLinks, canConvertWebLinksToText, convertTextToWebLinks, convertWebLinksToText } from '../src/editor/selection-web-links'
import { mountSplit, reflectEdit } from '../src/editor/split-editors'
import { pickAxis } from '../src/editor/table-ranges'
import { noteLink } from '../src/shared/note-link'

let editor: Editor
afterEach(() => editor?.destroy())
const internal = noteLink('01999999-0000-4000-8000-000000000013')
const href = 'https://example.org/guia'
const alias = (name: string) => '<a href="' + href + '">' + name + '</a>'

function open(content: string, automatic = true) {
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks.configure({ enabled: automatic })], content })
  return editor.state.doc
}

function convert() {
  const { state } = editor
  expect(canConvertWebLinksToText(state)).toBe(true)
  expect(editor.state.doc).toBe(state.doc)
  expect(convertWebLinksToText(state, editor.view.dispatch)).toBe(true)
  expect(editor.state.doc.textContent).toBe(state.doc.textContent)
  expect(canConvertWebLinksToText(editor.state)).toBe(false)
  return editor.state.doc
}

function roundTrip() {
  const { doc, schema } = editor.state
  const reopened = parseDocument(serializeMarkdown(doc), schema)
  expect(reopened.eq(doc)).toBe(true)
  return reopened
}

it('mantém o texto pesquisável sem indexar de novo a URL removida ou perder a escolha ao colar', () => {
  open('<p>Guia: ' + alias('https://example.org/<strong>guia</strong>') + ' e ' + alias('Mapa') + '</p>')
  editor.commands.setTextSelection({ from: 7, to: 7 + href.length })
  const doc = convert()
  const markdown = serializeMarkdown(doc)
  const disk = readSearchDocument(markdown)
  expect(disk.text).toContain(href)
  expect(disk.entries).toEqual(editorSearchEntries(roundTrip()))
  expect(disk.entries.filter(entry => entry.href).map(entry => entry.text)).toEqual(['Mapa'])
  const html = editor.getHTML()
  expect(sanitizeClipboardHTML(html)).toContain('data-notarium-no-auto-link="true"')
  expect(sanitizeClipboardHTML('<div data-notarium-no-auto-link="true"><span data-notarium-no-auto-link="x">A</span></div>'))
    .not.toContain('data-notarium-no-auto-link')
  editor.commands.clearContent()
  editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  expect(documentLinks(roundTrip()).map(link => link.label)).toEqual(['Mapa'])
  expect(editor.view.dom.querySelector('strong')?.textContent).toBe('guia')
})

it('atualiza a aparência dos endereços e suas contagens sem gravar alterações ou desativar notas', () => {
  editor = new Editor({
    extensions: [...editorExtensions(), PlainWebLinks, LinkCountBadges],
    content: '<p>' + href + ' ' + internal + ' ' + alias('Mapa') + '</p>',
  })
  const doc = editor.state.doc
  setLinkCount(editor.view, 3)
  const count = () => editor.view.dom.querySelectorAll('.link-occurrence-count').length
  expect(count()).toBe(3)
  setWebAutoLinkEnabled(editor.view, false)
  expect(count()).toBe(2)
  expect(Array.from(editor.view.dom.querySelectorAll('a'), a => a.textContent)).toEqual([internal, 'Mapa'])
  setWebAutoLinkEnabled(editor.view, true)
  expect(count()).toBe(3)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it.each([
  'URL\tNota\nwww.exemplo.org\tTexto',
  '| URL | Nota |\n| --- | --- |\n| www.exemplo.org | [Mapa](https://example.org/guia) |',
])('a colagem de tabelas respeita os links explícitos e a preferência para URLs avulsas (%s)', source => {
  open('<p></p>', false)
  const data = { getData: (type: string) => type === 'text/plain' ? source : '' } as DataTransfer
  const slice = structuredTextSlice(data, editor.state.selection.$from, { autoLinkWebUrls: false })!
  editor.view.dispatch(editor.state.tr.replaceSelection(slice))
  expect(editor.view.dom.querySelector('table')?.textContent).toContain('www.exemplo.org')
  expect(Array.from(editor.view.dom.querySelectorAll('a'), a => a.textContent)).toEqual(source.includes('[Mapa]') ? ['Mapa'] : [])
  roundTrip()
})

it('não oferece a ação no cursor, ao lado do endereço, em objetos ou em links internos e de e-mail', () => {
  const doc = open('<p>A ' + href + ' B</p><p>' + alias('<img src="https://example.org/a.png">') +
    '<a href="' + internal + '">Nota</a> ' + internal + ' <a href="mailto:oi@example.org">E-mail</a></p>' +
    '<pre><code>https://example.org/codigo</code></pre>')
  const second = doc.firstChild!.nodeSize + 1
  editor.commands.setTextSelection(6)
  expect(canConvertWebLinksToText(editor.state)).toBe(false)
  editor.commands.setTextSelection({ from: 1, to: 3 })
  expect(canConvertWebLinksToText(editor.state)).toBe(false)
  editor.commands.setNodeSelection(second)
  expect(canConvertWebLinksToText(editor.state)).toBe(false)
  editor.commands.setTextSelection({ from: second, to: doc.content.size - 1 })
  expect(convertWebLinksToText(editor.state, editor.view.dispatch)).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('mantém objetos entre parágrafos, estilos, seleção invertida e destinos internos, com um único desfazer', () => {
  const doc = open('<p>Antes ' + alias('<strong>Mapa</strong>') + ' ' + alias('<img src="https://example.org/a.png" alt="A">') + '</p>' +
    '<figure data-video-id="dQw4w9WgXcQ" data-title="Aula"></figure>' +
    '<p>Veja https://www.example.org/<em>guia</em> e <a href="' + internal + '">Nota</a>.</p>')
  const selection = TextSelection.create(doc, doc.content.size - 1, 3)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const result = convert()
  expect(result.child(1).type.name).toBe('youtubeCard')
  expect(result.child(1).eq(doc.child(1))).toBe(true)
  expect(result.firstChild!.lastChild!.eq(doc.firstChild!.lastChild!)).toBe(true)
  expect(editor.view.dom.querySelector('strong')?.textContent).toBe('Mapa')
  expect(editor.view.dom.querySelector('em')?.textContent).toBe('guia')
  expect(documentLinks(roundTrip()).map(l => l.href)).toEqual([href, expect.stringContaining('youtube.com'), internal])
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(result)).toBe(true)
})

it('remove só a parte selecionada de um alias e conserva a formatação sem marca adicional', () => {
  open('<p>' + alias('AB<strong>CD</strong>EF') + '</p>')
  editor.commands.setTextSelection({ from: 2, to: 6 })
  const result = convert()
  expect(result.nodeAt(2)!.marks).toHaveLength(0)
  expect(result.nodeAt(3)!.marks.map(mark => mark.type.name)).toEqual(['bold'])
  expect(documentLinks(roundTrip()).map(l => [l.label, l.href])).toEqual([['A', href], ['F', href]])
})

it('conserva a quebra de linha de um rótulo sem deixar um link vazio entre as palavras', () => {
  open('<p>' + alias('Mapa<br>da cidade') + '</p>')
  editor.commands.selectAll()
  expect(convert().firstChild!.child(1).type.name).toBe('hardBreak')
  expect(documentLinks(roundTrip())).toEqual([])
})

it('conserva o destino original nos intervalos não selecionados de um único endereço automático', () => {
  const original = open('<p>' + href + '</p>')
  const selection = DisjointTextSelection.create(original, [{ from: 2, to: 4 }, { from: 9, to: 15 }], 15, true)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  convert()
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(documentLinks(roundTrip()).map(l => [l.label, l.href])).toEqual([
    [href.slice(0, 1), href], [href.slice(3, 8), href], [href.slice(14), href],
  ])
})

it('evita reativar URLs em rótulos formatados mesmo quando a detecção automática não está ativa', () => {
  open('<p>' + alias('Clique em http://<strong>exemplo</strong>.org.') + '</p>', false)
  editor.commands.selectAll()
  const result = convert()
  expect(result.firstChild!.firstChild!.marks).toHaveLength(0)
  expect(result.firstChild!.lastChild!.marks).toHaveLength(0)
  expect(documentLinks(roundTrip())).toEqual([])
  setWebAutoLinkEnabled(editor.view, true)
  expect(editor.view.dom.querySelector('a')).toBeNull()
})

it('suprime apenas o endereço selecionado após alternar a preferência, preservando os vizinhos e a pontuação', () => {
  const start = 'https://www.primeiro.org, '
  const end = '. Veja também http://ultimo.org!'
  open('<p>' + start + href + end + '</p>', false)
  editor.commands.setTextSelection({ from: 1 + start.length, to: 2 + start.length + href.length })
  expect(canConvertWebLinksToText(editor.state)).toBe(false)
  setWebAutoLinkEnabled(editor.view, true)
  const result = convert()
  expect(result.nodeAt(1 + start.length + href.length)!.marks).toHaveLength(0)
  setWebAutoLinkEnabled(editor.view, false)
  expect(editor.view.dom.querySelector('a')).toBeNull()
  setWebAutoLinkEnabled(editor.view, true)
  expect(Array.from(editor.view.dom.querySelectorAll('a'), a => a.textContent))
    .toEqual(['https://www.primeiro.org', 'http://ultimo.org'])
  expect(documentLinks(roundTrip()).map(l => l.href)).toEqual(['https://www.primeiro.org', 'http://ultimo.org'])
})

it('permite vincular manualmente uma URL convertida em texto comum', () => {
  open('<p>' + href + '</p>')
  editor.commands.selectAll()
  convert()
  const newHref = 'https://outro.org/'
  expect(editor.commands.setLink({ href: newHref })).toBe(true)
  const reopened = roundTrip()
  expect(reopened.nodeAt(1)!.marks.map(mark => mark.type.name)).toEqual(['link'])
  expect(documentLinks(reopened)).toMatchObject([{ href: newHref, label: href }])
})

it('respeita linhas escolhidas separadamente mesmo com cursor nativo recolhido', () => {
  const original = open('<p>' + alias('A') + '</p><p>' + alias('B') + '</p><p>' + href + '</p>')
  editor.view.dispatch(setPickedLines(editor.state.tr, [6, 0]))
  expect(editor.state.selection.empty).toBe(true)
  convert()
  expect(pickedLinePositions(editor.state)).toEqual([6, 0])
  expect(documentLinks(roundTrip()).map(l => l.label)).toEqual(['B'])
  editor.commands.undo()
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(pickedLinePositions(editor.state)).toEqual([6, 0])
})

it('respeita as células de uma coluna e as colunas escolhidas separadamente', () => {
  const cell = (name: string) => '<td>' + alias(name) + '</td>'
  const doc = open('<table><tr>' + ['A', 'B', 'C'].map(cell).join('') + '</tr>' +
    '<tr>' + ['D', 'E', 'F'].map(cell).join('') + '</tr></table>')
  const { map } = TableMap.get(doc.firstChild!)
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(doc, 1 + map[1], 1 + map[4])))
  convert()
  expect(documentLinks(roundTrip()).map(l => l.label)).toEqual(['A', 'C', 'D', 'F'])
  editor.commands.undo()
  pickAxis(editor.view, { tablePos: 0, row: 0, column: 0 }, 'column', [0, 2])
  convert()
  expect(documentLinks(roundTrip()).map(l => l.label)).toEqual(['B', 'E'])
})

function linkSelection() {
  const { state } = editor
  expect(canConvertTextToWebLinks(state)).toBe(true)
  expect(convertTextToWebLinks(state)).toBe(true)
  expect(editor.state.doc).toBe(state.doc)
  expect(convertTextToWebLinks(state, editor.view.dispatch)).toBe(true)
  expect(editor.state.doc.textContent).toBe(state.doc.textContent)
  expect(editor.state.selection.eq(state.selection)).toBe(true)
  expect(canConvertTextToWebLinks(editor.state)).toBe(false)
  return roundTrip()
}

it('converte URLs completas em links mesmo com a preferência desligada e mantém estilos, objetos e outros destinos', () => {
  const original = open('<p>Guia (https://example.org/<strong>guia</strong>). ' + alias('Mapa') + '</p>' +
    '<p>Fotos <img src="https://example.org/mapa.png"> www.example.org/<em>a</em>!</p>' +
    '<p>http://local.test:8080/x?y=1&amp;z=2, <a href="' + internal + '">Nota</a>.</p>', false)
  const selection = TextSelection.create(original, original.content.size - 1, 3)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const result = linkSelection()
  const links = Array.from(editor.view.dom.querySelectorAll('a'), a => [a.textContent, a.getAttribute('href')])
  expect(links).toEqual([[href, href], ['Mapa', href], ['www.example.org/a', 'https://www.example.org/a'],
    ['http://local.test:8080/x?y=1&z=2', 'http://local.test:8080/x?y=1&z=2'], ['Nota', internal]])
  expect(editor.view.dom.querySelector('strong')?.textContent).toBe('guia')
  expect(editor.view.dom.querySelector('em')?.textContent).toBe('a')
  expect(result.child(1).child(1).eq(original.child(1).child(1))).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(result)).toBe(true)
})

it('reverte a supressão de um endereço sem mexer no link automático vizinho', () => {
  open('<p>' + href + ' https://vizinho.test</p>')
  editor.commands.selectAll()
  expect(canConvertTextToWebLinks(editor.state)).toBe(false)
  editor.commands.setTextSelection({ from: 1, to: 1 + href.length })
  const suppressed = convert()
  editor.commands.selectAll()
  const linked = linkSelection()
  expect(linked.nodeAt(1)!.marks.map(m => m.type.name)).toEqual(['link'])
  expect(linked.firstChild!.lastChild!.marks).toEqual([])
  expect(editor.view.dom.querySelector('[data-plain-web-link]')?.textContent).toBe('https://vizinho.test')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(suppressed)).toBe(true)
})

it('permite converter manualmente www. no texto literal com detecção automática ligada', () => {
  open('<p>Veja WWW.example.org/guia.</p>')
  expect(canConvertTextToWebLinks(editor.state)).toBe(false)
  editor.commands.selectAll()
  linkSelection()
  expect(editor.view.dom.querySelector('a')?.getAttribute('href')).toBe('https://WWW.example.org/guia')
})

it('mantém o índice da nota em disco e no editor de acordo com a conversão de www.', () => {
  const shorthand = 'www.example.org/guia'
  open('<p>' + shorthand + ' e ' + href + '</p>')
  function check(destinations: string[]) {
    const doc = roundTrip()
    const disk = readSearchDocument(serializeMarkdown(doc))
    expect(disk.text).toContain(shorthand)
    expect(documentLinks(doc).map(link => link.href)).toEqual(destinations)
    expect(disk.entries.filter(entry => entry.href).map(entry => entry.href)).toEqual(destinations)
  }
  check([href])
  editor.commands.setTextSelection({ from: 1, to: 1 + shorthand.length })
  linkSelection()
  check(['https://' + shorthand, href])
  convert()
  check([href])
})

it('só valida o host após a triagem e ignora o destino inválido em uma seleção mista', () => {
  const original = open('<p>https://[:::]/guia</p>', false)
  editor.commands.selectAll()
  expect(canConvertTextToWebLinks(editor.state)).toBe(true)
  expect(convertTextToWebLinks(editor.state, editor.view.dispatch)).toBe(false)
  expect(editor.state.doc).toBe(original)
  editor.commands.setContent('<p>https://[:::]/guia e ' + href + '</p>')
  editor.commands.selectAll()
  expect(convertTextToWebLinks(editor.state, editor.view.dispatch)).toBe(true)
  expect(documentLinks(roundTrip()).map(link => link.href)).toEqual([href])
})

it('recusa URLs incompletas e trechos que pertencem a outras palavras, emails ou endereços', () => {
  const original = open('<p>' + href + '/fim pessoa@www.example.org palavrahttps://example.org https://a.org/?q=' + href + '</p>', false)
  const select = (label: string, last = false) => {
    const from = 1 + (last ? original.textContent.lastIndexOf(label) : original.textContent.indexOf(label))
    editor.commands.setTextSelection({ from, to: from + label.length })
    expect(canConvertTextToWebLinks(editor.state)).toBe(false)
    expect(convertTextToWebLinks(editor.state, editor.view.dispatch)).toBe(false)
  }
  select(href)
  select('https://example')
  select('www.example.org')
  select('https://example.org', true)
  select(href, true)
  expect(editor.state.doc).toBe(original)
})

it('ignora código parcial ou integral, links explícitos, endereços internos e esquemas inválidos', () => {
  const original = open('<p>' + alias(href) + ' ' + internal + ' <code>www.example.org</code> ' +
    'https://example.org/<code>código</code> https://user:senha@example.org ftp://www.example.org ' +
    'www.sozinho https:///site.org https://.org https://exemplo.org:99999</p>' +
    '<pre><code>http://outro.org</code></pre>', false)
  editor.commands.selectAll()
  expect(canConvertTextToWebLinks(editor.state)).toBe(false)
  expect(convertTextToWebLinks(editor.state, editor.view.dispatch)).toBe(false)
  expect(editor.state.doc).toBe(original)
})

it('respeita as lacunas de uma seleção descontínua e as linhas marcadas com Ctrl', () => {
  const original = open('<p>' + href + ' ' + href + ' ' + href + '</p><p>' + href + '</p><p>' + href + '</p>', false)
  const first = original.child(0)
  const last = 1 + first.content.size
  const selection = DisjointTextSelection.create(original, [{ from: 1, to: 1 + href.length },
    { from: last - href.length, to: last }], last, true)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  expect(linkSelection().firstChild!.child(1).marks).toEqual([])
  expect(editor.view.dom.querySelectorAll('a')).toHaveLength(2)
  editor.commands.undo()
  const picked = [first.nodeSize + original.child(1).nodeSize, 0]
  editor.commands.setTextSelection(1)
  editor.view.dispatch(setPickedLines(editor.state.tr, picked))
  const linked = linkSelection()
  expect(pickedLinePositions(editor.state)).toEqual(picked)
  expect(linked.child(1).eq(original.child(1))).toBe(true)
  expect(editor.view.dom.querySelectorAll('a')).toHaveLength(4)
})

it('converte apenas as URLs das colunas escolhidas por margem', () => {
  open('<table><tr>' + '<td>www.example.org</td>'.repeat(3) + '</tr></table>', false)
  pickAxis(editor.view, { tablePos: 0, row: 0, column: 0 }, 'column', [0, 2])
  linkSelection()
  expect(Array.from(editor.view.dom.querySelectorAll('td'), cell => !!cell.querySelector('a'))).toEqual([true, false, true])
})

it('faz a triagem sem construir URLs e agrupa mil links em uma única etapa de edição', () => {
  const original = open('<p>' + Array.from({ length: 1000 }, (_, i) => href + '/' + i).join(' ') + '</p>', false)
  editor.commands.selectAll()
  const { state } = editor
  const url = vi.spyOn(globalThis, 'URL')
  try {
    expect(canConvertTextToWebLinks(state)).toBe(true)
    expect(canConvertWebLinksToText(state)).toBe(false)
    expect(url).not.toHaveBeenCalled()
  } finally { url.mockRestore() }
  expect(convertTextToWebLinks(state, tr => {
    expect(tr.steps).toHaveLength(1)
    expect(tr.selection.eq(state.selection)).toBe(true)
    expect(tr.doc.textContent).toBe(original.textContent)
    expect(tr.doc.firstChild!.content.content.filter(n => n.marks.length)).toHaveLength(1000)
  })).toBe(true)
})

it('preserva o cursor de outra divisão da mesma nota ao converter e desfazer um lote', () => {
  const original = open('<p>' + ('www.example.org/guia texto ').repeat(70) + '</p>')
  const other = new Editor({ element: null, extensions: [...editorExtensions(), PlainWebLinks] })
  try {
    mountSplit(other, editor)
    const caret = 1 + original.textContent.indexOf('texto') + 2
    other.commands.setTextSelection(caret)
    editor.on('transaction', ({ transaction }) => {
      if (transaction.docChanged) reflectEdit(other, editor.state, [transaction])
    })
    editor.commands.selectAll()
    linkSelection()
    expect(other.state.doc.eq(editor.state.doc)).toBe(true)
    expect(other.state.selection.from).toBe(caret)
    editor.commands.undo()
    expect(other.state.doc.eq(original)).toBe(true)
    expect(other.state.selection.from).toBe(caret)
    editor.commands.redo()
    expect(other.state.doc.eq(editor.state.doc)).toBe(true)
    expect(other.state.selection.from).toBe(caret)
  } finally { other.destroy() }
})

it('em lote, conserva imagem, cartão e tabela intercalados e emite uma única atualização', () => {
  const urls = Array.from({ length: 35 }, (_, i) => href + '/' + i).join(' ')
  const doc = open('<p>' + urls + ' ' + alias('<img src="https://example.org/a.png" alt="A">') + '</p>' +
    '<figure data-video-id="dQw4w9WgXcQ" data-title="Aula"></figure>' +
    '<table><tr><td><p>Exemplo</p></td></tr></table><p>' + urls + '</p>', false)
  const remove = vi.fn(), update = vi.fn()
  editor.view.dom.addEventListener('remove-objects', remove)
  editor.on('update', update)
  editor.commands.selectAll()
  linkSelection()
  expect(update).toHaveBeenCalledOnce()
  expect(remove).not.toHaveBeenCalled()
  expect(editor.state.doc.child(0).lastChild).toBe(doc.child(0).lastChild)
  expect(editor.state.doc.child(1)).toBe(doc.child(1))
  expect(editor.state.doc.child(2)).toBe(doc.child(2))
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})
