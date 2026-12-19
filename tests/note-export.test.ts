// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { TreeItem } from '../src/shared/api'
import { headingLink, noteLink, notebookLink, tableLink } from '../src/shared/note-link'
import { planNoteExport, type ExportSnapshot } from '../electron/note-export'
import { planNoteImport } from '../electron/note-import'

let testRoot: string, root: string
const notes = new Map<string, string>()
let snapshot: ExportSnapshot
beforeEach(async () => {
  testRoot = await mkdtemp(join(tmpdir(), 'folio-export-'))
  root = join(testRoot, 'Perfil local')
  await mkdir(join(root, 'assets'), { recursive: true })
  notes.clear()
  snapshot = {
    items: [],
    headers: { revision: 0, pages: {}, templates: [], createdAt: {} },
    tags: { revision: 0, tags: [] },
    async readPage(id) { return notes.get(id)! },
  }
})
afterEach(() => rm(testRoot, { recursive: true, force: true }))

function add(name: string, kind: TreeItem['kind'] = 'page', parentId: string | null = null) {
  const id = randomUUID()
  snapshot.items.push({ id, kind, parentId, name, position: snapshot.items.length })
  if (kind === 'page') notes.set(id, '')
  return id
}

it('preserva o TeX sem reescrever aparentes links e anexos nas fórmulas', async () => {
  const id = add('Equações')
  const source = '$[x](' + noteLink(id) + ')$\n\n$$\n![foto](../assets/' + randomUUID() + '.png)\n$$\n' +
    '<!-- notarium:graph=%7B%7D -->\n<!-- notarium:math-size=400 -->\n<!-- notarium:math-align=left -->\n' +
    '<!-- notarium:math-background=#ffcc00 -->\n\n' +
    'Veja <span data-notarium-math="inline" data-tex="x" data-graph="{}" data-math-size="75" ' +
    'data-math-align="right" data-math-background="#8844cc">x</span>.\n'
  notes.set(id, source)
  const { summary, commit } = await planNoteExport(root, snapshot, null)
  expect(summary).toMatchObject({ links: 0, assets: 0 })
  const out = await commit(testRoot)
  expect(await readFile(join(out, 'Equações.md'), 'utf8')).toContain(source)
})

