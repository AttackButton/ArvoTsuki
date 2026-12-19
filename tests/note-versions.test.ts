// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync } from 'node:zlib'
import { Library } from '../electron/storage'
import { hash } from '../electron/recovery'

let lib: Library, root: string, id: string, folder: string, file: string
const markdown = '---\r\ntema: ação\r\n---\r\n\r\n# Estudo 📚\r\n\r\n$x^2$ ![Imagem](../assets/teste.png)\r\n'
const save = async (body: string, page = id) => lib.savePage(page, body, (await lib.readPage(page)).revision)
const manual = async (label: string) => lib.savePageVersion(id, (await lib.readPage(id)).revision, label)
const advance = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000)
function catalog(work: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try { work(db) } finally { db.close() }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  root = await mkdtemp(join(tmpdir(), 'folio-versions-'))
  lib = await Library.open(root)
  folder = (await lib.create('notebook', null, 'Estudos')).id
  id = (await lib.create('page', folder, 'Resumo', markdown)).id
  file = join(root, 'pages', id + '.md')
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('guarda o texto anterior ao primeiro salvamento real e respeita o intervalo por nota após reiniciar', async () => {
  await writeFile(file, '\uFEFF' + markdown)
  await lib.setPreferences({ includePageDateInMarkdown: true })
  const revision = await lib.savePage(id, null, (await lib.readPage(id)).revision)
  expect(await readFile(file, 'utf8')).toContain('notarium:created-at=')
  await save(markdown)
  await expect(lib.savePage(id, 'recusada', '0'.repeat(64))).rejects.toThrow('mudou no disco')
  expect(await lib.listPageVersions(id)).toEqual([])
  await lib.savePage(id, 'Segunda', revision)
  const versions = await lib.listPageVersions(id)
  expect(versions).toHaveLength(1)
  expect(versions[0]).toEqual({
    id: expect.any(String), pageId: id, label: null, createdAt: new Date().toISOString(),
    bytes: Buffer.byteLength(markdown), digest: hash(markdown),
  })
  expect(await lib.readPageVersion(id, versions[0].id)).toBe(markdown)
  await lib.close()
  lib = await Library.open(root)
  advance(4)
  await save('Terceira')
  expect(await lib.listPageVersions(id)).toEqual(versions)
  advance(1)
  await save('Quarta')
  const [last, first] = await lib.listPageVersions(id)
  expect(await lib.readPageVersion(id, last.id)).toBe('Terceira')
  expect(first).toEqual(versions[0])
  await lib.setPreferences({ versionIntervalMinutes: 60 })
  advance(59)
  await save('Última do dia')
  advance(24 * 60)
  await save('Dia seguinte')
  expect((await lib.listPageVersions(id)).map(row => row.digest)).toEqual([hash('Última do dia'), hash('Terceira'), hash(markdown)])
})

it('ignora vazios e repetições, valida a revisão e nomeia uma automática sem duplicar', async () => {
  const revision = (await lib.readPage(id)).revision
  await save('<p></p>\n')
  const [first] = await lib.listPageVersions(id)
  await expect(manual('Vazia')).rejects.toThrow('vazia')
  await expect(lib.savePageVersion(id, revision, 'Antiga')).rejects.toThrow('mudou no disco')
  advance(6)
  await save(markdown)
  await save('Outra')
  expect(await lib.listPageVersions(id)).toEqual([first])
  await lib.setPreferences({ versionHistoryEnabled: false })
  await save(markdown)
  for (const label of ['', '   ', 'a'.repeat(81), 'a\nb', 1 as never]) await expect(manual(label)).rejects.toThrow('nome')
  const named = await manual('   Revisão final   ')
  expect(named).toMatchObject({ id: first.id, label: 'Revisão final' })
  await expect(manual('Repetição')).rejects.toThrow('já contém')
  await save('Edição posterior')
  expect(await lib.listPageVersions(id)).toEqual([named])
})

it('restaura em nota vizinha mesmo no modo leitura, sem consumir a versão ou aceitar IDs de outra nota', async () => {
  const other = await lib.create('page', folder, 'Seguinte')
  const version = await manual('Revisada')
  await save('Texto atual')
  const original = await readFile(file)
  await lib.setPreferences({ readOnlyPageIds: [id] })
  await expect(lib.readPageVersion(other.id, version.id)).rejects.toThrow('inexistente')
  await expect(lib.restorePageVersion(other.id, version.id)).rejects.toThrow('inexistente')
  await expect(lib.deletePageVersion(other.id, version.id)).rejects.toThrow('inexistente')
  await expect(lib.readPageVersion(id, '../foo')).rejects.toThrow('inexistente')
  const copy = await lib.restorePageVersion(id, version.id)
  expect(copy).toMatchObject({ name: 'Resumo (versão Revisada)', parentId: folder, position: 1 })
  expect(copy.id).not.toBe(id)
  expect((await lib.list()).find(item => item.id === other.id)?.position).toBe(2)
  expect((await lib.readPage(copy.id)).markdown).toBe(markdown)
  expect(await readFile(file)).toEqual(original)
  expect(await lib.listPageVersions(copy.id)).toEqual([])
  expect(await lib.listPageVersions(id)).toEqual([version])
  await lib.deletePageVersion(id, version.id)
  await expect(lib.readPageVersion(id, version.id)).rejects.toThrow('inexistente')
  expect(await readFile(file)).toEqual(original)
})

it('recupera uma cópia mesmo se o arquivo atual já não puder ser decodificado', async () => {
  await save('Atual')
  const damaged = Buffer.from([0xff, 0x00])
  await writeFile(file, damaged)
  await expect(lib.readPage(id)).rejects.toThrow()
  const [version] = await lib.listPageVersions(id)
  const copy = await lib.restorePageVersion(id, version.id)
  expect((await lib.readPage(copy.id)).markdown).toBe(markdown)
  expect(await readFile(file)).toEqual(damaged)
  expect(await lib.readPageVersion(id, version.id)).toBe(markdown)
})

it('inclui versões e preferências no backup e não lê o conteúdo para calcular a assinatura ou listar', async () => {
  await lib.setPreferences({ versionIntervalMinutes: 15 })
  const before = await lib.backupMetadataDigest()
  const version = await manual('Auditoria')
  const after = await lib.backupMetadataDigest()
  expect(after).not.toBe(before)
  const snapshot = await lib.captureBackup(new AbortController().signal)
  try {
    const copy = await Library.open(snapshot.directory)
    try {
      expect((await copy.preferences()).versionIntervalMinutes).toBe(15)
      expect(await copy.readPageVersion(id, version.id)).toBe(markdown)
    } finally { await copy.close() }
  } finally { await snapshot.dispose() }
  // A valid compressed stream of the same size must still fail the digest check.
  catalog(db => db.prepare('UPDATE page_version_bodies SET data=?').run(deflateRawSync(markdown.replace('Estudo', 'Estuda'))))
  expect(await lib.backupMetadataDigest()).toBe(after)
  expect(await lib.listPageVersions(id)).toEqual([version])
  await expect(lib.readPageVersion(id, version.id)).rejects.toThrow('danificada')
  const tree = await lib.list()
  await expect(lib.restorePageVersion(id, version.id)).rejects.toThrow('danificada')
  expect(await lib.list()).toEqual(tree)
  await lib.deletePageVersion(id, version.id)
  expect(await lib.backupMetadataDigest()).toBe(before)
})

it('mantém o histórico na lixeira e expurga também os corpos comprimidos na exclusão definitiva', async () => {
  const version = await manual('Resumo')
  await lib.remove(folder)
  await expect(lib.listPageVersions(id)).rejects.toThrow('Nota inexistente')
  await lib.restore(folder, null)
  expect(await lib.readPageVersion(id, version.id)).toBe(markdown)
  await lib.remove(folder)
  await lib.purgeTrash(folder)
  catalog(db => {
    expect(db.prepare('SELECT * FROM page_versions').all()).toEqual([])
    expect(db.prepare('SELECT * FROM page_version_bodies').all()).toEqual([])
  })
})

it('aplica o prazo apenas às automáticas, mesmo com captura pausada', async () => {
  await save('Edição 2')
  const named = await manual('Manter')
  advance(8 * 24 * 60)
  await save('Edição 3')
  await save('Edição 4')
  expect(await lib.listPageVersions(id)).toHaveLength(3)
  await lib.setPreferences({ versionHistoryEnabled: false, versionRetentionDays: 7 })
  expect((await lib.listPageVersions(id)).map(row => row.digest)).toEqual([hash('Edição 3'), named.digest])
  advance(8 * 24 * 60)
  expect(await lib.listPageVersions(id)).toEqual([named])
})

it('remove as automáticas mais antigas da biblioteca para caber no limite, poupando-as se não houver espaço possível', async () => {
  const other = await lib.create('page', folder, 'Outra', 'Original')
  await save('Edição')
  const named = await manual('Nomeada')
  await save('Outra edição', other.id)
  // Simulate large compressed bodies using only the size metadata.
  catalog(db => db.exec('UPDATE page_versions SET stored=30*1024*1024'))
  await lib.setPreferences({ versionStorageMB: 64 })
  expect(await lib.listPageVersions(id)).toEqual([named])
  const remaining = await lib.listPageVersions(other.id)
  expect(remaining).toHaveLength(1)
  catalog(db => db.exec('UPDATE page_versions SET stored=64*1024*1024 WHERE label IS NOT NULL'))
  await lib.setPreferences({ versionHistoryEnabled: false })
  await save('Texto novo')
  await expect(manual('Excede o limite')).rejects.toThrow('sem espaço')
  expect(await lib.listPageVersions(other.id)).toEqual(remaining)
  expect(await lib.listPageVersions(id)).toEqual([named])
})

it('mantém a revisão salva e avisa mesmo se o histórico e a entrega do aviso falharem', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  lib.onPageVersionWarning = vi.fn(() => { throw Error('Janela fechada') })
  catalog(db => db.exec(`
    CREATE TRIGGER fail_version BEFORE INSERT ON page_version_bodies BEGIN
      SELECT RAISE(ABORT, 'Teste de falha no histórico');
    END;
  `))
  const revision = await save('Texto salvo')
  expect(await lib.readPage(id)).toMatchObject({ markdown: 'Texto salvo', revision })
  expect(lib.onPageVersionWarning).toHaveBeenCalledOnce()
  expect(await lib.listPageVersions(id)).toEqual([])
  catalog(db => db.exec('DROP TRIGGER fail_version'))
  await save('Edição')
  const [version] = await lib.listPageVersions(id)
  expect(await lib.readPageVersion(id, version.id)).toBe('Texto salvo')
})
