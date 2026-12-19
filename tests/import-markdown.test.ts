import { expect, it } from 'vitest'
import { convertMarkdown, readMarkdownMetadata } from '../electron/import-markdown'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { noteLink } from '../src/shared/note-link'

const id = 'ad3a4462-6791-4c6d-a484-f5271cf4ce1e'
const linked = noteLink(id)
const img = '../assets/' + id + '.jpg'
const pdf = '../assets/' + id + '.pdf'
const joplin = 'ffeeddccbbaa99887766554433221100'
function convert(input: string) {
  const warnings: string[] = []
  const targets: string[] = []
  const result = convertMarkdown(input, (url, wiki) => {
    targets.push((wiki ? 'wiki ' : '') + url)
    if (url === 'foto.jpg' || url === 'foto%20teste.jpg') return { kind: 'asset', src: img }
    if (url === 'texto.pdf') return { kind: 'asset', src: pdf }
    if (url === 'estudos/') return { kind: 'notebook', id }
    if (['', 'A', 'A.md', 'A%20B.md', 'A B.md', ':/' + joplin].includes(url)) return { kind: 'page', id }
  }, msg => warnings.push(msg))
  const doc = parseDocument(result.markdown)
  expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
  return { ...result, warnings, targets, doc }
}

it('mantém o YAML e lê apenas metadados simples com datas, título e tags do Joplin', () => {
  const source = '---\r\ntitle: "Lei 123"\r\nid: ' + joplin + '\r\ncreated: 2022-10-03 03:04:05Z\r\n' +
    'Ano: 0075\r\nConcluído: false\r\ntags: ["#Prova", "Clássicos/Direito Civil"]\r\n---\r\n\r\n'
  expect(readMarkdownMetadata(source)).toMatchObject({ title: 'Lei 123', id: joplin })
  const r = convert(source + '[Joplin](:/' + joplin + ')')
  expect(r.markdown).toBe(source + '[Joplin](' + linked + ')')
  expect(r.properties).toEqual({ Ano: '0075', Concluído: 'false' })
  expect(r.tags).toEqual(['Prova', 'Clássicos/Direito Civil'])
  expect(r.createdAt).toBe('2022-10-03T03:04:05.000Z')
  expect(r.warnings).toEqual([])
})

it('conserva campos complexos e não segue aliases YAML', () => {
  const r = convert('---\nNome da nota: valor\nAutor: Ana\nautor: Paulo\ntags: [ok, a//b]\n' +
    'veja: {x: 1}\n__proto__: nada\n---\n\nNota')
  expect(r.properties).toEqual({ Autor: 'Ana' })
  expect(r.tags).toEqual(['ok'])
  expect(r.warnings).toHaveLength(1)
  for (const yaml of ['a: &a [*a]', 'a: &a título\ntitle: *a', 'title: !custom 123', 'title: [']) {
    const source = '---\n' + yaml + '\n---\n\nCorpo'
    const bad = convert(source)
    expect(bad.markdown).toBe(source)
    expect(bad.title).toBeUndefined()
    expect(bad.warnings).toHaveLength(1)
  }
})

it('preserva listas, tarefas, listas internas, tabelas e formatação dos links', () => {
  const source = '# Revisão\n\n- [ ] **Ler** [[A|capítulo]]\n    - Veja [**outra**](A%20B.md "Título")\n\n' +
    '| Nota | Foto |\n| --- | --- |\n| [[A\\|aqui]] | ![Teste](<foto%20teste.jpg>) |'
  const r = convert(source)
  expect(r.targets).toEqual(['wiki A', 'A%20B.md', 'wiki A', 'foto%20teste.jpg'])
  expect(r.markdown).toContain('[**outra**](' + linked + ' "Título")')
  expect(r.markdown).toContain('[aqui](' + linked + ')')
  expect(r.links).toBe(3)
  expect(r.doc.child(1).type.name).toBe('taskList')
  expect(r.doc.child(2).type.name).toBe('table')
  expect(r.warnings).toEqual([])
})

