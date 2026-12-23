import { describe, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { Slice } from '@tiptap/pm/model'
import { resolvePastedFootnotes } from '../src/editor/footnote-reference'
import { markdownBlocks, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import {
  canonicalImage,
  editorExtensions,
  HIGHLIGHTS,
  sanitizeClipboardHTML,
  youtubeId,
} from '../src/editor/schema'
import { ListEditing } from '../src/editor/lists'
import { decodeMarkerGutter, encodeMarkerGutter } from '../src/editor/marker-gutter'
import { cellTextTone, normalizeTableColor } from '../src/shared/cell-color'

function stable(doc: JSONContent) {
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc })
  try {
    const expected = editor.getJSON()
    let result = serializeMarkdown(expected)
    for (let i = 0; i < 3; i++) {
      editor.commands.setContent(parseMarkdown(result))
      expect(editor.getJSON()).toEqual(expected)
      result = serializeMarkdown(editor.getJSON())
    }
    return result
  } finally {
    editor.destroy()
  }
}

it('a colagem de texto interno preserva espaços sem importar o contexto do esquema', () => {
  const html = sanitizeClipboardHTML('<p data-pm-slice="1 1 []">  Um  dois</p>' +
    '<h2 data-pm-slice="1 1 []">  Título</h2>' +
    '<p data-pm-slice=\'1 1 ["heading",{"level":3}]\'>Outro</p>' +
    '<span data-pm-slice="1 1 []">Fora</span>')
  const body = new DOMParser().parseFromString(html, 'text/html').body
  expect([...body.querySelectorAll('[data-pm-slice]')].map(node => node.textContent))
    .toEqual(['  Um  dois', '  Título'])
  expect(body.textContent).toBe('  Um  dois  TítuloOutroFora')
})

