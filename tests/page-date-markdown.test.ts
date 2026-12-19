// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Library } from '../electron/storage'
import type { TreeManifest } from '../electron/tree-manifest'
import { defaultPageDateFormat, formatPageDate } from '../src/shared/page-date'

const bom = '\uFEFF'
const yearOnly = { ...defaultPageDateFormat, weekday: false, day: false, month: false, time: false }

describe('data de criação no arquivo Markdown', () => {
  let directory: string
  let library: Library
  let parentId: string
  const pathOf = (id: string) => join(directory, 'pages', id + '.md')
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'folio-page-date-'))
    library = await Library.open(directory)
    parentId = (await library.create('notebook', null, 'Aulas')).id
  })
  afterEach(async () => {
    await library.close()
    await rm(directory, { recursive: true, force: true })
  })

  it.each(['---', '+++'])('preserva metadados %s, BOM, CRLF e o corpo ao aplicar e retirar a data', async (fence) => {
    const head = bom + [fence, fence === '---' ? 'tags: [aulas]' : 'tags = ["aulas"]', fence, ''].join('\r\n')
    const body = '\r\n| Artigo | Tema |\r\n| --- | --- |\r\n| 5º | Saúde 📚 |\r\n\r\n'
    const original = head + body
    const { id } = await library.create('page', parentId, 'Resumo', original)
    const snapshot = await library.readPage(id)
    expect((await library.preferences()).includePageDateInMarkdown).toBe(false)
    await library.setPreferences({ showPageDate: false, includePageDateInMarkdown: true, pageDateFormat: yearOnly })
    expect(await readFile(pathOf(id))).toEqual(Buffer.from(original))

    const first = await library.savePage(id, null, snapshot.revision)
    const withHeader = await readFile(pathOf(id), 'utf8')
    expect(withHeader.startsWith(head)).toBe(true)
    expect(withHeader.endsWith(body)).toBe(true)
    const year = formatPageDate(snapshot.createdAt, yearOnly).date
    expect(withHeader).toContain(year + ' <!-- notarium:created-at=')
    expect(await library.readPage(id)).toEqual({ ...snapshot, revision: first })
    expect(await library.savePage(id, null, first)).toBe(first)
    expect(await readFile(pathOf(id), 'utf8')).toBe(withHeader)

    const monthOnly = { ...yearOnly, locale: 'en-US', year: false, month: true } as const
    await library.setPreferences({ pageDateFormat: monthOnly })
    const second = await library.savePage(id, null, first)
    const changed = await readFile(pathOf(id), 'utf8')
    const month = formatPageDate(snapshot.createdAt, monthOnly).date
    expect(changed).toContain(month + ' <!-- notarium:created-at=')
    expect(changed.match(/<!-- notarium:created-at=/g)).toHaveLength(1)
    expect(second).not.toBe(first)

    await library.setPreferences({ includePageDateInMarkdown: false, showPageDate: true })
    expect(await library.savePage(id, null, second)).toBe(snapshot.revision)
    expect(await readFile(pathOf(id))).toEqual(Buffer.from(original))
  })

  it('inclui a data em uma criação com a opção ativa e nas gravações de edições', async () => {
    await library.setPreferences({ includePageDateInMarkdown: true })
    const { id } = await library.create('page', parentId, 'Nova', 'Primeira linha')
    const first = await library.readPage(id)
    expect(first.markdown).toBe('Primeira linha')
    expect(await readFile(pathOf(id), 'utf8')).toContain(' <!-- notarium:created-at=')
    const next = await library.savePage(id, 'Edição\n', first.revision)
    const bytes = await readFile(pathOf(id), 'utf8')
    expect(bytes).toContain(' <!-- notarium:created-at=')
    expect(bytes.endsWith('\n\nEdição\n')).toBe(true)
    expect(await library.readPage(id)).toEqual({ ...first, markdown: 'Edição\n', revision: next })
    await library.close()
    library = await Library.open(directory)
    expect((await library.preferences()).includePageDateInMarkdown).toBe(true)
    expect((await library.readPage(id)).createdAt).toBe(first.createdAt)
  })

  it.each([false, true])('mantém a importação idempotente com inclusão inicialmente %s', async (enabled) => {
    const markdown = bom + '# Aula 🌱\r\n\r\nTema\r\n'
    const manifest: TreeManifest = { parentId, items: [{ kind: 'page', name: 'Roteiro', markdown }] }
    await library.setPreferences({ includePageDateInMarkdown: enabled })
    const first = await library.importTree(manifest)
    const id = first.items[0].id
    const before = await library.readPage(id)
    expect(before.markdown).toBe(markdown.slice(1))
    expect((await readFile(pathOf(id), 'utf8')).includes('<!-- notarium:created-at=')).toBe(enabled)
    if (!enabled) {
      await library.setPreferences({ includePageDateInMarkdown: true })
      await library.savePage(id, null, before.revision)
    }
    expect(await library.importTree(manifest)).toEqual({ created: 0, reused: 1, items: first.items })
    const onDisk = await readFile(pathOf(id))
    for (const other of [markdown.slice(1), markdown.replaceAll('\r\n', '\n'), markdown + ' x']) {
      await expect(library.importTree({ parentId, items: [{ kind: 'page', name: 'Roteiro', markdown: other }] }))
        .rejects.toThrow(/diferente/i)
    }
    expect(await readFile(pathOf(id))).toEqual(onDisk)
  })

  it('preserva uma edição externa quando a gravação do cabeçalho disputa a revisão', async () => {
    const { id } = await library.create('page', parentId, 'Nota', 'Original')
    const before = await library.readPage(id)
    await library.setPreferences({ includePageDateInMarkdown: true })
    const external = 'Alteração de outro editor\r\n'
    await writeFile(pathOf(id), external)
    await expect(library.savePage(id, null, before.revision)).rejects.toThrow(/mudou no disco/i)
    expect(await readFile(pathOf(id), 'utf8')).toBe(external)
    const current = await library.readPage(id)
    await library.savePage(id, null, current.revision)
    expect((await library.readPage(id)).markdown).toBe(external)
  })

  it('conserva datas do usuário e comentários reservados citados dentro de blocos', async () => {
    const userText = [
      'Terça-feira, 30 de julho de 2024 16:28',
      '',
      '<!-- notarium:created-at=rascunho -->',
      '',
      '```markdown',
      'Exemplo <!-- notarium:created-at=2024-07-30T16:28:00.000Z -->',
      '',
      '```',
    ].join('\n')
    const { id } = await library.create('page', parentId, 'Rascunho', userText)
    const before = await library.readPage(id)
    await library.setPreferences({ includePageDateInMarkdown: true })
    const saved = await library.savePage(id, null, before.revision)
    expect((await library.readPage(id)).markdown).toBe(userText)
    await library.setPreferences({ includePageDateInMarkdown: false })
    await library.savePage(id, null, saved)
    expect(await readFile(pathOf(id), 'utf8')).toBe(userText)
  })

  it('trata um cabeçalho alterado externamente como texto do usuário', async () => {
    await library.setPreferences({ includePageDateInMarkdown: true, pageDateFormat: yearOnly })
    const { id } = await library.create('page', parentId, 'Edição externa', 'Corpo')
    const original = await readFile(pathOf(id), 'utf8')
    const external = original.replace(/^[^\r\n]+?(?= <!-- notarium:created-at=)/u, 'Data transcrita à mão')
    expect(external).not.toBe(original)
    await writeFile(pathOf(id), external)
    const snapshot = await library.readPage(id)
    expect(snapshot.markdown).toBe(external)
    await library.setPreferences({ includePageDateInMarkdown: false })
    await library.savePage(id, null, snapshot.revision)
    expect(await readFile(pathOf(id), 'utf8')).toBe(external)
  })

  it('conserva bytes inválidos ao receber um pedido de alterar apenas o cabeçalho', async () => {
    const { id } = await library.create('page', parentId, 'Ilegível')
    const bytes = Buffer.from([0x23, 0x20, 0xc0, 0xaf])
    await writeFile(pathOf(id), bytes)
    await library.setPreferences({ includePageDateInMarkdown: true })
    const revision = createHash('sha256').update(bytes).digest('hex')
    await expect(library.savePage(id, null, revision)).rejects.toThrow()
    expect(await readFile(pathOf(id))).toEqual(bytes)
  })
})