it('adapta referências, imagens, documentos dentro de parágrafos e links de caderno', () => {
  const r = convert('Arquivo [aqui](texto.pdf) e [leitura][id].\n\n[id]: A.md\n\n' +
    '![[foto.jpg|250]]\n\n![[texto.pdf]]\n\n[estudos](estudos/)')
  expect(r.links).toBe(2)
  expect(r.markdown).toContain('[leitura](' + linked + ')')
  expect(r.markdown).toContain('[estudos](folio-local://notebook/' + id + ')')
  expect(r.doc.content.content.map(n => n.type.name)).toEqual([
    'paragraph', 'documentFile', 'paragraph', 'documentFile', 'paragraph',
  ])
  expect(r.doc.child(1).attrs.src).toBe(pdf)
  expect(r.doc.child(2).child(0).attrs).toMatchObject({ src: img, width: 250 })
  expect(r.doc.child(3).attrs.src).toBe(pdf)
})

it('mantém código, links escapados e dados dos plugins sem tentar abrir seus caminhos', () => {
  const source = '---\nexemplo: "[[A]]"\n---\n\n`[[A]]` e `[x](A.md)` ou \\[[A]]\n\n' +
    '```dataviewjs\n[[A]]\n```\n\n<code>[[A]]</code>'
  const r = convert(source)
  expect(r.markdown).toEqual(source)
  expect(r.targets).toEqual([])
  expect(r.warnings).toHaveLength(1)
})

it('converte tabelas HTML e âncoras do ArvoTsuki exportadas sem adotar a identidade dos documentos da origem', () => {
  const source = '<table id="table-' + id + '" data-table-id="' + id + '"><tr><td><p>' +
    '<a href="A.md#heading-' + id + '">A</a>' +
    '<img src="foto.jpg" width="200" data-document-id="' + id + '"></p></td></tr></table>'
  const r = convert(source)
  expect(r.links).toBe(1)
  expect(r.markdown).toContain(linked + '#heading-' + id)
  expect(r.markdown).not.toContain('data-document-id')
  expect(r.doc.firstChild!.type.name).toBe('table')
  expect(r.doc.firstChild!.attrs.tableId).toBe(id)
})

it('bloqueia referências privadas, arquivos não selecionados, HTML ativo e imagens remotas', () => {
  const r = convert('[nota](' + linked + ')\n\n![local](' + img + ')\n\n' +
    '<img src="folio-asset://local/' + id + '.jpg">\n\n' +
    '<script>window.open("A.md")</script>\n\n<img src="foto.jpg" onerror="alert(1)">\n\n' +
    '![remota](https://example.org/a.png)\n\n<a href="arvotsuki://note/' + id + '">A</a>')
  expect(r.targets).toEqual([img])
  expect(r.links).toBe(0)
  expect(r.markdown).toContain('[remota](https://example.org/a.png)')
  r.doc.descendants(node => {
    expect(node.type.name).not.toBe('image')
    for (const mark of node.marks) if (mark.type.name === 'link') expect(mark.attrs.href).toMatch(/^https:/)
  })
})

it('aceita caminhos com espaço e mantém imagens internas que servem de links, sem baixar as remotas', () => {
  const r = convert('[Resumo](A B.md) e [![Foto](foto.jpg)](A.md)\n\n' +
    '[![Site](https://example.org/x.jpg)](A.md) e [![B](foto.jpg)](https://example.org)')
  expect(r.markdown).toContain('[Resumo](' + linked + ')')
  expect(r.markdown).toContain('[![Foto](' + img + ')](' + linked + ')')
  expect(r.markdown).toContain('[Site](' + linked + ')')
  expect(r.markdown).not.toContain('/x.jpg')
  expect(r.targets).toEqual(['A B.md', 'A.md', 'foto.jpg', 'A.md', 'foto.jpg'])
  expect(r.links).toBe(3)
})

it('mantém inertes scripts com quebras e links privados no meio de um bloco', () => {
  const source = '<script>\n\n![local](' + img + ')\n\n[nota](' + linked + ')\n\n</script>'
  const r = convert(source)
  expect(r.doc.firstChild!.type.name).toBe('codeBlock')
  expect(r.doc.firstChild!.textContent).toBe(source)
  expect(r.doc.childCount).toBe(1)
  expect(r.targets).toEqual([])
})