describe('Markdown canônico', () => {
  it('lê chamadas repetidas de rodapé e grava uma única definição ao fim da nota', () => {
    const input = '[^fonte]: Veja a primeira edição.\n\nTexto[^fonte] e outra menção[^fonte].'
    const doc = parseMarkdown(input)
    expect(doc.content).toHaveLength(1)
    const refs = doc.content![0].content!.filter(node => node.type === 'footnoteReference')
    expect(refs).toHaveLength(2)
    expect(refs[0].attrs).toEqual({ id: 'fonte', text: 'Veja a primeira edição.' })
    expect(stable(doc)).toBe('Texto[^fonte] e outra menção[^fonte].\n\n[^fonte]: Veja a primeira edição.\n')
  })

  it('leva todo o texto do rodapé em Markdown, em HTML rico e na colagem interna', () => {
    const id = 'fn-abc'
    const text = 'Primeira linha.\n\nOutra com **asteriscos**, https://arvotsuki.test, "aspas" e <imagem>.'
    const ref = { type: 'footnoteReference', attrs: { id, text } }
    for (const attrs of [{}, { textAlign: 'center' }]) {
      const doc = { type: 'doc', content: [{ type: 'paragraph', attrs, content: [{ type: 'text', text: 'Nota' }, ref] }] }
      const markdown = stable(doc)
      expect(markdown).toContain('[^fn-abc]:')
      const editor = new Editor({ extensions: editorExtensions(), content: doc })
      try {
        const saved = editor.getJSON()
        editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
        expect(editor.getJSON()).toEqual(saved)
      } finally { editor.destroy() }
    }
  })

  it('conserva a fonte de rodapés sem chamada, duplicados, complexos ou citados em um bloco incompatível', () => {
    for (const source of [
      '[^unused]: Texto órfão.',
      'Texto[^x].\n\n[^x]: Primeiro.\n\n[^X]: Outro.',
      'Texto[^x].\n\n[^x]: Uma **definição com marcação**.',
      'Texto[^x].\n\n[^x]: Um [https://exemplo.test](https://exemplo.test).',
      'Outra chamada[^x].\n\n<kbd>Chamada</kbd>[^x].\n\n[^x]: Corpo necessário.',
    ]) expect(stable(parseMarkdown(source)).trimEnd()).toBe(source)
  })

  it('edita um novo rodapé numa página que também contém chamadas preservadas', () => {
    const source = '<kbd>Chamada</kbd>[^x].\n\n[^x]: Corpo antigo.\n\nMais texto[^novo].\n\n[^novo]: Corpo novo.'
    const doc = parseMarkdown(source)
    expect(doc.content!.map(node => node.type)).toEqual(['rawMarkdown', 'rawMarkdown', 'paragraph'])
    expect(stable(doc).trimEnd()).toBe(source)
  })

  it('conserva texto literal, espaços e várias quebras escritos na caixa de rodapé', () => {
    for (const text of ['  um  ', 'linha 1\n\n\nlinha 2', 'www.exemplo.test e nome@exemplo.test',
      '<tag>\n# alínea', 'a\n- b\n1. c', '\n antes\n\n']) {
      const ref = { type: 'footnoteReference', attrs: { id: 'fn-texto', text } }
      expect(stable({ type: 'doc', content: [{ type: 'paragraph', content: [ref] }] })).toContain('[^fn-texto]:')
    }
  })

  it('distingue documentos diferentes que usam o rótulo 1 e mantém chamadas repetidas ligadas ao mesmo texto ao colar', () => {
    const first = new Editor({ extensions: editorExtensions(), content: parseMarkdown('A[^1].\n\n[^1]: Fonte A') })
    const other = new Editor({ extensions: editorExtensions(), content: parseMarkdown('B[^1] e C[^1].\n\n[^1]: Fonte B') })
    try {
      const incoming = first.schema.nodeFromJSON(other.getJSON())
      const slice = resolvePastedFootnotes(new Slice(incoming.content, 0, 0), first.state.doc)
      first.view.dispatch(first.state.tr.replaceRange(first.state.doc.content.size, first.state.doc.content.size, slice))
      const notes: string[] = []
      first.state.doc.descendants(node => { if (node.type.name === 'footnoteReference') notes.push(node.attrs.id) })
      expect(notes[0]).toBe('1')
      expect(notes[1]).toMatch(/^fn-[0-9a-f-]{36}$/)
      expect(notes[2]).toBe(notes[1])
      expect(stable(first.getJSON())).toContain('[^' + notes[1] + ']: Fonte B')
    } finally { first.destroy(); other.destroy() }
  })

  it('recupera ambas as definições de um bloco HTML com rótulos reutilizados para conteúdos diferentes', () => {
    const doc = parseMarkdown('<p><sup data-footnote-id="1" data-footnote-text="A"></sup> e ' +
      '<sup data-footnote-id="1" data-footnote-text="B"></sup></p>')
    const notes = doc.content![0].content!.filter(node => node.type === 'footnoteReference')
    expect(notes.map(node => node.attrs?.text)).toEqual(['A', 'B'])
    expect(notes[0].attrs?.id).not.toBe(notes[1].attrs?.id)
    expect(stable(doc)).toContain('[^1]: A')
  })

  it('normaliza cores portáteis de células e escolhe contraste inclusive para fundos translúcidos', () => {
    for (const [source, hex] of [
      ['#AbC', '#aabbcc'], ['#aBC8', '#aabbcc88'], ['#abcdefFF', '#abcdef'],
      ['RebeccaPurple', '#663399'], ['rgb(100% 0% 0% / 50%)', '#ff000080'],
      ['hsl(.5turn 100% 50%)', '#00ffff'], ['transparent', '#00000000'],
    ]) expect(normalizeTableColor(source)).toBe(hex)
    for (const value of ['currentColor', 'inherit', 'var(--accent)', '#12345', 'constructor', 'url(image)', 'red;background:blue'])
      expect(normalizeTableColor(value)).toBeNull()
    expect(cellTextTone('#ffffcc')).toBe('dark')
    expect(cellTextTone('#331122')).toBe('light')
    expect(cellTextTone('#ff000020')).toBe('auto')
  })

  it('conserva fundos e cores de texto diferentes na abertura, gravação e cópia interna da tabela', () => {
    const source = '<table><tr><th bgcolor="000080"><span style="color:#ff9900">Nome</span></th></tr>' +
      '<tr><td style="background-color:rgba(4, 40, 50, .5)">Nota</td></tr></table>'
    const doc = parseMarkdown(source)
    const md = stable(doc)
    expect(md).toContain('<th style="background-color:#000080">')
    expect(md).toContain('<td style="background-color:#04283280">')
    expect(md).toContain('<span style="color:#ff9900">')
    const editor = new Editor({ extensions: editorExtensions(), content: doc })
    const target = new Editor({ extensions: editorExtensions() })
    try {
      expect(editor.view.dom.querySelector('th')?.dataset.cellInk).toBe('light')
      target.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
      expect(target.getJSON()).toEqual(editor.getJSON())
      target.commands.setContent(md.replaceAll(/ style="background-color:#[a-f0-9]+"/g, ''))
      expect(serializeMarkdown(target.state.doc)).toMatch(/^\|/)
    } finally { editor.destroy(); target.destroy() }
  })

  it('guarda o recuo do bloco de tabela após reabrir e copiar e volta a GFM ao retirá-lo', () => {
    const source = '<table data-table-indent="3"><tr><th>Local</th></tr><tr><td>Sul</td></tr></table>'
    const doc = parseMarkdown(source)
    expect(stable(doc)).toContain('<table data-table-indent="3">')
    const editor = new Editor({ extensions: editorExtensions(), content: doc })
    try {
      editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
      expect(editor.state.doc.firstChild?.attrs.tableIndent).toBe(3)
      const table = editor.view.dom.querySelector('table')!
      expect(table.dataset.tableIndent).toBe('3')
      expect(table.parentElement?.style.paddingInlineStart).toContain('clamp(')
      editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableIndent', 0))
      expect(table.dataset.tableIndent).toBeUndefined()
      expect(table.parentElement?.style.paddingInlineStart).toBe('')
      expect(serializeMarkdown(editor.state.doc)).toMatch(/^\|/)
    } finally { editor.destroy() }
    for (const value of ['-1', '2.5', '17']) {
      const invalid = source.replace('="3"', '="' + value + '"')
      expect(parseMarkdown(invalid).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: invalid } })
      expect(sanitizeClipboardHTML(invalid)).not.toContain('data-table-indent')
    }
  })

  it('mantém o bloco original recuperável quando o fundo ou outro estilo da célula é incompatível', () => {
    for (const attribute of ['style="background-color:var(--tom)"', 'bgcolor="javascript:foo"', 'style="background-color:red;position:fixed"']) {
      const source = '<table><tr><td ' + attribute + '>Original</td></tr></table>'
      const doc = parseMarkdown(source)
      expect(doc.content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source } })
      expect(stable(doc)).toBe(source + '\n')
    }
  })

  it('repete cartões antigos por padrão e preserva a escolha individual pelo Markdown e pelo clipboard', () => {
    const figure = '<figure data-notarium="media"><a href="https://exemplo.org/aula.mp4">Aula</a></figure>'
    expect(parseMarkdown(figure).content?.[0].attrs?.loop).toBe(true)
    const off = figure.replace('><a', ' data-loop="false"><a')
    const frozen = parseMarkdown(off)
    expect(frozen.content?.[0].attrs?.loop).toBe(false)
    expect(stable(frozen)).toBe(off + '\n')
    const editor = new Editor({ extensions: editorExtensions(), content: sanitizeClipboardHTML(off) })
    try { expect(editor.state.doc.firstChild?.attrs.loop).toBe(false) } finally { editor.destroy() }
    const unknown = off.replace('data-loop="false"', 'data-loop="talvez"')
    expect(parseMarkdown(unknown).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: unknown } })
  })
  it('preserva o modo de exibição por ocorrência ao abrir, salvar e colar uma imagem ou cartão', () => {
    for (const mode of ['auto', 'click', 'file']) {
      const image = '<img src="https://exemplo.org/a.gif" alt="Quadros" data-playback-mode="' + mode + '">'
      const audio = '<figure data-notarium="media" data-playback-mode="' + mode + '"><a href="https://exemplo.org/a.mp3">A</a></figure>'
      const doc = parseMarkdown(image + '\n\n' + audio)
      const md = stable(doc)
      expect(md.match(/data-playback-mode=/g)).toHaveLength(2)
      expect(doc.content?.[0]?.content?.[0]?.attrs?.playbackMode).toBe(mode)
      expect(doc.content?.[1]?.attrs?.playbackMode).toBe(mode)
      const editor = new Editor({ extensions: editorExtensions(), content: sanitizeClipboardHTML('<p>' + image + '</p>' + audio) })
      try {
        expect(editor.state.doc.firstChild?.firstChild?.attrs).toMatchObject({ src: 'https://exemplo.org/a.gif', playbackMode: mode })
        expect(editor.state.doc.child(1).attrs).toMatchObject({ src: 'https://exemplo.org/a.mp3', playbackMode: mode })
      } finally { editor.destroy() }
    }
    for (const html of ['<img src="https://exemplo.org/a.gif" data-playback-mode="futuro">',
      '<figure data-notarium="media" data-playback-mode="futuro"><a href="https://exemplo.org/a.mp3">A</a></figure>']) {
      expect(parseMarkdown(html).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: html } })
    }
  })
  it('preserva a origem da cópia offline e o hiperlink externo independente da imagem', () => {
    const origin = 'https://cdn.exemplo.org/mapa.jpg?t=1&f=2'
    const href = 'https://exemplo.org/artigo'
    const image = '../assets/11111111-1111-1111-1111-111111111111.jpg'
    const audio = '../assets/22222222-2222-2222-2222-222222222222.m4a'
    const source = new Editor({ extensions: editorExtensions(), content: {
      type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'image', attrs: { src: image, alt: 'Mapa', sourceUrl: origin },
          marks: [{ type: 'link', attrs: { href } }] }] },
        { type: 'mediaFile', attrs: { src: audio, name: 'Comentário', sourceUrl: 'https://cdn.exemplo.org/voz.m4a' } },
      ],
    } })
    const target = new Editor({ extensions: editorExtensions() })
    try {
      const markdown = stable(source.getJSON())
      expect(markdown).toContain('data-source-url="https://cdn.exemplo.org/mapa.jpg?t=1&amp;f=2"')
      expect(markdown).toContain('data-source-url="https://cdn.exemplo.org/voz.m4a"')
      target.view.pasteHTML(source.getHTML(), new Event('paste') as ClipboardEvent)
      expect(target.getJSON()).toEqual(source.getJSON())
      expect(target.state.doc.firstChild!.firstChild!.marks[0].attrs.href).toBe(href)
    } finally { target.destroy(); source.destroy() }
  })

  it('recupera Markdown original e remove origens inválidas ao colar HTML', () => {
    for (const html of [
      '<img src="../assets/11111111-1111-1111-1111-111111111111.png" data-source-url="file:///tmp/image">',
      '<img src="https://example.org/imagem.gif" data-source-url="https://other.example/">',
      '<figure data-notarium="media" data-source-url="javascript:alert(1)"><a href="../assets/11111111-1111-1111-1111-111111111111.mp3">Voz</a></figure>',
    ]) {
      expect(parseMarkdown(html).content?.[0].type).toBe('rawMarkdown')
      expect(sanitizeClipboardHTML(html)).not.toContain('data-source-url')
    }
  })

  it('grava áudio e vídeo em listas com nomes e endereços escapados e preserva a cópia interna', () => {
    const local = '../assets/11111111-1111-1111-1111-111111111111.m4a'
    const src = 'https://exemplo.org/aula.mkv?a=1&b=2'
    const doc: JSONContent = { type: 'doc', content: [{ type: 'mediaFile', attrs: { src, name: 'A & B <teste>' } },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' },
        { type: 'mediaFile', attrs: { src: local, name: 'Voz.m4a' } }] }] }] }
    const markdown = stable(doc)
    expect(markdown).toContain('A &amp; B &lt;teste&gt;')
    const source = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
    const target = new Editor({ extensions: editorExtensions() })
    try {
      target.view.pasteHTML(source.getHTML(), new Event('paste') as ClipboardEvent)
      expect(target.getJSON()).toEqual(source.getJSON())
    } finally { target.destroy(); source.destroy() }
  })

  it('mantém recuperável um cartão com caminho inválido ou atributos incompatíveis', () => {
    for (const figure of [
      '<figure data-notarium="media"><a href="../../segredo.mp3">Teste</a></figure>',
      '<figure data-notarium="media"><a href="javascript:exemplo.mp3">Teste</a></figure>',
      '<figure data-notarium="media"><a download href="https://cdn.example/teste.mp3">Teste</a></figure>',
    ]) {
      const doc = parseMarkdown(figure)
      expect(doc.content?.[0].type).toBe('rawMarkdown')
      expect(serializeMarkdown(doc).trim()).toBe(figure)
    }
  })
  it('preserva a árvore mista e continua a partir de um marcador de dois dígitos', () => {
    const source =
      '9. nove\n   - um\n     1. interno\n     2. próximo\n10. dez\n    - volta\n11. onze\n\n---\n\n1. independente'
    const doc = parseMarkdown(source)
    expect(doc.content?.map((n) => n.type)).toEqual(['orderedList', 'horizontalRule', 'orderedList'])
    const markdown = stable(doc)
    expect(markdown).toMatch(/10\. dez\n {4}- volta/)
    expect(markdown).toContain('11. onze')
  })
  it('preserva títulos, links, citações, tarefas, marcação inline e quebras', () => {
    const source =
      '# Estudo *em andamento*\n\n> **texto** ~~removido~~ [ligação](https://example.org)\n\n- [x] primeira\\\n  linha seguinte\n- [ ] segunda\n\n`let x`\n\n```ts\nlet y = 0\n```'
    const doc = parseMarkdown(source)
    expect(doc.content?.some((n) => n.type === 'rawMarkdown')).toBe(false)
    expect(stable(doc)).toContain('- [x]')
  })
  it('preserva estilo de caractere, recuo, alinhamento e espaços nas bordas de marcas', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { indent: 2, textAlign: 'justify' },
          content: [
            { type: 'text', text: 'a' },
            {
              type: 'text',
              text: ' palavra marcada ',
              marks: [
                { type: 'bold' },
                { type: 'underline' },
                { type: 'highlight', attrs: { color: HIGHLIGHTS[0].color } },
                {
                  type: 'textStyle',
                  attrs: { fontFamily: 'Georgia', fontSize: '18pt', color: '#ff0055' },
                },
              ],
            },
            { type: 'text', text: 'b' },
          ],
        },
      ],
    }
    const markdown = stable(doc)
    expect(markdown).toContain('data-indent="2"')
    expect(markdown).toContain('<mark')
    expect(markdown).toContain('font-size:18pt')
  })
  it('aceita marcação HTML controlada dentro do Markdown', () => {
    const doc = parseMarkdown(
      'Veja <u>**sublinhado**</u> com <mark style="background-color:#ffe082">cor</mark>.',
    )
    expect(doc.content?.[0].type).toBe('paragraph')
    expect(stable(doc)).toContain('<mark')
  })
  it('preserva blocos desconhecidos e HTML ativo como fonte inerte', () => {
    const source = '| a | b |\n|---|---|\n| <kbd>Ctrl</kbd> | 2 |\n\n<script>confirm(1)</script>'
    const doc = parseMarkdown(source)
    expect(doc.content?.map((n) => n.type)).toEqual(['rawMarkdown', 'rawMarkdown'])
    expect(stable(doc).trimEnd()).toBe(source)
  })
  it('salva uma tabela de fonte preservada que foi colocada em citação pelo editor', () => {
    const table = parseMarkdown('| X | Y |\n| - | - |\n| <kbd>X</kbd> | 2 |').content![0]
    expect(table.type).toBe('rawMarkdown')
    const doc = { type: 'doc', content: [{ type: 'blockquote', content: [table] }] }
    expect(stable(doc)).toContain('raw-markdown')
  })
  it('reabre uma tabela GFM com cabeçalhos, alinhamento, quebra e células vazias', () => {
    const source = '| **Item** | Detalhe |\n| :--- | ---: |\n| A\\|B | [Manual](https://example.org)<br>Próximo |\n| Fim |'
    const doc = parseMarkdown(source)
    const table = doc.content![0]
    expect(table.type).toBe('table')
    expect(table.content?.[0].content?.map(cell => cell.type)).toEqual(['tableHeader', 'tableHeader'])
    expect(table.content?.[1].content?.map(cell => cell.attrs?.align)).toEqual(['left', 'right'])
    expect(table.content?.[2].content).toHaveLength(2)
    expect(stable(doc)).toMatch(/^\|/)
    expect(stable({ type: 'doc', content: [{ type: 'blockquote', content: [table] }] })).toMatch(/^> \|/)
  })
  it('mantém editável a nota antiga com uma tabela explicitamente guardada como fonte literal', () => {
    const source = '<pre data-type="raw-markdown"><code>| Exemplo |&#10;| --- |</code></pre>'
    const doc = parseMarkdown(source)
    expect(doc.content?.[0].type).toBe('rawMarkdown')
    expect(stable(doc).trimEnd()).toBe(source)
  })
  it('um texto longo em uma célula não multiplica o tamanho das outras linhas no Markdown', () => {
    const source = '| Texto |\n| --- |\n| ' + 'x'.repeat(8192) + ' |\n' + '| y |\n'.repeat(60)
    const saved = stable(parseMarkdown(source))
    expect(saved.startsWith('|')).toBe(true)
    expect(saved.length).toBeLessThan(source.length + 100)
  })
  it('reabre tabelas de uma célula com ou sem cabeçalho e as medidas de linhas e colunas', () => {
    const header = parseMarkdown('| Única |\n| --- |')
    expect(header.content?.[0].content?.[0].content?.[0].type).toBe('tableHeader')
    expect(stable(header)).toMatch(/^\|/)
    const source = '<table><tr data-row-height="84"><td data-colwidth="178"><p><u>Uma</u> célula</p><p>Detalhe</p></td></tr></table>'
    const doc = parseMarkdown(source)
    const row = doc.content![0].content![0]
    expect(row.attrs?.rowHeight).toBe(84)
    expect(row.content?.[0].attrs?.colwidth).toEqual([178])
    expect(row.content?.[0].type).toBe('tableCell')
    const markdown = stable(doc)
    expect(markdown).toContain('data-row-height="84"')
    expect(markdown).toContain('data-colwidth="178"')
    expect(markdown).toContain('<u>Uma</u>')
  })
  it('reabre células HTML com listas, rowspan e larguras parciais dentro de colspan', () => {
    const source = '<table><tbody><tr><th rowspan="2">A</th><th colspan="2" data-colwidth="0,120">B</th></tr>' +
      '<tr><td><ul><li><p>Lista</p></li></ul></td><td data-colwidth="120"><b>C</b></td></tr></tbody></table>'
    const doc = parseMarkdown(source)
    expect(doc.content?.[0].type).toBe('table')
    expect(doc.content?.[0].content?.[1].content?.[0].content?.[0].type).toBe('bulletList')
    expect(stable(doc)).toContain('colspan="2" data-colwidth="0,120"')
  })
  it('preserva a largura da tabela sem fixar a de suas colunas ao salvar, reabrir e copiar', () => {
    const source = '<table data-table-width="720"><tr><th>A</th><th>B</th></tr><tr><td>Um</td><td>Dois</td></tr></table>'
    const doc = parseMarkdown(source)
    const saved = stable(doc)
    expect(saved).toContain('<table data-table-width="720">')
    expect(saved).not.toContain('data-colwidth')
    const editor = new Editor({ extensions: editorExtensions(), content: doc })
    try {
      editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
      const table = editor.state.doc.firstChild!
      expect(table.attrs.tableWidth).toBe(720)
      expect(table.firstChild!.firstChild!.attrs.colwidth).toBeNull()
    } finally { editor.destroy() }
  })
  it.each([
    '| Um |\n| --- |\n| A | B |',
    '<table data-table-width="0"><tr><td>A</td></tr></table>',
    '<table data-table-width="4097"><tr><td>A</td></tr></table>',
    '<table data-table-width="75%"><tr><td>A</td></tr></table>',
    '<table><tr><td colspan="999999999">A</td></tr></table>',
    '<table><tr><td rowspan="2">A</td></tr></table>',
    '<table><tr><td data-colwidth="20,40">A</td></tr></table>',
    '<table><tr><td>B</td><td>C</td></tr><tr><td>D</td></tr></table>',
    '<table><tr><td onclick="exemplo()">A</td></tr></table>',
    '<table><caption>Legenda não editável</caption><tr><td>A</td></tr></table>',
  ])('mantém recuperável uma tabela fora do subconjunto editável (%s)', source => {
    const doc = parseMarkdown(source)
    expect(doc.content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source } })
    expect(stable(doc).trimEnd()).toBe(source)
  })
  it('mantém metadados YAML e TOML como fonte', () => {
    for (const [open, close] of [['---', '---'], ['---', '...'], ['+++', '+++']]) {
      const source = open + '\ntitle: Nota\n' + close + '\n\n# Título'
      const doc = parseMarkdown(source)
      expect(doc.content?.map((n) => n.type)).toEqual(['rawMarkdown', 'heading'])
      expect(stable(doc).trimEnd()).toBe(source)
    }
  })
  it('preserva uma seleção formatada no meio de uma palavra e espaços significativos', () => {
    for (const word of ['mid', ' A ', ' *[&] ', '\t', '\n']) {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'pre' },
              { type: 'text', text: word, marks: [{ type: 'italic' }] },
              { type: 'text', text: 'pos' },
            ],
          },
        ],
      }
      stable(doc)
    }
  })
  it('preserva definições e links por referência usados em conjunto', () => {
    const source = '[Leia][fonte]\n\n[fonte]: https://example.org'
    expect(stable(parseMarkdown(source)).trimEnd()).toBe(source)
  })
  it('mantém listas consecutivas independentes e parágrafos vazios', () => {
    const one = parseMarkdown('1. primeiro').content![0]
    const doc = { type: 'doc', content: [one, one, { type: 'paragraph' }, { type: 'paragraph' }] }
    expect(stable(doc)).toContain('list-boundary')
  })
  it('insere e reabre cartão de vídeo como imagem com link padrão', () => {
    const id = youtubeId('https://youtu.be/dQw4w9WgXcQ')
    const doc = {
      type: 'doc',
      content: [{ type: 'youtubeCard', attrs: { videoId: id, title: 'Aula 1' } }],
    }
    expect(stable(doc).trim()).toBe('[![Aula 1](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)')
    expect(youtubeId('https://example.org/watch?v=dQw4w9WgXcQ')).toBeNull()
  })
  it('conserva o instante do link da miniatura ao abrir e gravar o Markdown', () => {
    const source = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://youtu.be/dQw4w9WgXcQ?t=3m11s)'
    const doc = parseMarkdown(source)
    expect(doc.content?.[0]).toMatchObject({ type: 'youtubeCard', attrs: { start: 191, resume: true } })
    expect(markdownBlocks(stable(doc))).toMatchObject([{
      type: 'paragraph', children: [{ type: 'link', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=191s' }],
    }])
  })
  it.each([0, 191])('salva a opção de reiniciar o cartão sem dimensões no segundo %i e conserva o link ao copiar', start => {
    const videoId = 'dQw4w9WgXcQ'
    const href = 'https://www.youtube.com/watch?v=' + videoId + (start ? '&t=191s' : '')
    const card = { type: 'youtubeCard', attrs: { videoId, title: 'Aula', start, resume: false } }
    const source = stable({ type: 'doc', content: [card] }).trim()
    expect(source).toContain('<figure data-video-id="' + videoId + '" data-resume="false">')
    const editor = new Editor({ extensions: editorExtensions(), content: sanitizeClipboardHTML(source) })
    try {
      expect(editor.state.doc.firstChild?.attrs).toMatchObject(card.attrs)
      const copied = sanitizeClipboardHTML(editor.getHTML())
      expect(copied).toContain('data-resume="false"')
      editor.commands.setContent(copied)
      expect(editor.state.doc.firstChild?.attrs).toMatchObject(card.attrs)
      expect(editor.view.dom.querySelector('figure a')?.getAttribute('href')).toBe(href)
      expect(serializeMarkdown(editor.state.doc).trim()).toBe(source)
      editor.commands.setContent(copied.replace(' data-resume="false"', ''))
      expect(editor.state.doc.firstChild?.attrs.resume).toBe(true)
      expect(serializeMarkdown(editor.state.doc)).toMatch(/^\[!\[Aula\]/)
    } finally { editor.destroy() }
  })
  it('mantém recuperável o HTML de um cartão com escolha de retomada desconhecida', () => {
    const card = { type: 'youtubeCard', attrs: { videoId: 'dQw4w9WgXcQ', title: 'Aula', resume: false } }
    const valid = stable({ type: 'doc', content: [card] }).trim()
    for (const value of ['true', '0', '', 'FALSE']) {
      const source = valid.replace('data-resume="false"', 'data-resume="' + value + '"')
      const doc = parseMarkdown(source)
      expect(doc.content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source } })
      expect(stable(doc)).toBe(source + '\n')
      expect(sanitizeClipboardHTML(source)).not.toContain('data-resume')
    }
    expect(sanitizeClipboardHTML('<p data-resume="false">Texto</p>')).toBe('<p>Texto</p>')
    expect(() => serializeMarkdown({ type: 'doc', content: [{ ...card, attrs: { ...card.attrs, resume: 'false' } }] })).toThrow()
  })
  it('preserva largura e instante do cartão de vídeo no Markdown, em lista e na cópia do editor', () => {
    const videoId = 'dQw4w9WgXcQ'
    const card = { type: 'youtubeCard', attrs: { videoId, title: 'A & B', width: 685, start: 191 } }
    const rich = stable({ type: 'doc', content: [card] }).trim()
    expect(rich).toContain('alt="A &amp; B" width="685"')
    expect(rich).toContain('watch?v=dQw4w9WgXcQ&amp;t=191s')
    expect(rich).not.toContain('data-resume')
    const nested = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem',
      attrs: { itemIndent: 2 }, content: [{ type: 'paragraph' }, card] }] }] }
    expect(stable(nested)).toContain(rich)
    const editor = new Editor({ extensions: editorExtensions(), content: { type: 'doc', content: [card] } })
    try {
      const copied = sanitizeClipboardHTML(editor.getHTML())
      editor.commands.setContent(copied)
      expect(editor.state.doc.firstChild?.attrs).toMatchObject(card.attrs)
      editor.commands.setContent(sanitizeClipboardHTML(rich))
      expect(editor.state.doc.firstChild?.attrs).toMatchObject(card.attrs)
      const mismatched = rich.replace('<figure ', '<figure start="42" ').replace('watch?v=dQw4w9WgXcQ', 'watch?v=aqz-KE-bpKQ')
      editor.commands.setContent(sanitizeClipboardHTML(mismatched))
      expect(editor.state.doc.firstChild?.attrs.start).toBe(0)
    } finally { editor.destroy() }
    for (const incompatible of [rich.replace('width="685"', 'width="-3"'), rich.replace('t=191s', 't=-1')])
      expect(parseMarkdown(incompatible).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: incompatible } })
  })
  it('preserva o tamanho de cada objeto no Markdown, em listas e na área de transferência', () => {
    const video = { type: 'mediaFile', attrs: { src: 'https://exemplo.org/a.mkv', name: 'Aula', loop: false } }
    const site = { type: 'websiteCard', attrs: { src: 'https://exemplo.org/', name: 'Guia' } }
    const pdf = { type: 'documentFile', attrs: { src: 'https://exemplo.org/a.pdf', name: 'Manual' } }
    const youtube = { type: 'youtubeCard', attrs: { videoId: 'dQw4w9WgXcQ', title: 'Um clipe' } }
    const sized = (card: JSONContent, dimensions: Record<string, number>) =>
      ({ ...card, attrs: { ...card.attrs, ...dimensions } })
    const objects = [
      { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'https://exemplo.org/a.gif', widthPercent: 75 } }] },
      sized(video, { height: 225 }), sized(video, { widthPercent: 25 }), sized(video, { width: 6000 }),
      sized(site, { width: 480, height: 360 }), sized(site, { widthPercent: 75, height: 250 }),
      sized(pdf, { height: 380 }), sized(pdf, { widthPercent: 100 }), sized(pdf, { width: 550 }),
      sized(youtube, { height: 450 }), sized(youtube, { widthPercent: 50 }),
    ]
    const markdown = stable({ type: 'doc', content: objects })
    expect(markdown).toContain('data-width="480" data-height="360"')
    expect(markdown).toContain('data-width-percent="75"')
    const list = { type: 'doc', content: [{ type: 'bulletList', content: [{
      type: 'listItem', attrs: { itemIndent: 2 }, content: objects,
    }] }] }
    expect(stable(list)).toContain('data-width-percent="25"')
    const editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
    try {
      const doc = editor.state.doc
      editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
      expect(editor.state.doc.eq(doc)).toBe(true)
      expect(serializeMarkdown(editor.state.doc)).toBe(markdown)
    } finally { editor.destroy() }
  })
  it.each([
    ['website', 'https://exemplo.org/', 'data-width-percent="101"'],
    ['website', 'https://exemplo.org/', 'data-width="400" data-width-percent="50"'],
    ['website', 'https://exemplo.org/', 'data-width-percent="50" data-half-size="true"'],
    ['document', 'https://exemplo.org/a.pdf', 'data-height="0"'],
    ['document', 'https://exemplo.org/a.pdf', 'data-width="6001"'],
    ['document', 'https://exemplo.org/a.pdf', 'data-width-percent="33.5"'],
    ['document', 'https://exemplo.org/a.txt', 'data-height="360"'],
    ['media', 'https://exemplo.org/a.mp3', 'data-width="400"'],
    ['media', 'https://exemplo.org/a.mp4', 'data-width="400" data-height="300"'],
    ['media', 'https://exemplo.org/a.webm', 'data-width-percent="90" data-height="300"'],
  ])('preserva fonte incompatível e limpa as dimensões ao colar %s %s %s', (kind, src, dimensions) => {
    const card = '<figure data-notarium="' + kind + '" ' + dimensions + '><a href="' + src + '">A</a></figure>'
    const parsed = parseMarkdown(card)
    expect(parsed.content?.[0].type).toBe('rawMarkdown')
    expect(serializeMarkdown(parsed)).toBe(card + '\n')
    expect(sanitizeClipboardHTML(card)).toBe(card.replace(' ' + dimensions, ''))
  })
  it.each(['png', 'svg'])('preserva a imagem %s portátil e a converte para o protocolo local somente na apresentação', ext => {
    const name = '8200a44b-44e4-4c4a-b159-d4fcb9980ba8.' + ext
    expect(canonicalImage('folio-asset://local/' + name)).toBe('../assets/' + name)
    const source = '![Página](../assets/' + name + ' "referência")'
    expect(stable(parseMarkdown(source)).trimEnd()).toBe(source)
  })
  it.each(['width', 'height'])('preserva a dimensão %s de uma imagem solta e de uma imagem com marcas dentro de uma lista', axis => {
    const src = '../assets/8200a44b-44e4-4c4a-b159-d4fcb9980ba8.png'
    const tag = '<img src="' + src + '" alt="A &amp; B" title="&quot;Exemplo&quot;" ' + axis + '="371">'
    const image = { type: 'image', attrs: { src, alt: 'A & B', title: '"Exemplo"', [axis]: 371 } }
    const doc = parseMarkdown(tag + '\n\n- Antes [**' + tag + '**](https://example.org) depois')
    expect(doc.content?.[0]).toMatchObject({ type: 'paragraph', content: [image] })
    const paragraph = doc.content?.[1].content?.[0].content?.[0]
    expect(paragraph?.content?.[1]).toMatchObject(image)
    expect(paragraph?.content?.[1].marks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'link', attrs: expect.objectContaining({ href: 'https://example.org' }) }),
      { type: 'bold' },
    ]))
    expect(stable(doc)).toContain(axis + '="371"')
  })
  it('mantém atributos de imagem incompatíveis como fonte recuperável e limpa dimensões de colagens externas', () => {
    const src = '../assets/8200a44b-44e4-4c4a-b159-d4fcb9980ba8.png'
    for (const attrs of ['width="6001"', 'height="-3"', 'width="23px"', 'width="30" height="20"',
      'data-width-percent="0"', 'data-width-percent="101"', 'data-width-percent="70" height="40"']) {
      const html = '<img src="' + src + '" ' + attrs + '>'
      expect(stable(parseMarkdown(html)).trimEnd()).toBe(html)
      expect(parseMarkdown(html).content?.[0].type).toBe('rawMarkdown')
      expect(sanitizeClipboardHTML(html)).not.toMatch(/(?:width|height|data-width-percent)=/)
    }
    const internal = sanitizeClipboardHTML('<p><img src="' + src + '" height="6000"></p>')
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: internal })
    try {
      expect(editor.state.doc.firstChild?.firstChild?.attrs).toMatchObject({ width: null, height: 6000 })
      expect(editor.getHTML()).toContain('height="6000"')
      expect(stable(editor.getJSON())).toContain('height="6000"')
    } finally {
      editor.destroy()
    }
    expect(sanitizeClipboardHTML('<img src="https://example.org/item.png" width="300">')).toContain('width="300"')
    expect(sanitizeClipboardHTML('<img src="https://example.org/item.svg" width="300">')).not.toContain('width=')
  })
  it('salva no editor os estilos que vieram do clipboard', () => {
    const pasted = sanitizeClipboardHTML(
      '<p><span style="color:rgb(255, 0, 85);font-family:Times New Roman">A</span><mark style="background-color:rgb(255,224,130)">B</mark></p>',
    )
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: pasted })
    try {
      expect(stable(editor.getJSON())).toContain('font-family:Times New Roman')
    } finally {
      editor.destroy()
    }
  })
  it('preserva o agrupamento e a sublista de um item cujo marcador foi removido', () => {
    const children = parseMarkdown('Pai\n\n- filho').content
    const doc = { type: 'doc', content: [{ type: 'unmarkedItem', content: children }] }
    expect(stable(doc)).toContain('<div data-notarium="unmarked-item">')
  })
  it('conserva um título na linha do marcador sem inserir parágrafo vazio', () => {
    const doc = parseMarkdown('1. ## Capítulo\n2. texto')
    expect(doc.content![0].content![0].content?.map((block) => block.type)).toEqual(['heading'])
    expect(stable(doc).trim()).toBe('1. ## Capítulo\n2. texto')
    const rich = '<ul><li data-item-indent="1"><h3>Tema</h3></li></ul>'
    expect(stable(parseMarkdown(rich)).trim()).toBe(rich)
  })
  it('preserva o recuo local, a numeração e os descendentes em ciclos de Markdown e ao copiar a lista', () => {
    const source =
      '<ol start="9"><li data-item-indent="2"><p>Nove</p>' +
      '<ul data-type="taskList"><li data-checked="true" data-item-indent="1"><p>Conferida</p></li></ul>' +
      '</li><li><p>Dez</p></li></ol>'
    const doc = parseMarkdown(source)
    const list = doc.content![0]
    expect(list.type).toBe('orderedList')
    expect(list.attrs?.start).toBe(9)
    expect(list.content![0].attrs?.itemIndent).toBe(2)
    expect(list.content![1].attrs?.itemIndent).toBe(0)
    expect(list.content![0].content![1].content![0].attrs).toMatchObject({
      itemIndent: 1,
      checked: true,
    })
    expect(stable(doc).trim()).toBe(source.replace('<p>Conferida', '<p><input type="checkbox" disabled checked>Conferida'))
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc })
    const pasted = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      pasted.view.pasteHTML(editor.getHTML(), new Event('paste') as ClipboardEvent)
      expect(pasted.getJSON()).toEqual(editor.getJSON())
    } finally {
      editor.destroy()
      pasted.destroy()
    }
  })
  it('conserva o recuo no grupo desmarcado e limita o HTML ao bloco necessário', () => {
    const group = '<div data-notarium="unmarked-item" data-item-indent="3"><p>Principal</p></div>'
    const source = ['- simples', group, '1. seguinte'].join('\n\n')
    const doc = parseMarkdown(source)
    expect(doc.content![1].attrs?.itemIndent).toBe(3)
    expect(stable(doc).trim()).toBe(source)
  })
  it.each(['3.57 0.2', 'children 3.57 0.2'])('preserva o ajuste da linha e a coluna %s ao salvar e colar', gutter => {
    const source = '<ol start="9"><li data-item-indent="2" data-line-indent="-1"><h2>Título</h2>' +
      '<div data-notarium="unmarked-item" data-item-indent="-1" data-line-indent="1" data-marker-gutter="' + gutter + '" data-head-marker-space="2 1.125 0"><p>Continuação</p>' +
      '<ul data-type="taskList"><li data-checked="true" data-line-indent="2"><p>Tarefa</p>' +
      '<ul><li><p>Detalhe</p></li></ul></li></ul></div></li><li><p>Dez</p></li></ol>'
    const doc = parseMarkdown(source)
    expect(doc.content![0].type).toBe('orderedList')
    expect(doc.content![0].content![0].attrs).toMatchObject({ itemIndent: 2, lineIndent: -1 })
    expect(doc.content![0].content![0].content![1].attrs).toMatchObject({ itemIndent: -1, markerGutter: gutter })
    expect(stable(doc).trim()).toBe(source.replace('<p>Tarefa', '<p><input type="checkbox" disabled checked>Tarefa'))
    const original = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc })
    const pasted = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      pasted.view.pasteHTML(original.getHTML(), new Event('paste') as ClipboardEvent)
      expect(pasted.getJSON()).toEqual(original.getJSON())
    } finally {
      original.destroy()
      pasted.destroy()
    }
  })
  it('limita e arredonda as medidas da coluna preservada pelo Backspace', () => {
    expect(encodeMarkerGutter(3.569999, 0.2)).toBe('3.57 0.2')
    expect(decodeMarkerGutter(encodeMarkerGutter(-2, -1))).toEqual({ widthEm: 0, gapCm: 0 })
    expect(decodeMarkerGutter(encodeMarkerGutter(12, 5))).toEqual({ widthEm: 9, gapCm: 1 })
    expect(() => encodeMarkerGutter(NaN, 0.2)).toThrow()
  })
  it('reabre e copia a largura mínima das colunas de numeração e de bullets', () => {
    const source = '<ol start="7" data-marker-width="3.57"><li><p>A</p>' +
      '<ul data-marker-width="0"><li><p>B</p></li></ul></li></ol>'
    const doc = parseMarkdown(source)
    const list = doc.content![0]
    expect(list.attrs?.markerWidth).toBe(3.57)
    expect(list.content![0].content![1].attrs?.markerWidth).toBe(0)
    expect(stable(doc).trim()).toBe(source)
    const original = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc })
    const pasted = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      pasted.view.pasteHTML(original.getHTML(), new Event('paste') as ClipboardEvent)
      expect(pasted.getJSON()).toEqual(original.getJSON())
    } finally {
      original.destroy()
      pasted.destroy()
    }
  })
  it('mantém larguras de coluna incompatíveis como fonte e restringe a colagem a listas comuns', () => {
    const sources = ['', '-1', '0.1234', '9.001', '1em', '1e0', 'NaN', 'Infinity']
      .map(width => '<ul data-marker-width="' + width + '"><li><p>A</p></li></ul>')
    sources.push('<ul data-type="taskList" data-marker-width="3.57"><li data-checked="true"><p>A</p></li></ul>',
      '<div data-notarium="unmarked-item" data-marker-width="3.57"><p>A</p></div>')
    for (const source of sources) {
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
      expect(sanitizeClipboardHTML(source)).not.toContain('data-marker-width')
    }
  })
  it('preserva medidas de marcador desconhecidas como fonte e filtra a colagem fora do agrupamento', () => {
    const sources = ['', '0', '-1 0.2', '9.001 1', '0 1.001', '3.57em 0.2cm', '1e1 0.2', '1 0; color:red']
      .flatMap(value => [value, 'children ' + value])
      .map(value => '<div data-notarium="unmarked-item" data-marker-gutter="' + value + '"><p>Texto</p></div>')
    sources.push('<ul><li data-marker-gutter="3.57 0.2"><p>Texto</p></li></ul>',
      '<div data-marker-gutter="3.57 0.2"><p>Texto</p></div>',
      '<div data-marker-gutter="children 3.57 0.2"><p>Texto</p></div>',
      '<div data-notarium="unmarked-item" data-marker-gutter="children children 3.57 0.2"><p>Texto</p></div>')
    for (const source of sources) {
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
      expect(sanitizeClipboardHTML(source)).not.toContain('data-marker-gutter')
    }
  })
  it('mantém valores inválidos de data-line-indent como fonte e filtra a colagem', () => {
    for (const value of ['1.5', '1e2', '+1', '2px', '', '-9007199254740992']) {
      const source = '<ul><li data-line-indent="' + value + '"><p>Texto</p></li></ul>'
      expect(parseMarkdown(source).content![0].type).toBe('rawMarkdown')
      expect(stable(parseMarkdown(source)).trim()).toBe(source)
      expect(sanitizeClipboardHTML(source)).not.toContain('data-line-indent')
    }
    expect(sanitizeClipboardHTML('<p data-line-indent="1">Texto</p>')).not.toContain('data-line-indent')
  })
  it('preserva medidas inválidas da cabeça como fonte e restringe a colagem ao agrupamento', () => {
    for (const value of ['1', '-1 2 0', '0 2 0', '1 10 0', '2 3 2', '1 3em 0', '1 children 3.57 0.2']) {
      const source = '<div data-notarium="unmarked-item" data-head-marker-space="' + value + '"><p>Texto</p></div>'
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
      expect(sanitizeClipboardHTML(source)).not.toContain('data-head-marker-space')
    }
    expect(sanitizeClipboardHTML('<p data-head-marker-space="1 1 0">Texto</p>')).not.toContain('data-head-marker-space')
  })
  it('preserva atributos de recuo inválidos do arquivo como fonte e descarta os inválidos na colagem', () => {
    for (const value of ['-1', '1.5', '1e2', '', '9007199254740992']) {
      const source = '<ul><li data-item-indent="' + value + '"><p>Texto</p></li></ul>'
      expect(parseMarkdown(source).content![0].type).toBe('rawMarkdown')
      expect(stable(parseMarkdown(source)).trim()).toBe(source)
      expect(sanitizeClipboardHTML(source)).not.toContain('data-item-indent')
    }
    expect(sanitizeClipboardHTML('<p data-item-indent="1">Texto</p>')).not.toContain('data-item-indent')
  })
  it('conserva listas aninhadas, tarefas, marcas e linguagem de código no HTML copiado pelo editor', () => {
    const source = [
      '9. **pai**\n   - *filho*\n     1. neto\n10. seguinte',
      '- [x] concluída\n  - [ ] verificar',
      '<u>A</u> com ~~B~~ e [site](https://example.org).',
      '```ts\nconst a = 1\n```',
    ].join('\n\n')
    const editor = new Editor({
      extensions: [...editorExtensions(), ListEditing],
      content: parseMarkdown(source),
    })
    const copy = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      copy.view.pasteHTML(editor.getHTML(), new Event('paste') as ClipboardEvent)
      expect(copy.getJSON()).toEqual(editor.getJSON())
      expect(serializeMarkdown(copy.state.doc)).toBe(serializeMarkdown(editor.state.doc))
    } finally {
      editor.destroy()
      copy.destroy()
    }
  })
  it('preserva as marcas suportadas recebidas como CSS do clipboard', () => {
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      editor.view.pasteHTML(
        '<p><span style="font-weight:700;font-style:italic;text-decoration:underline line-through;background-color:#ffe082">texto</span></p>',
        new Event('paste') as ClipboardEvent,
      )
      const marks = editor.state.doc.firstChild!.firstChild!.marks
      expect(marks.map((mark) => mark.type.name).sort()).toEqual(
        ['bold', 'highlight', 'italic', 'strike', 'underline'].sort(),
      )
      expect(serializeMarkdown(editor.state.doc)).toContain('mark')
    } finally {
      editor.destroy()
    }
  })
  it('preserva caixas de tarefas HTML de outros leitores de Markdown em listas mistas', () => {
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      editor.view.pasteHTML(
        '<ul><li><input type="checkbox" checked> feito</li><li>normal</li><li><p><input type="checkbox"> fazer</p></li></ul>',
        new Event('paste') as ClipboardEvent,
      )
      const doc = editor.state.doc
      expect(doc.content.content.map((node) => node.type.name)).toEqual([
        'taskList',
        'bulletList',
        'taskList',
      ])
      expect(doc.child(0).firstChild!.attrs.checked).toBe(true)
      expect(doc.child(2).firstChild!.attrs.checked).toBe(false)
      expect(serializeMarkdown(doc)).toContain('[x] feito')
    } finally {
      editor.destroy()
    }
  })
  it('reabre uma lista numerada com itens comuns, pendentes e concluídos sem reiniciar a contagem', () => {
    const source = '7. [x] **Concluída**\n8. Comum\n9. [ ] Pendente'
    const list = parseMarkdown(source)
    expect(list.content![0].type).toBe('orderedList')
    expect(list.content![0].content!.map(item => item.attrs?.taskChecked)).toEqual([true, null, false])
    expect(stable(list).trim()).toBe(source)
  })
  it('grava como tarefas GFM os bullets combinados de arquivos antigos, inclusive aninhados e vazios', () => {
    const legacy = '<ul><li data-task-checked="true"><p><strong>Concluída</strong></p>' +
      '<ul><li data-task-checked="false"><p></p></li></ul></li><li><p>Comum</p></li></ul>'
    const doc = parseMarkdown(legacy)
    expect(doc.content![0].type).toBe('bulletList')
    expect(stable(doc).trim()).toBe('- [x] <!--notarium:bullet-->**Concluída**\n  - [ ] <!--notarium:bullet-->\n- Comum')
  })
  it.each(['bulletList', 'orderedList'])('reabre tarefas com marcador e recuo manual de um nível em %s', type => {
    const doc = parseMarkdown('- Pai')
    doc.content![0].content![0].content!.push({ type, content: [false, true].map(taskChecked => ({
      type: 'listItem', attrs: { taskChecked }, content: [{
        type: 'paragraph', attrs: { indent: 1 }, content: [{ type: 'text', text: taskChecked ? 'Feita' : 'Pendente' }],
      }],
    })) })
    const markdown = stable(doc)
    expect(markdown).toMatch(/^- Pai\n/)
    expect(markdown).toContain('<p data-indent="1"><input type="checkbox" disabled>Pendente</p>')
    expect(markdown).toContain('<p data-indent="1"><input type="checkbox" disabled checked>Feita</p>')
  })
  it('reabre as caixas vazias em listas simples e numeradas como tarefas GFM', () => {
    const source = '- [ ] <span></span>\n\n1. [x] <span></span>'
    const doc = parseMarkdown(source)
    const [task, number] = doc.content!
    expect(task.content![0].attrs?.checked).toBe(false)
    expect(number.content![0].attrs?.taskChecked).toBe(true)
    expect(task.content![0].content![0].content).toBeUndefined()
    expect(stable(doc)).toContain('1. [x] <span></span>')
  })
  it('somente o comentário literal na posição reservada distingue o bullet da tarefa simples', () => {
    for (const text of ['\\<!--notarium:bullet-->', '`<!--notarium:bullet-->`', '&lt;!--notarium:bullet-->']) {
      const doc = parseMarkdown('- [x] ' + text)
      expect(doc.content![0].type).toBe('taskList')
      expect(doc.content![0].content![0].content![0].content![0].text).toBe('<!--notarium:bullet-->')
      stable(doc)
    }
    for (const source of ['<!--notarium:bullet-->', '- Texto <!--notarium:bullet-->', '1. [x] <!--notarium:bullet-->Texto']) {
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
    }
  })
  it('reconhece tarefas HTML em células, preservando listas comuns aninhadas e o estado acessível', () => {
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      editor.view.pasteHTML('<table><tr><td><ul class="joplin-checklist jop-noMdConv">' +
        '<li class="checked jop-noMdConv"><p><strong>Feita</strong></p><ul><li class="checked">Comum</li></ul></li>' +
        '<li class="jop-noMdConv"><p>Pendente</p></li></ul></td><td><ol start="8">' +
        '<li><span role="checkbox" aria-checked="true"></span>Verificada</li>' +
        '<li role="checkbox" aria-checked="false">Aberta</li></ol></td></tr></table>', new Event('paste') as ClipboardEvent)
      const doc = editor.state.doc
      const row = doc.firstChild!.firstChild!
      const tasks = row.firstChild!.firstChild!
      expect(tasks.type.name).toBe('taskList')
      expect(tasks.content.content.map(item => item.attrs.checked)).toEqual([true, false])
      expect(tasks.firstChild!.lastChild!.type.name).toBe('bulletList')
      expect(tasks.firstChild!.lastChild!.firstChild!.attrs.taskChecked).toBeNull()
      const ordered = row.lastChild!.firstChild!
      expect(ordered.attrs.start).toBe(8)
      expect(ordered.content.content.map(item => item.attrs.taskChecked)).toEqual([true, false])
      stable(editor.getJSON())
    } finally {
      editor.destroy()
    }
  })
  it('importa uma caixa isolada na célula ou no início do parágrafo, sem transformar controles de formulário', () => {
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      editor.view.pasteHTML('<p><span role="checkbox" aria-checked="false"></span><strong>Conferir</strong></p>' +
        '<table><tr><td><input type="checkbox" checked><p>Próxima linha</p></td></tr></table>' +
        '<form><p><input type="checkbox">Aceitar condições</p></form>', new Event('paste') as ClipboardEvent)
      const doc = editor.state.doc
      expect(doc.child(0).type.name).toBe('taskList')
      expect(doc.child(0).firstChild!.attrs.checked).toBe(false)
      expect(doc.child(0).textContent).toBe('Conferir')
      const cell = doc.child(1).firstChild!.firstChild!
      expect(cell.firstChild!.type.name).toBe('taskList')
      expect(cell.firstChild!.firstChild!.attrs.checked).toBe(true)
      expect(cell.lastChild!.textContent).toBe('Próxima linha')
      expect(doc.lastChild!.type.name).toBe('paragraph')
      expect(doc.lastChild!.textContent).toBe('Aceitar condições')
      stable(editor.getJSON())
    } finally {
      editor.destroy()
    }
  })
  it('preserva trechos mistos de tarefas comuns e bullets, inclusive nos subitens', () => {
    const source = '- [x] Uma\n- Duas\n  - Subitem\n  - [ ] Subtarefa\n- [ ] Três'
    const doc = parseMarkdown(source)
    expect(doc.content!.map(list => list.type)).toEqual(['taskList', 'bulletList', 'taskList'])
    expect(doc.content![1].content![0].content!.map(n => n.type)).toEqual(['paragraph', 'bulletList', 'taskList'])
    stable(doc)
  })
  it('distingue a tarefa simples da caixa junto ao bullet em uma célula, inclusive pela área de transferência', () => {
    const table = '<table><tbody><tr><td><ul><li data-task-checked="false"><p>Revisar</p></li></ul>' +
      '<ul data-type="taskList"><li data-checked="true"><p>Feita</p></li></ul></td></tr></tbody></table>'
    const doc = parseMarkdown(table)
    expect(doc.content![0].type).toBe('table')
    const portable = table.replace('<p>Revisar', '<p><input type="checkbox" disabled>Revisar')
      .replace('<p>Feita', '<p><input type="checkbox" disabled checked>Feita')
    expect(stable(doc).trim()).toBe(portable)
    const source = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc })
    const target = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      for (const html of [table, portable, source.getHTML()]) {
        target.commands.clearContent()
        target.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
        expect(target.getJSON()).toEqual(doc)
      }
    } finally { source.destroy(); target.destroy() }
  })
  it('recebe checkboxes nativos nas linhas numeradas de outro editor', () => {
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing] })
    try {
      editor.view.pasteHTML('<ol start="3"><li><label><input type="checkbox" checked></label>Feita</li>' +
        '<li>Comum</li><li><p><input type="checkbox">Pendente</p></li></ol>', new Event('paste') as ClipboardEvent)
      expect(stable(editor.getJSON()).trim()).toBe('3. [x] Feita\n4. Comum\n5. [ ] Pendente')
    } finally { editor.destroy() }
  })
  it('conserva como fonte literal estados de tarefa ambíguos ou inválidos no arquivo', () => {
    for (const state of ['data-task-checked="sim"', 'data-checked="true" data-task-checked="false"']) {
      const source = '<ol><li ' + state + '><p>Original</p></li></ol>'
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
    }
    for (const control of ['<input type="checkbox" disabled checked>', '<input type="checkbox">',
      '<input type="radio" disabled>', '<input type="checkbox" disabled onclick="irrelevant()">']) {
      const source = '<ul><li data-task-checked="false"><p>' + control + 'Original</p></li></ul>'
      const doc = parseMarkdown(source)
      expect(doc.content![0].type).toBe('rawMarkdown')
      expect(stable(doc).trim()).toBe(source)
    }
  })
  it('normaliza numeração, marca-texto e links colados para atributos editáveis', () => {
    const pasted = sanitizeClipboardHTML(
      '<ol type="a" start="sem-numero"><li><p><mark>texto</mark> <a href="https://example.org" title="visite">site</a></p></li></ol>',
    )
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: pasted })
    try {
      expect(stable(editor.getJSON())).toContain('1. ')
    } finally {
      editor.destroy()
    }
  })
  it('limpa atributos perigosos do clipboard e mantém cor permitida', () => {
    const pasted = sanitizeClipboardHTML(
      '<p onclick="test()" style="font-size:18pt;position:fixed"><img src="file:///x"><a href="javascript:alert(1)">texto</a><mark style="background-color:#ffe082">cor</mark><script>alert(1)</script></p>',
    )
    expect(pasted).toContain('18pt')
    expect(pasted).toContain('texto')
    expect(pasted).toContain('background-color')
    expect(pasted).not.toMatch(/onclick|javascript:|file:|script|position:/)
  })
})
