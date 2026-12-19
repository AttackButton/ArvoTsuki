// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { planNoteImport } from '../electron/note-import'
import type { ImportedEntry } from '../src/shared/note-transfer'
import { noteLink, notebookLink } from '../src/shared/note-link'
import { validateMove } from '../src/shared/tree'

let base: string, folder: string, library: string
const pdf = Buffer.from('%PDF-1.7\nconteúdo')
const png = Buffer.from('89504e470d0a1a0a', 'hex')
const assets = () => readdir(join(library, 'assets'))
const collect = async (entries: ImportedEntry[]) => entries

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'folio-import-'))
  folder = join(base, 'Estudos')
  library = join(base, 'Perfil')
  await mkdir(folder)
  await mkdir(join(library, 'assets'), { recursive: true })
})
afterEach(async () => { await rm(base, { recursive: true, force: true }) })

async function put(relative: string, data: string | Buffer) {
  const path = join(folder, relative)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
  return path
}

it('planeja sem escrever, resolve referências recíprocas e copia só os anexos alcançados', async () => {
  const source = '# Estudar\n\n[Próxima](Aulas/Li%C3%A7%C3%A3o%201.md) · [Pasta](Aulas/)\n\n![[manual.pdf]]'
  const file = await put('Comece aqui.md', source)
  await put('Aulas/Lição 1.md', '[[Comece aqui|Voltar]]\n\n[Guia](../manual.pdf)\n\n![[figura.png|250]]')
  await put('manual.pdf', pdf)
  await put('imagens/figura.png', png)
  await put('imagens/ignorada.png', png)
  await put('.obsidian/oculta.md', 'oculta')
  const plan = await planNoteImport([folder], true)
  expect(plan.summary).toMatchObject({
    name: 'Estudos', notes: 2, notebooks: 2, assets: 2, bytes: pdf.length + png.length, links: 3,
  })
  expect(await assets()).toEqual([])
  const entries = await plan.commit(library, collect)
  const [root, sub, lesson, start] = entries
  expect(entries.map(e => e.item.name)).toEqual(['Estudos', 'Aulas', 'Lição 1', 'Comece aqui'])
  expect(validateMove(entries.map(e => e.item), root.item.id, null)).toBeNull()
  expect(lesson.item.parentId).toBe(sub.item.id)
  expect(start.markdown).toContain(noteLink(lesson.item.id))
  expect(start.markdown).toContain(notebookLink(sub.item.id))
  expect(lesson.markdown).toContain('[Voltar](' + noteLink(start.item.id) + ')')
  expect(lesson.markdown).toContain('width="250"')
  const stored = await assets()
  expect(stored.length).toBe(2)
  const shared = stored.find(name => name.endsWith('.pdf'))!
  expect(lesson.markdown).toContain(shared)
  expect(start.markdown).toContain(shared)
  expect(await readFile(file, 'utf8')).toBe(source)
  await rename(folder, folder + '-desconectada')
  expect(await readFile(join(library, 'assets', shared))).toEqual(pdf)
})

it('resolve caminhos a partir do cofre quando falta um destino relativo e respeita caminhos explícitos', async () => {
  await put('Aulas/Um.md', '[Guia](Guias/Guia.md) [Local](Livro.md) [Ausente](./Guias/Guia.md)')
  await put('Aulas/Livro.md', 'local')
  await put('Livro.md', 'raiz')
  await put('Guias/Guia.md', 'guia')
  const plan = await planNoteImport([folder], true)
  const entries = await plan.commit(library, collect)
  const text = entries.find(e => e.item.name === 'Um')!.markdown!
  expect(text).toContain(noteLink(entries.find(e => e.markdown === 'guia')!.item.id))
  expect(text).toContain(noteLink(entries.find(e => e.markdown === 'local')!.item.id))
  expect(text).not.toContain(noteLink(entries.find(e => e.markdown === 'raiz')!.item.id))
  expect(plan.summary.links).toBe(2)
  expect(plan.summary.warnings[0].message).toContain('./Guias/Guia.md')
})

