import { history, redo, undo } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { applyOccurrences, findOccurrences } from '../src/editor/find-apply'
import { FIND_LIMITS, type FindApplyQuery } from '../src/shared/find-apply'
import { LEGAL_LIST_FORMAT } from '../src/shared/list-format'

const schema = parseDocument('').type.schema
const paragraph = (text = '', indent = 0) => schema.node('paragraph', { indent }, text ? schema.text(text) : undefined)
const document = (...nodes: PMNode[]) => schema.node('doc', null, nodes)
function query(find: string, replace = '', options: Partial<FindApplyQuery> = {}): FindApplyQuery {
  return { terms: [{ find, replace }], filter: { kind: 'all' }, action: { kind: 'replace' },
    caseSensitive: false, accentSensitive: false, wholeWord: false, position: 'any', ...options }
}
function run(doc: PMNode, q: FindApplyQuery) {
  const { hits } = findOccurrences(doc, q)
  const tr = applyOccurrences(EditorState.create({ doc }), q, hits)
  return { tr, doc: tr.doc, hits }
}
function contents(doc: PMNode) {
  return doc.content.content.map(node => node.textContent)
}
const format = { kind: 'format', bold: true, underline: true, strike: true, highlight: '#ffe082' } as const

describe('localizar e aplicar no documento', () => {
  it('localiza espaços literais e atravessa marcas sem confundir o texto com a sintaxe Markdown', () => {
    const doc = document(paragraph('  ação  ação fim'))
    const q = query(' ação ', ' + ')
    const { hits, doc: changed } = run(doc, q)
    expect(hits.map(hit => hit.before)).toEqual([' ação ', ' ação '])
    expect(hits[1].prefix).toBe('  ação ')
    expect(changed.textContent).toBe('  +  + fim')
    const styled = parseDocument('te**rm**o')
    expect(run(styled, query('termo', 'linha')).doc.textContent).toBe('linha')
    expect(findOccurrences(styled, query('**')).hits).toHaveLength(0)
  })

  it('respeita os controles de maiúsculas, diacríticos e palavra inteira, inclusive Unicode decomposto', () => {
    const doc = document(paragraph('pré Ação ac\u0327a\u0303o acao açãozinha Ç'))
    const search = (options: Partial<FindApplyQuery>) => findOccurrences(doc,
      query('ação', '', { wholeWord: true, ...options })).hits.map(h => h.before)
    expect(search({})).toEqual(['Ação', 'ac\u0327a\u0303o', 'acao'])
    expect(search({ accentSensitive: true })).toEqual(['Ação', 'ac\u0327a\u0303o'])
    expect(search({ caseSensitive: true, accentSensitive: true })).toEqual(['ac\u0327a\u0303o'])
    expect(search({ wholeWord: false })).toHaveLength(4)
    expect(run(doc, query('C', '!', { caseSensitive: true })).doc.textContent.endsWith('!')).toBe(true)
  })

  it('prioriza o início, o maior termo e a ordem de entrada e nunca refaz busca no texto inserido', () => {
    const q = query('', '', { terms: [
      { find: 'a', replace: 'aa' }, { find: 'aa', replace: 'b' }, { find: 'AA', replace: 'c' },
    ] })
    const { hits, doc } = run(document(paragraph('aaa a')), q)
    expect(hits.map(h => h.termIndex)).toEqual([1, 0, 0])
    expect(doc.textContent).toBe('baa aa')
  })

  it('substitui também parágrafos vazios no meio sem alterar a hierarquia e os níveis de título', () => {
    const doc = document(paragraph('antes fim'), paragraph('', 2), parseDocument('## início depois').firstChild!)
    const result = run(doc, query('fim\n\ninício', 'A\nB\nC'))
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0].manual).toBeUndefined()
    expect(contents(result.doc)).toEqual(['antes A', 'B', 'C depois'])
    expect(result.doc.child(1).attrs.indent).toBe(2)
    expect(result.doc.child(2).attrs.level).toBe(2)
    expect(parseDocument(serializeMarkdown(result.doc)).eq(result.doc)).toBe(true)
  })

  it('permite dividir e unir parágrafos compatíveis e preserva as extremidades fora da busca', () => {
    const doc = document(paragraph('antes A'), paragraph('B'), paragraph('C depois'))
    const joined = run(doc, query('A\nB\nC', 'x\ny'))
    expect(joined.hits[0].manual).toBeUndefined()
    expect(contents(joined.doc)).toEqual(['antes x', 'y depois'])
    const split = run(joined.doc, query('antes', '1\n\n2'))
    expect(contents(split.doc)).toEqual(['1', '', '2 x', 'y depois'])
    expect(contents(run(doc, query('\n', '')).doc)).toEqual(['antes ABC depois'])
  })

  it('preserva hardBreak e código nas substituições que alteram o número de linhas', () => {
    const doc = parseDocument('um  \ndois\n\n```txt\na\nb\n```')
    const hard = run(doc, query('um\ndois', 'A\nB\nC')).doc
    expect(hard.child(0).content.content.map(node => node.text ?? node.type.name)).toEqual(['A', 'hardBreak', 'B', 'hardBreak', 'C'])
    const code = run(hard, query('a\nb', 'Z', { caseSensitive: true })).doc
    expect(code.child(1).attrs.language).toBe('txt')
    expect(code.child(1).textContent).toBe('Z')
  })

  it('divide e une itens irmãos compatíveis e não absorve marcadores, filhos ou recuos diferentes', () => {
    const doc = parseDocument('7. A\n8. B\n9. C')
    const joined = run(doc, query('A\nB', 'AB'))
    expect(joined.hits[0].manual).toBeUndefined()
    expect(contents(joined.doc.firstChild!)).toEqual(['AB', 'C'])
    expect(joined.doc.firstChild!.attrs.start).toBe(7)
    const split = run(joined.doc, query('AB', 'A\nB'))
    expect(split.doc.eq(doc)).toBe(true)
    for (const incompatible of [
      parseDocument('1. A\n   - B'),
      document(paragraph('A'), paragraph('B', 1)),
      parseDocument('# A\n\nB'),
      parseDocument('- A\n- B\n  - filho'),
    ]) {
      const result = run(incompatible, query('A\nB', 'x'))
      expect(result.hits[0].manual).toMatch(/hierarquia/)
      expect(result.tr.docChanged).toBe(false)
    }
  })

  it('filtra o estilo efetivamente desenhado pelo item, seu modelo de hierarquia e as preferências', () => {
    const doc = parseDocument('1. item A\n   1. item B\n      1. item C\n\n- item D\n  - item E\n\n---\n\n- [x] item F\n\n## item G\n\n# item H')
    const find = (filter: FindApplyQuery['filter'], byLevel = true) =>
      findOccurrences(doc, query('item', '', { filter }), LEGAL_LIST_FORMAT, undefined, byLevel)
      .hits.map(hit => hit.suffix!.trimStart()[0])
    expect(find({ kind: 'number', style: 'alpha-paren' })).toEqual(['B'])
    expect(find({ kind: 'number', style: 'roman-dash' })).toEqual(['A'])
    expect(find({ kind: 'number', style: 'roman-dash' }, false)).toEqual(['A', 'B', 'C'])
    expect(find({ kind: 'bullet' })).toEqual(['D', 'E'])
    expect(find({ kind: 'bullet', style: 'circle' })).toEqual(['E'])
    expect(find({ kind: 'bullet', style: 'disc' }, false)).toEqual(['D', 'E'])
    expect(find({ kind: 'heading', level: 2 })).toEqual(['G'])
    expect(find({ kind: 'heading' })).toEqual(['G', 'H'])
    expect(findOccurrences(doc, query('item B\nitem C', '', { filter: { kind: 'number', style: 'alpha-paren' } })).hits).toHaveLength(0)
    const custom = parseDocument('<ol><li data-marker-style="upper-roman"><p>item X</p></li><li><p>item Y</p></li></ol>')
    expect(findOccurrences(custom, query('item', '', { filter: { kind: 'number', style: 'upper-roman' } })).hits).toHaveLength(1)
  })

  it('limita a primeira ou última palavra de cada linha real, inclusive com pontuação e hardBreak', () => {
    const doc = parseDocument('“Água e sal!”  \n… mais água.\n\n---\n\n42!')
    function find(position: 'first' | 'last', needle: string) {
      return findOccurrences(doc, query(needle, '', { position })).hits.map(h => h.before)
    }
    expect(find('first', '')).toEqual(['Água', 'mais', '42'])
    expect(find('last', '')).toEqual(['sal', 'água', '42'])
    expect(find('last', 'Agua')).toEqual(['água'])
    expect(find('first', 'gu')).toEqual([])
    expect(find('first', 'Água e')).toEqual([])
  })

  it('nunca atravessa mídia nem altera o conteúdo de átomos ou destinos de links', () => {
    const media = schema.node('youtubeCard', { videoId: 'dQw4w9WgXcQ', title: 'segredo' })
    const raw = schema.node('rawMarkdown', { source: 'segredo' })
    const image = schema.node('image', { src: '../assets/x.png', alt: 'segredo' })
    const doc = document(paragraph('A'), raw, paragraph('B'), media,
      schema.node('paragraph', null, [schema.text('C'), image, schema.text('D')]), paragraph('E'))
    for (const text of ['segredo', 'A\nB', 'B\nC', 'CD', 'C\nD'])
      expect(findOccurrences(doc, query(text)).hits).toHaveLength(0)
    expect(findOccurrences(doc, query('', '', { position: 'first' })).hits.map(h => h.before)).toEqual(['A', 'B', 'C', 'E'])
    const linked = run(parseDocument('[água](https://example.org/água)'), query('água', 'mar'))
    expect(linked.hits).toHaveLength(1)
    expect(linked.doc.firstChild!.firstChild!.marks[0].attrs.href).toMatch(/example.org/)
    const mixed = parseDocument('ir [aqui](https://example.org) ou [ali](https://arvotsuki.example)')
    const ambiguous = run(mixed, query('aqui ou ali', 'lá'))
    expect(ambiguous.hits[0].manual).toMatch(/link/)
    expect(ambiguous.doc).toBe(mixed)
    expect(run(mixed, query('aqui ou ali', '')).doc.textContent).toBe('ir ')
  })

  it('adiciona as marcas ao texto de cada linha, conserva links e permite desfazer a operação inteira', () => {
    const doc = parseDocument('antes [A](https://example.org)\n\nB depois')
    const q = query('A\nB', '', { action: format })
    let state = EditorState.create({ doc, plugins: [history()] })
    const { hits } = findOccurrences(doc, q)
    expect(hits[0].manual).toBeUndefined()
    state = state.apply(applyOccurrences(state, q, hits))
    const result = state.doc
    const last = result.child(0).lastChild!
    expect(last.marks.map(m => m.type.name).sort()).toEqual(['bold', 'highlight', 'link', 'strike', 'underline'])
    expect(result.child(1).firstChild!.marks.find(m => m.type.name === 'highlight')?.attrs.color).toBe('#ffe082')
    expect(result.child(1).lastChild!.marks).toEqual([])
    expect(applyOccurrences(state, q, findOccurrences(result, q).hits).docChanged).toBe(false)
    expect(undo(state, tr => { state = state.apply(tr) })).toBe(true)
    expect(state.doc.eq(doc)).toBe(true)
    expect(redo(state, tr => { state = state.apply(tr) })).toBe(true)
    expect(state.doc.eq(result)).toBe(true)
    expect(parseDocument(serializeMarkdown(result)).eq(result)).toBe(true)
    expect(findOccurrences(parseDocument('`A`'), query('A', '', { action: format })).hits[0].manual).toMatch(/formatação/)
    expect(findOccurrences(doc, query('\n', '', { action: format })).hits[0].manual).toMatch(/quebras/)
  })

  it('informa o excesso quando houver um resultado adicional e mantém a seleção explícita de ocorrências', () => {
    const q = query('a', 'B')
    const exact = findOccurrences(document(paragraph('a'.repeat(FIND_LIMITS.pageHits))), q)
    expect(exact.hits).toHaveLength(FIND_LIMITS.pageHits)
    expect(exact.truncated).toBe(false)
    const doc = document(paragraph('a'.repeat(FIND_LIMITS.pageHits * 100)))
    expect(findOccurrences(doc, q).truncated).toBe(true)
    const { hits } = findOccurrences(doc, q, undefined, 3)
    const tr = applyOccurrences(EditorState.create({ doc }), q, [hits[0], hits[2]])
    expect(tr.doc.textContent.startsWith('BaBa')).toBe(true)
    expect(tr.doc.textContent.length).toBe(doc.textContent.length)
  })
  it('altera a cor da fonte mantendo tamanho, família e marca-texto em cada trecho', () => {
    const doc = parseDocument('<p><span style="color: #ff0055; font-family: Georgia; font-size: 18pt">A</span>B</p>')
    const q = query('AB', '', { action: { ...format, color: '#123abc' } })
    const changed = run(doc, q).doc
    const styles = changed.firstChild!.content.content.map(node => node.marks.find(mark => mark.type.name === 'textStyle')!.attrs)
    expect(styles[0]).toMatchObject({ color: '#123abc', fontFamily: 'Georgia', fontSize: '18pt' })
    expect(styles[1]).toMatchObject({ color: '#123abc', fontFamily: null, fontSize: null })
    expect(changed.firstChild!.firstChild!.marks.find(mark => mark.type.name === 'highlight')?.attrs.color).toBe('#ffe082')
    expect(run(changed, q).tr.docChanged).toBe(false)
    expect(parseDocument(serializeMarkdown(changed)).eq(changed)).toBe(true)
  })

  it('agrupa mil edições em uma linha de quase 4 MiB em apenas um passo e conserva o cursor intermediário', () => {
    const tail = 'z'.repeat(FIND_LIMITS.pageBytes - 4096)
    const doc = document(paragraph('a '.repeat(1000) + tail))
    let state = EditorState.create({ doc, plugins: [history()], selection: TextSelection.create(doc, 4) })
    const q = query('a', 'xyz')
    const { hits, truncated } = findOccurrences(doc, q)
    expect(hits).toHaveLength(1000)
    expect(truncated).toBe(false)
    const tr = applyOccurrences(state, q, hits)
    expect(tr.steps).toHaveLength(1)
    state = state.apply(tr)
    expect(state.doc.textContent).toBe('xyz '.repeat(1000) + tail)
    expect(state.selection.anchor).toBe(8)
    expect(undo(state, rollback => { state = state.apply(rollback) })).toBe(true)
    expect(state.doc.eq(doc)).toBe(true)
    expect(state.selection.anchor).toBe(4)
  })

  it('a formatação agrupada preserva os nós fora das ocorrências e seus atributos', () => {
    const child = schema.node('image', { src: '../assets/x.png' })
    const media = schema.node('youtubeCard', { videoId: 'dQw4w9WgXcQ' })
    const source = schema.node('paragraph', null, [schema.text('a '.repeat(150)), child, schema.text(' a')])
    const list = parseDocument('1. a').firstChild!
    const doc = document(source, media, list)
    const q = query('a', '', { action: { ...format, color: '#123abc' } })
    const { tr } = run(doc, q)
    expect(tr.steps).toHaveLength(1)
    expect(tr.doc.child(0).content.content.find(node => node.type.name === 'image')).toBe(child)
    expect(tr.doc.child(1)).toBe(media)
    expect(tr.doc.child(2).firstChild!.firstChild!.firstChild!.marks.find(m => m.type.name === 'textStyle')?.attrs.color).toBe('#123abc')
    expect(run(tr.doc, q).tr.docChanged).toBe(false)
  })

  it('recusa custo estrutural excessivo antes de alocar o lote e ainda permite aplicar um resultado', () => {
    const doc = document(paragraph('a'.repeat(1000)))
    const q = query('a', '\n'.repeat(99))
    const { hits } = findOccurrences(doc, q)
    const state = EditorState.create({ doc })
    expect(() => applyOccurrences(state, q, hits)).toThrow(/menos ocorrências/)
    expect(applyOccurrences(state, q, [hits[0]]).doc.childCount).toBe(100)
  })

})