it('mantém a árvore, converte links nos dois sentidos e leva um único PDF, inclusive sem a origem', async () => {
  const book = add('Física', 'notebook')
  const a = add('Lei #1', 'page', book)
  const sub = add('Capítulo 2', 'notebook', book)
  const b = add('Aceleração', 'page', sub)
  const name = randomUUID() + '.pdf'
  const card = '<figure data-notarium="document"><a href="../assets/' + name + '">Aula 1.pdf</a></figure>'
  const pdf = await readFile(mediaPath('duas-paginas.pdf'))
  await writeFile(join(root, 'assets', name), pdf)
  notes.set(a, '# Lei\n\n[**Veja**](' + noteLink(b) + ') e [caderno](' + notebookLink(book) + ')\n\n' + card)
  notes.set(b, '[Lei](' + noteLink(a) + ')\n\n' + card)
  add('Privada')
  const { summary, commit } = await planNoteExport(root, snapshot, book)
  expect(summary).toMatchObject({ name: 'Física', notes: 2, notebooks: 2, links: 3, assets: 1 })
  expect(summary.examples).toEqual(['Lei #1.md', 'Capítulo 2/Aceleração.md'])
  expect(await readdir(testRoot)).toEqual(['Perfil local'])
  const out = await commit(testRoot)
  await rm(root, { recursive: true })
  const first = await readFile(join(out, 'Lei #1.md'), 'utf8')
  const second = await readFile(join(out, 'Capítulo 2', 'Aceleração.md'), 'utf8')
  expect(first).toContain('[**Veja**](Cap%C3%ADtulo%202/Acelera%C3%A7%C3%A3o.md) e [caderno](./)')
  expect(second).toContain('[Lei](../Lei%20%231.md)')
  expect(first).toContain('[Aula 1.pdf](_resources/Aula%201.pdf)')
  expect(second).toContain('[Aula 1.pdf](../_resources/Aula%201.pdf)')
  expect(first + second).not.toMatch(/(?:folio-local|arvotsuki|notarium):|\.\.\/assets\//)
  expect(await readdir(join(out, '_resources'))).toEqual(['Aula 1.pdf'])
  expect(await readFile(join(out, '_resources', 'Aula 1.pdf'))).toEqual(pdf)
  expect(summary.bytes).toBe(Buffer.byteLength(first + second) + pdf.length)
  const empty = join(testRoot, 'Nova biblioteca')
  await mkdir(join(empty, 'assets'), { recursive: true })
  const reimport = await planNoteImport([out], true)
  expect(reimport.summary).toMatchObject({ notes: 2, notebooks: 2, links: 3, assets: 1, warnings: [] })
  const entries = await reimport.commit(empty, async rows => rows)
  const one = entries.find(e => e.item.name === 'Lei #1')!
  const two = entries.find(e => e.item.name === 'Aceleração')!
  expect(one.markdown).toContain(noteLink(two.item.id))
  expect(two.markdown).toContain(noteLink(one.item.id))
  expect(one.markdown).toContain(notebookLink(entries[0].item.id))
  const files = await readdir(join(empty, 'assets'))
  expect(files).toHaveLength(1)
  expect(await readFile(join(empty, 'assets', files[0]))).toEqual(pdf)
  for (const note of [one, two]) expect(note.markdown).toContain('<a href="../assets/' + files[0] + '">Aula 1.pdf</a>')
})

it('não altera código, formatação nem metadados existentes e adapta links em HTML e imagens', async () => {
  const a = add('A')
  const b = add('B')
  const heading = randomUUID(), table = randomUUID()
  const url = '../assets/' + randomUUID() + '.png'
  await writeFile(join(root, 'assets', url.split('/').at(-1)!), 'imagem')
  const code = '[Literal](' + noteLink(b) + ')'
  const yaml = '---\r\ntitle: Autor\r\nprojeto: Original\r\n'
  const tag = randomUUID()
  snapshot.tags.tags.push({ id: tag, name: 'Mudou', color: '#112233', parentId: null, pageIds: [a] })
  notes.set(a, yaml + '---\r\n\r\n`' + code + '`\n\n```md\n' + code + '\n```\n\n' +
    '<table><tr><td><a href="' + headingLink(b, heading) + '">Ver</a></td></tr></table>\n\n' +
    '[Tabela](' + tableLink(b, table) + ')\n\n<img src="' + url + '" alt="Lago" width="200">\n\n' +
    '![Lago](' + url + ')\n\n[#Antiga](arvotsuki://tag/' + tag + ')\n\n**<span data-notarium-tag="' + tag + '">#Antiga</span>**')
  notes.set(b, '<h2 data-heading-id="' + heading + '">Área</h2>\n\n<table data-table-id="' + table + '"><tr><td>1</td></tr></table>')
  const { summary, commit } = await planNoteExport(root, snapshot, null)
  const out = await commit(testRoot)
  const body = await readFile(join(out, 'A.md'), 'utf8')
  expect(body.startsWith(yaml)).toBe(true)
  expect(body).toContain('tags: ["Mudou"]')
  expect(body).toContain('#Mudou')
  expect(body).toContain('**#Mudou**')
  expect(body.split(code)).toHaveLength(3)
  expect(body).toContain('href="B.md#heading-' + heading + '"')
  expect(body).toContain('[Tabela](B.md#table-' + table + ')')
  expect(body).toContain('<img src="_resources/Lago.png" alt="Lago" width="200">')
  expect(body).toContain('![Lago](_resources/Lago.png)')
  const target = await readFile(join(out, 'B.md'), 'utf8')
  expect(target).toContain('id="heading-' + heading + '"')
  expect(target).toContain('id="table-' + table + '"')
  expect(summary).toMatchObject({ links: 2, assets: 1 })
})

it('preserva HTML literal, título do link e o cabeçalho com dados específicos do aplicativo de origem', async () => {
  const a = add('Raiz')
  const b = add('Destino')
  const href = noteLink(b)
  const literal = '<code>[Literal](' + href + ')</code>'
  const prefix = '---\nproject: &project\n  name: Introduction\nowner: *project\n---\n\n'
  notes.set(a, prefix + literal + '\n\n[Ver](' + href + ' "' + href + '")')
  const { summary, commit } = await planNoteExport(root, snapshot, null)
  const out = await commit(testRoot)
  const text = await readFile(join(out, 'Raiz.md'), 'utf8')
  expect(text).toBe(prefix + literal + '\n\n[Ver](Destino.md "' + href + '")')
  expect(summary.links).toBe(1)
  expect(summary.warnings).toContainEqual({ path: 'Raiz.md', message: expect.stringContaining('Cabeçalho original') })
})

it('exporta uma única nota com data, propriedades, materiais e avisos de links externos e fora da seleção', async () => {
  const a = add('A')
  const b = add('B')
  const doc = randomUUID() + '.txt'
  await writeFile(join(root, 'assets', doc), 'citação')
  snapshot.headers.createdAt[a] = '2026-02-22T15:00:00.000Z'
  snapshot.headers.pages[a] = { fields: [
    { kind: 'text', name: 'Autor', value: 'Ana “A”' },
    { kind: 'file', name: 'Fonte', title: 'Texto 1.txt', value: '../assets/' + doc },
  ] }
  notes.set(a, '[Outra](' + noteLink(b) + ')\n\n[Web](https://example.org/)')
  const { summary, commit } = await planNoteExport(root, snapshot, a)
  expect(summary).toMatchObject({ notes: 1, assets: 1, notebooks: 0 })
  expect(summary.warnings.map(w => w.message).join(' ')).toMatch(/fora da seleção.*externo/)
  const out = await commit(testRoot)
  expect(await readFile(join(out, 'A.md'), 'utf8')).toContain('created: "2026-02-22T15:00:00.000Z"')
  expect(await readFile(join(out, 'A.md'), 'utf8')).toContain('"Autor": "Ana “A”"')
  expect(await readFile(join(out, 'A.md'), 'utf8')).toContain('[Fonte](_resources/Texto%201.txt)')
  expect(await readFile(join(out, '_resources', 'Texto 1.txt'), 'utf8')).toBe('citação')
  expect(await readdir(out)).not.toContain('B.md')
})

it('resolve colisões, nomes de dispositivos e caminhos impróprios sem substituir pastas ou arquivos existentes', async () => {
  const book = add('CON', 'notebook')
  for (const name of ['A', 'a', 'A', '../../a', 'aux.txt', '...', 'con', 'a:b*? ', '📒'.repeat(180)]) add(name, 'page', book)
  add('a.md', 'notebook', book)
  add('Final. ', 'notebook', book)
  const { commit } = await planNoteExport(root, snapshot, book)
  await expect(commit(join(root, 'assets'))).rejects.toThrow('fora da biblioteca')
  await writeFile(join(testRoot, '_CON'), 'existente')
  const out = await commit(testRoot)
  expect(out).toBe(join(testRoot, '_CON (2)'))
  expect(await readFile(join(testRoot, '_CON'), 'utf8')).toBe('existente')
  const names = await readdir(out)
  expect(new Set(names.map(n => n.toLowerCase()))).toHaveLength(11)
  expect(names).toContain('Final')
  expect(names).toContain('_aux.txt.md')
  expect(names).toContain('a (2).md')
  expect(names.every(n => !/[?:*]/.test(n) && !n.startsWith('.'))).toBe(true)
  expect(await commit(testRoot)).not.toBe(out)
})

it('não segue atalhos nem copia anexos ausentes, rejeita a troca de arquivo após a prévia', async () => {
  const id = add('Seleção')
  const good = randomUUID() + '.png', missing = randomUUID() + '.png', link = randomUUID() + '.png'
  await writeFile(join(root, 'assets', good), 'visível')
  if (process.platform !== 'win32') await symlink(join(root, 'assets', good), join(root, 'assets', link))
  notes.set(id, [good, missing, link].map(n => '![' + n + '](../assets/' + n + ')').join('\n\n'))
  const { commit, summary } = await planNoteExport(root, snapshot, id)
  expect(summary.assets).toBe(1)
  expect(summary.warnings.filter(w => w.message.includes('ausente'))).toHaveLength(2)
  await writeFile(join(root, 'assets', good), 'alteração depois da prévia')
  await expect(commit(testRoot)).rejects.toThrow('mudou')
  expect(await readdir(testRoot)).toEqual(['Perfil local'])
  expect(await readFile(join(root, 'assets', good), 'utf8')).toContain('alteração')
})

it('exporta e reimporta a cópia do projeto sem copiar o original de um vínculo externo', async () => {
  const page = add('Projetos')
  const name = randomUUID() + '.ldtk'
  const linked = 'arvotsuki://project/' + randomUUID() + '.aseprite'
  await writeFile(join(root, 'assets', name), '{"levels":[]}')
  notes.set(page, '<figure data-notarium="document"><a href="../assets/' + name + '">Mapa.ldtk</a></figure>\n\n' +
    '<figure data-notarium="document"><a href="' + linked + '">Sprite.aseprite</a></figure>')
  const plan = await planNoteExport(root, snapshot, null)
  expect(plan.summary.assets).toBe(1)
  expect(JSON.stringify(plan.summary.warnings)).toContain('Arquivos externos')
  const out = await plan.commit(testRoot)
  expect(await readdir(join(out, '_resources'))).toEqual(['Mapa.ldtk'])
  const markdown = await readFile(join(out, 'Projetos.md'), 'utf8')
  expect(markdown).toContain('[Mapa.ldtk](_resources/Mapa.ldtk)')
  expect(markdown).toContain(linked)
  const imported = await planNoteImport([out], true)
  const rows = await imported.commit(root, async rows => rows)
  expect(rows.find(entry => entry.item.name === 'Projetos')?.markdown).toMatch(/<a href="\.\.\/assets\/[a-f\d-]+\.ldtk">Mapa.ldtk<\/a>/)
})

it('exporta uma extensão personalizada junto da nota e a recupera da pasta de recursos', async () => {
  const page = add('Desenhos')
  const name = randomUUID() + '.xcf'
  await writeFile(join(root, 'assets', name), 'desenho')
  notes.set(page, '<figure data-notarium="document"><a href="../assets/' + name + '">Retrato.xcf</a></figure>')
  const plan = await planNoteExport(root, snapshot, null)
  expect(plan.summary.assets).toBe(1)
  const out = await plan.commit(testRoot)
  expect(await readFile(join(out, '_resources', 'Retrato.xcf'), 'utf8')).toBe('desenho')
  const imported = await planNoteImport([out], true)
  const rows = await imported.commit(root, async rows => rows)
  const markdown = rows.find(entry => entry.item.name === 'Desenhos')?.markdown
  expect(markdown).toMatch(/<a href="\.\.\/assets\/[a-f\d-]+\.xcf">Retrato.xcf<\/a>/)
  expect(markdown).not.toContain(name)
})
