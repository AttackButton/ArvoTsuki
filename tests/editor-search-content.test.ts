import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { clearSearchMatches, editorMatches, editorSearchEntries, editorSearchText, SearchHighlights,
  showSearchMatches } from '../src/editor/search'

const asset = '../assets/11111111-1111-1111-1111-111111111111'
const note = 'arvotsuki://note/11111111-1111-1111-1111-111111111111'
const video = 'https://www.youtube.com/watch?v=jQZ12jmwx7w&t=191s'
const card = '[![Aula de revisão](https://i.ytimg.com/vi/jQZ12jmwx7w/hqdefault.jpg)](' + video + ')'
const figure = (type: string, href: string, label: string) =>
  '<figure data-notarium="' + type + '"><a href="' + href + '">' + label + '</a></figure>'

it('busca a legenda e o TeX por padrão, mantendo o destino oculto e os metadados fora da busca comum', () => {
  const doc = parseDocument([
    '---\nassunto: particular\n---',
    'Veja [a **ori**gem](https://example.org/oculto) e $x^2$ na ![Ilustração](' + asset + '.png).',
    card, figure('media', asset + '.mp4', 'Demonstração'), figure('document', asset + '.pdf', 'Guia'),
    '$$\ny = x + 1\n$$',
  ].join('\n\n'))
  const draft = editorSearchText(doc)
  for (const term of ['particular', 'oculto', 'thumbnail', '11111111', 'jQZ12jmwx7w']) {
    expect(editorMatches(doc, term)).toEqual([])
    expect(draft).not.toContain(term)
  }
  expect(editorMatches(doc, 'oculto', ['web'])).toHaveLength(1)
  expect(editorMatches(doc, 'origem')).toHaveLength(1)
  for (const title of ['x^2', 'Ilustração', 'Aula de revisão', 'Demonstração', 'Guia', 'y = x + 1']) {
    expect(draft).toContain(title)
    const [hit] = editorMatches(doc, title)
    expect(hit.card).toBe(true)
    expect(doc.nodeAt(hit.from)?.isAtom).toBe(true)
    expect(hit.to).toBe(hit.from + 1)
  }
})

it('mantém as posições antes e depois dos objetos e não divide fórmulas em vários resultados', () => {
  const doc = parseDocument('Ação $x+x+x$ e ![esquema comprido](' + asset + '.png) A**çã**o final.')
  const matches = editorMatches(doc, 'ACAO')
  expect(matches.map(({ from, to }) => doc.textBetween(from, to))).toEqual(['Ação', 'Ação'])
  expect(editorMatches(doc, 'x')).toHaveLength(1)
  const [span] = editorMatches(doc, 'comprido acao')
  expect(doc.nodeAt(span.from)?.type.name).toBe('image')
  expect(doc.textBetween(span.from, span.to)).toBe(' Ação')
  expect(editorMatches(doc, 'esquema', ['text'])).toEqual([])
})

it('enumera mídias por ocorrência, une tipos da mesma mídia e conserva os rascunhos serializáveis', () => {
  const doc = parseDocument([
    card, figure('media', asset + '.mkv', 'Arquivo local'), card,
    figure('media', asset + '.mp3', 'Áudio da aula'),
    '[![Bandeira](' + asset + '.png)](https://exemplo.org/bandeira)',
    '[Ouvir](https://open.spotify.com/episode/1234567890123456789012)',
    'https://example.org/direto.pdf [Des**ti**no](' + note + ')',
    '`https://example.org/ignorar.pdf`',
  ].join('\n\n'))
  const entries = editorSearchEntries(doc)
  expect(structuredClone(entries)).toEqual(entries)
  expect(entries.filter(item => item.kinds.includes('youtube')).map(item => item.href)).toEqual([video, video])
  expect(editorMatches(doc, '', ['youtube', 'video'])).toHaveLength(3)
  expect(editorMatches(doc, '', ['audio', 'spotify'])).toHaveLength(2)
  expect(editorMatches(doc, '', ['image'])).toHaveLength(1)
  expect(editorMatches(doc, '', ['web', 'image'])).toHaveLength(5)
  expect(editorMatches(doc, '', ['pdf'])).toHaveLength(1)
  const [link] = editorMatches(doc, '', ['note'])
  expect(doc.textBetween(link.from, link.to)).toBe('Destino')
  const [second] = editorMatches(doc, 'revisao', ['youtube'], 1)
  expect(second).toEqual(editorMatches(doc, '', ['video'])[2])
  expect(editorMatches(doc, 'revisao', ['youtube'], 2)).toEqual([])
})