it('avisa sobre nomes ambíguos, anexos inválidos, arquivos ausentes e caminhos fora da raiz', async () => {
  await put('A/Nota.md', 'A')
  await put('B/Nota.md', 'B')
  await put('Início.md', '[[Nota]]\n\n![[não-há.pdf]]\n\n[Arquivo](%2E%2E/privado.pdf)\n\n![Figura](falsa.png)')
  await put('../privado.pdf', pdf)
  await put('falsa.png', 'falsa')
  const plan = await planNoteImport([folder], true)
  const messages = plan.summary.warnings.filter(w => w.path === 'Início.md').map(w => w.message).join('\n')
  expect(messages).toMatch(/ambíguo/)
  expect(messages).toMatch(/fora da pasta/)
  expect(messages).toMatch(/não-há.pdf/)
  expect(messages).toMatch(/falsa.png/)
  expect(plan.summary.assets).toBe(0)
  const entries = await plan.commit(library, collect)
  const text = entries.find(e => e.item.name === 'Início')!.markdown
  expect(text).toContain('[[Nota]]')
  expect(text).not.toMatch(/(?:folio-local|arvotsuki|notarium):\/\/note|\.\.\/assets/)
  expect(await assets()).toEqual([])
})

it('arquivos soltos e seleção sem subpastas mantêm anexos diretos sem trazer notas vizinhas', async () => {
  const entry = await put('Guia.md', '[Link](sub/outra.md)\n\n![Imagem](sub/imagem.png)')
  await put('sub/outra.md', 'Vizinha')
  await put('sub/imagem.png', png)
  await put('Vizinha.md', 'Vizinha')
  for (const [paths, notes] of [[[entry], 1], [[folder], 2]] as const) {
    const plan = await planNoteImport([...paths], false)
    expect(plan.summary).toMatchObject({ notes, notebooks: 1, assets: 1, links: 0 })
    expect(plan.summary.warnings.some(w => w.message.includes('outra.md'))).toBe(true)
    const imported = await plan.commit(library, collect)
    expect(imported.find(e => e.item.kind === 'page' && e.item.name === 'Guia')?.markdown).toContain('../assets/')
  }
  expect(await assets()).toHaveLength(1)
})

it('lê os dados do Joplin e diferencia uma nota do anexo TXT dentro de _resources', async () => {
  const id = '0123456789abcdef'.repeat(2), file = 'abcdef0123456789'.repeat(2)
  await put('Origem.md', '[Destino](:/' + id + ')\n\n[Anexo](:/' + file + ')')
  await put('sub/importada.md', '---\ntitle: Direitos\nid: ' + id + '\ncreated: 2026-05-12T12:00:00Z\ntags: [Estudo]\nAutor: Ana\n---\n\nTexto')
  await put('_resources/' + file + '.txt', 'anexo')
  const plan = await planNoteImport([folder], true)
  expect(plan.summary).toMatchObject({ notes: 2, notebooks: 2, assets: 1, links: 1 })
  const entries = await plan.commit(library, collect)
  const target = entries.find(e => e.item.name === 'Direitos')!
  expect(target).toMatchObject({ createdAt: '2026-05-12T12:00:00.000Z', tags: ['Estudo'], properties: { Autor: 'Ana' } })
  const start = entries.find(e => e.item.name === 'Origem')!
  expect(start.markdown).toContain(noteLink(target.item.id))
  expect(start.markdown).toContain('.txt')
})

it('preserva cadernos vazios e permite um caderno pessoal chamado _resources em outro nível', async () => {
  await mkdir(join(folder, 'Projetos'))
  await put('Início.md', '[Projetos](Projetos/)')
  await put('Pessoal/_resources/Meus links.md', 'Texto')
  const plan = await planNoteImport([folder], true)
  expect(plan.summary).toMatchObject({ notes: 2, notebooks: 4, links: 1, examples: ['Início.md', 'Pessoal/_resources/Meus links.md'] })
  const entries = await plan.commit(library, collect)
  const empty = entries.find(e => e.item.name === 'Projetos')!
  expect(entries.find(e => e.item.name === 'Início')?.markdown).toContain(notebookLink(empty.item.id))
})