it('seleciona somente a ocorrência pedida sem iniciar um player nem abrir o site', () => {
  const doc = parseDocument([card, figure('media', asset + '.mp4', 'Vídeo'),
    figure('website', 'https://example.org', 'Site'), card].join('\n\n'))
  const editor = new Editor({ extensions: [...editorExtensions(), SearchHighlights], content: doc.toJSON() })
  try {
    const hits = editorMatches(editor.state.doc, '', ['video', 'web'])
    expect(hits).toHaveLength(4)
    for (const index of [3, 2, 1, 0]) {
      showSearchMatches(editor, hits, index)
      expect(editor.state.selection.from).toBe(hits[index].from)
      expect(editor.view.dom.querySelectorAll('.search-hit-current')).toHaveLength(1)
      expect(editor.view.dom.querySelector('video, audio, iframe, webview')).toBeNull()
    }
  } finally { editor.destroy() }
})

it('percorre as células de uma tabela, seleciona objetos inteiros sem termo e conserva o documento', () => {
  const doc = parseDocument([
    'Ação fora da tabela.',
    '| Coluna | Valor |\n| --- | --- |\n| Aç**ão** e ação | $x^2$ |',
    '<table><tr><td><p>Ação da segunda tabela</p></td></tr></table>',
    'Outra fórmula $x^2$',
  ].join('\n\n'))
  const editor = new Editor({ extensions: [...editorExtensions(), SearchHighlights], content: doc.toJSON() })
  try {
    const before = serializeMarkdown(editor.state.doc)
    expect(editorMatches(doc, 'acao', ['text'])).toHaveLength(1)
    expect(editorMatches(doc, 'acao', ['table'])).toHaveLength(3)
    expect(editorMatches(doc, 'acao', ['table'], 0)).toHaveLength(2)
    const second = editorMatches(doc, 'acao', ['table'], 1)
    expect(second).toHaveLength(1)
    showSearchMatches(editor, second, 0)
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    expect(editor.state.selection.$from.parent.textContent).toContain('segunda')
    const tables = editorMatches(doc, '', ['table'])
    expect(tables).toHaveLength(2)
    showSearchMatches(editor, tables, 0)
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect((editor.state.selection as NodeSelection).node.type.name).toBe('table')
    const formulas = editorMatches(doc, 'x^2', ['formula', 'table'])
    expect(formulas).toHaveLength(2)
    showSearchMatches(editor, formulas, 0)
    expect((editor.state.selection as NodeSelection).node.type.name).toBe('inlineMath')
    expect(editor.view.dom.querySelectorAll('.search-hit')).toHaveLength(2)
    clearSearchMatches(editor)
    expect(editor.view.dom.querySelector('.search-hit')).toBeNull()
    expect(serializeMarkdown(editor.state.doc)).toBe(before)
  } finally { editor.destroy() }
})

it('filtra o arquivo ativo sem confundir a imagem com o link de destino e conserva a ocorrência da biblioteca', () => {
  const project = 'arvotsuki://project/22222222-2222-2222-2222-222222222222.psd'
  const doc = parseDocument([
    '[![Capa](' + asset + '.png)](https://example.org/consulta)',
    figure('document', project, 'Desenho vinculado'),
    '[Aula](https://example.org/aula.pdf)',
  ].join('\n\n'))
  const kinds = ['file', 'image', 'web'] as const
  const hits = editorMatches(doc, '', kinds)
  expect(hits).toHaveLength(3)
  expect(editorMatches(doc, '', kinds, undefined, 'library')).toEqual([hits[0]])
  expect(editorMatches(doc, '', kinds, undefined, 'external')).toEqual([hits[1]])
  expect(editorMatches(doc, '', kinds, undefined, 'web')).toEqual([hits[2]])
  expect(editorMatches(doc, '', kinds, 1)).toEqual([hits[1]])
})