it('uma nota individual também pode referenciar anexos TXT da exportação portátil', async () => {
  const note = await put('Leitura.md', '[Roteiro](_resources/Roteiro.txt)')
  await put('_resources/Roteiro.txt', 'Trecho')
  const plan = await planNoteImport([note], false)
  expect(plan.summary).toMatchObject({ notes: 1, assets: 1 })
  const [, entry] = await plan.commit(library, collect)
  expect(entry.markdown).toContain('data-notarium="document"')
})

it('converte HTML e mantém TXT literal sem executar ou resolver elementos como links', async () => {
  const text = await put('Texto.txt', '# Texto\n<script>\n![[imagem.png]]\n**todos**')
  await put('imagem.png', png)
  const html = await put('Anotação.htm', '<h1>Exemplo</h1><p><b>Importante</b></p><script>apagar()</script>')
  const plan = await planNoteImport([text, html], false)
  expect(plan.summary).toMatchObject({ notes: 2, assets: 0, links: 0 })
  expect(plan.summary.warnings).toContainEqual({ path: 'Anotação.htm', message: expect.stringContaining('HTML') })
  const [, first, second] = await plan.commit(library, collect)
  expect(first.markdown).toContain('<p># Texto</p>')
  expect(first.markdown).toContain('&lt;script&gt;')
  expect(first.markdown).toContain('![[imagem.png]]')
  expect(second.markdown).toContain('# Exemplo')
  expect(second.markdown).not.toContain('apagar()')
})

it('se a nota muda ou a transação falha, desfaz só as novas cópias', async () => {
  const path = await put('Plano.md', '[PDF](livro.pdf)')
  await put('livro.pdf', pdf)
  const modified = await planNoteImport([folder], true)
  await writeFile(path, '[Manual](livro.pdf)')
  await expect(modified.commit(library, collect)).rejects.toThrow('mudou')
  expect(await assets()).toEqual([])
  const retry = await planNoteImport([folder], true)
  await expect(retry.commit(library, async () => { throw Error('rollback') })).rejects.toThrow('rollback')
  expect(await assets()).toEqual([])
  await (await planNoteImport([folder], true)).commit(library, collect)
  const existing = await assets()
  await expect((await planNoteImport([folder], true)).commit(library, async () => { throw Error('rollback') })).rejects.toThrow('rollback')
  expect(await assets()).toEqual(existing)
})

it('recusa anexos alterados entre a prévia e a confirmação', async () => {
  await put('Plano.md', '[PDF](livro.pdf)')
  const path = await put('livro.pdf', pdf)
  const plan = await planNoteImport([folder], true)
  await writeFile(path, '%PDF-1.7 EDITADO')
  await expect(plan.commit(library, collect)).rejects.toThrow('mudou')
  expect(await assets()).toEqual([])
})

it.skipIf(process.platform === 'win32')('ignora links simbólicos e revalida os ancestrais antes da cópia', async () => {
  const note = await put('Plano.md', '![A](sub/foto.png) ![B](outra.png)')
  const target = await put('sub/foto.png', png)
  await symlink(target, join(folder, 'outra.png'))
  await symlink(note, join(folder, 'Alias.md'))
  const plan = await planNoteImport([folder], true)
  expect(plan.summary).toMatchObject({ notes: 1, assets: 1 })
  await rename(join(folder, 'sub'), join(base, 'fora'))
  await symlink(join(base, 'fora'), join(folder, 'sub'), 'dir')
  await expect(plan.commit(library, collect)).rejects.toThrow()
  expect(await assets()).toEqual([])
  await expect(planNoteImport([join(folder, 'Alias.md')], true)).rejects.toThrow()
})
