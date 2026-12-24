import { mediaPath } from './synthetic/paths'
// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { backupManifest, copyBackup } from '../electron/backup-copy'
import { findNativeLibrary, inspectBackup, isBackupFolder, restoreBackup } from '../electron/backup-restore'
import { importAttachment } from '../electron/document-file'
import { parseSettings, settingsFileName } from '../electron/settings-file'
import { Library } from '../electron/storage'
import { noteLink } from '../src/shared/note-link'
import { pdfHref } from '../src/shared/pdf-link'

let tmp: string, live: string, target: string, lib: Library, id: string, signal: AbortSignal

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'restore-')))
  live = join(tmp, 'live')
  target = join(tmp, 'new')
  await mkdir(target)
  signal = new AbortController().signal
  lib = await Library.open(live, 'pt-BR', { examples: false })
  const group = await lib.create('notebook', null, 'Aulas')
  id = (await lib.create('page', group.id, 'Introdução', 'Resumo')).id
})
afterEach(async () => {
  await lib.close()
  await rm(tmp, { recursive: true, force: true })
})

async function backup() {
  const capture = await lib.captureBackup(signal)
  try { return await copyBackup(capture.directory, tmp, signal) }
  finally { await capture.dispose() }
}

it('distingue notas avulsas, uma biblioteca aberta e uma cópia datada ou renomeada', async () => {
  const collection = join(tmp, 'pages')
  await mkdir(collection)
  await writeFile(join(collection, 'Aula.md'), 'Texto')
  expect(await findNativeLibrary(collection)).toBeUndefined()
  expect(await findNativeLibrary(join(collection, 'Aula.md'))).toBeUndefined()
  expect(await isBackupFolder(live)).toBe(false)
  expect(await findNativeLibrary(live)).toBe(live)
  await expect(inspectBackup(live)).rejects.toThrow()
  const original = await backup()
  const renamed = join(tmp, 'Cópia de segurança')
  await rename(original, renamed)
  expect(await isBackupFolder(renamed)).toBe(true)
  for (const part of ['', 'pages', 'trash', 'assets', 'pages/.recovery', 'pages/' + id + '.md']) {
    expect(await findNativeLibrary(join(renamed, part))).toBe(renamed)
  }
  await unlink(join(renamed, backupManifest))
  expect(await isBackupFolder(renamed)).toBe(true)
  await unlink(join(renamed, settingsFileName))
  const old = await inspectBackup(renamed)
  expect(old).toMatchObject({ settings: false, trashGroups: 0, trash: 0 })
  await restoreBackup(renamed, target, old.fingerprint, signal)
  expect(await readFile(join(target, 'pages', id + '.md'))).toEqual(await readFile(join(renamed, 'pages', id + '.md')))
})

it('restaura um backup com a opção antiga de recolher listas sem alterar a cópia datada', async () => {
  const prefs = { theme: 'light', showHeadingFoldControls: false, foldControlsOnHover: false } as const
  await lib.setPreferences(prefs)
  const legacy = JSON.stringify({ showListFoldControls: true, foldControlsOnHover: false })
  const captured = await lib.captureBackup(signal)
  let source: string
  try {
    await writeFile(join(captured.directory, 'fold-controls.json'), legacy)
    const path = join(captured.directory, settingsFileName)
    const file = JSON.parse(await readFile(path, 'utf8'))
    file.settings.showListFoldControls = true
    await writeFile(path, JSON.stringify(file))
    source = await copyBackup(captured.directory, tmp, signal)
  } finally { await captured.dispose() }
  const preview = await inspectBackup(source)
  const exported = await readFile(join(source, settingsFileName), 'utf8')
  expect(parseSettings(exported, ['por', 'eng']).settings).toMatchObject(prefs)
  await restoreBackup(source, target, preview.fingerprint, signal)
  const restored = await Library.open(target)
  try {
    expect(restored.preferenceWarning).toBeNull()
    expect(await restored.preferences()).toMatchObject(prefs)
    expect(await restored.portableSettings()).not.toContain('showListFoldControls')
    expect(JSON.parse(await readFile(join(target, 'fold-controls.json'), 'utf8'))).toEqual({ foldControlsOnHover: false })
  } finally { await restored.close() }
  expect(await readFile(join(source, 'fold-controls.json'), 'utf8')).toBe(legacy)
  expect(await readFile(join(source, settingsFileName), 'utf8')).toBe(exported)
})

it('recupera duas vezes títulos, UUIDs, links, histórico, Lixeira, configurações e duas leituras do mesmo PDF', async () => {
  const book = await importAttachment(live, mediaPath('duas-paginas.pdf'))
  const first = await lib.attachmentDocument(book, { type: 'mark', page: 1, boxes: [], label: 'Original' })
  const copy = await lib.attachmentDocument(book, { type: 'copy', name: 'Revisão.pdf', clean: true })
  const secondBook = { ...book, documentId: copy.id }
  const second = await lib.attachmentDocument(secondBook, { type: 'mark', page: 2, boxes: [], label: 'Revisão' })
  const link = pdfHref({ reading: second.id, mark: second.marks[0].id, origin: id, file: first.id,
    occurrence: randomUUID(), page: 2, format: 'panel', color: 'none' })
  const markdown = '[Resumo](' + noteLink(id) + ')\n\n[PDF](' + link + ')'
  const references = await lib.create('page', null, 'Leituras', markdown)
  const deleted = await lib.create('notebook', null, 'Arquivadas')
  const archived = await lib.create('page', deleted.id, 'Mais tarde', 'Ler')
  await lib.remove(deleted.id)
  await lib.setPreferences({ theme: 'dark', confirmMediaDeletion: false })
  const { revision } = await lib.readPage(id)
  await lib.savePageVersion(id, revision, 'Rascunho')
  await lib.checkpointPage(id, 'Edição pendente', revision)
  const tree = await lib.list()
  const source = await backup()
  const before = await readdir(source)
  const db = await readFile(join(source, 'library.sqlite'))
  const preview = await inspectBackup(source)
  expect(preview).toMatchObject({ notes: 2, notebooks: 1, trashGroups: 1, trash: 2, attachments: 1, settings: true })
  await lib.rename(id, 'Nova versão')
  for (const destination of [target, await mkdtemp(join(tmp, 'second-'))]) {
    await restoreBackup(source, destination, preview.fingerprint, signal)
    expect(await readFile(join(destination, 'library.sqlite'))).toEqual(db)
    expect(await isBackupFolder(destination)).toBe(false)
    const restored = await Library.open(destination)
    try {
      expect(await restored.list()).toEqual(tree)
      expect(await restored.preferences()).toMatchObject({ theme: 'dark', confirmMediaDeletion: false })
      expect((await restored.readPage(references.id)).markdown).toBe(markdown)
      expect((await restored.attachmentDocument(book)).marks).toEqual(first.marks)
      expect((await restored.attachmentDocument(secondBook)).marks).toEqual(second.marks)
      expect(await restored.listPageVersions(id)).toMatchObject([{ label: 'Rascunho' }])
      const [recovery] = await restored.listRecoveries()
      expect(await restored.readRecovery(recovery.id)).toBe('Edição pendente')
      expect(await restored.listTrash()).toMatchObject([{ id: deleted.id }])
      await restored.restore(deleted.id, null)
      expect((await restored.readPage(archived.id)).markdown).toBe('Ler')
    } finally { await restored.close() }
  }
  expect(await readFile(join(source, 'library.sqlite'))).toEqual(db)
  expect(await readdir(source)).toEqual(before)
  expect(await lib.pageName(id)).toBe('Nova versão')
})

it('conta cada raiz da Lixeira uma vez, inclusive uma nota excluída antes de seu caderno', async () => {
  const group = await lib.create('notebook', null, 'Projeto')
  const sub = await lib.create('notebook', group.id, 'Fase 1')
  const separate = await lib.create('page', sub.id, 'Avulsa')
  await lib.create('page', sub.id, 'Ainda no caderno')
  await lib.remove(separate.id)
  await lib.remove(group.id)
  const entries = await lib.listTrash()
  const source = await backup()
  const preview = await inspectBackup(source)
  expect(preview).toMatchObject({ trashGroups: 2, trash: 4, notebooks: 1, notes: 1 })
  await restoreBackup(source, target, preview.fingerprint, signal)
  const restored = await Library.open(target)
  try {
    expect(await restored.listTrash()).toEqual(entries)
    await restored.restore(group.id, null)
    expect(await restored.listTrash()).toMatchObject([{ id: separate.id, notebookCount: 0, pageCount: 1 }])
  } finally { await restored.close() }
})

it('uma cópia antiga sem entryId mostra uma linha por item, como a biblioteca restaurada', async () => {
  const group = await lib.create('notebook', null, 'Arquivo')
  await lib.create('page', group.id, 'Nota antiga')
  await lib.remove(group.id)
  const source = await backup()
  await unlink(join(source, backupManifest))
  const file = join(source, 'library.sqlite')
  const db = new DatabaseSync(file)
  try {
    db.exec(`
      DROP INDEX trash_groups;
      ALTER TABLE trash_items DROP COLUMN entryId;
      ALTER TABLE trash_items DROP COLUMN parentPath;
      ALTER TABLE trash_items DROP COLUMN deletedAt;
    `)
  } finally { db.close() }
  const original = await readFile(file)
  const preview = await inspectBackup(source)
  expect(preview).toMatchObject({ trashGroups: 2, trash: 2 })
  await restoreBackup(source, target, preview.fingerprint, signal)
  const restored = await Library.open(target)
  try {
    expect(await restored.listTrash()).toHaveLength(2)
  } finally { await restored.close() }
  expect(await readFile(file)).toEqual(original)
})

it('recusa arquivos perdidos e bytes alterados, mesmo com o mesmo tamanho', async () => {
  const source = await backup()
  const path = join(source, 'pages', id + '.md')
  const before = await inspectBackup(source)
  await writeFile(path, (await readFile(path, 'utf8')).replace('Resumo', 'Texto.'))
  await expect(restoreBackup(source, target, before.fingerprint, signal)).rejects.toThrow('mudou')
  expect(await readdir(target)).toEqual([])
  const fresh = await inspectBackup(source)
  await expect(restoreBackup(source, target, fresh.fingerprint, signal)).rejects.toThrow('danificado')
  expect(await readdir(target)).not.toContain('library.sqlite')
  await unlink(path)
  await expect(inspectBackup(source)).rejects.toThrow('danificado')
})

it('não tenta restaurar uma pasta parcial, um banco corrompido ou um PDF ausente', async () => {
  const book = await importAttachment(live, mediaPath('duas-paginas.pdf'))
  await lib.attachmentDocument(book, { type: 'mark', page: 1, boxes: [], label: 'Trecho' })
  const original = await backup()
  const partial = join(tmp, 'interrompido.partial')
  await rename(original, partial)
  await expect(inspectBackup(partial)).rejects.toThrow()
  await rename(partial, original)
  await unlink(join(original, backupManifest))
  await unlink(join(original, 'assets', basename(book.src)))
  await expect(inspectBackup(original)).rejects.toThrow('danificado')
  await writeFile(join(original, 'library.sqlite'), 'Outro arquivo')
  await expect(inspectBackup(original)).rejects.toThrow('danificado')
})

it('recusa destino existente e cancelamento sem mudar a biblioteca ou a origem', async () => {
  const source = await backup()
  const before = await inspectBackup(source)
  await expect(restoreBackup(source, live, before.fingerprint, signal)).rejects.toThrow('vazia')
  await expect(restoreBackup(source, target, before.fingerprint, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  expect(await readdir(target)).toEqual([])
  expect(await inspectBackup(source)).toEqual(before)
  expect((await lib.readPage(id)).markdown).toBe('Resumo')
})

it('interrompe a cópia de um vídeo antes de publicar o banco', async () => {
  const asset = join('assets', randomUUID() + '.mp4')
  await writeFile(join(live, asset), Buffer.alloc(2 ** 20))
  const source = await backup()
  const before = await inspectBackup(source)
  const controller = new AbortController()
  const check = controller.signal.throwIfAborted.bind(controller.signal)
  vi.spyOn(controller.signal, 'throwIfAborted').mockImplementation(() => {
    if (existsSync(join(target, asset))) controller.abort()
    check()
  })
  await expect(restoreBackup(source, target, before.fingerprint, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await readdir(target)).not.toContain('library.sqlite')
  expect(await inspectBackup(source)).toEqual(before)
})

it('rejeita arquivos inesperados que aparecem no destino durante a cópia', async () => {
  const source = await backup()
  const before = await inspectBackup(source)
  const extra = join(target, 'backup-location.json')
  const check = signal.throwIfAborted.bind(signal)
  vi.spyOn(signal, 'throwIfAborted').mockImplementation(() => {
    if (existsSync(join(target, '.restoring.sqlite')) && !existsSync(extra)) writeFileSync(extra, '{}')
    check()
  })
  await expect(restoreBackup(source, target, before.fingerprint, signal)).rejects.toThrow('destino mudou')
  expect(await readdir(target)).not.toContain('library.sqlite')
  expect(await inspectBackup(source)).toEqual(before)
})

it('ignora miniaturas do sistema operacional antes e depois da cópia', async () => {
  await writeFile(join(live, 'assets', 'Thumbs.db'), 'cache')
  const source = await backup()
  await writeFile(join(source, '.DS_Store'), 'cache')
  const before = await inspectBackup(source)
  expect(before.attachments).toBe(0)
  await restoreBackup(source, target, before.fingerprint, signal)
  expect(await readdir(join(target, 'assets'))).toEqual([])
})

it('aceita a indentação anterior do esquema, mas recusa um gatilho alterado com o mesmo nome', async () => {
  const source = await backup()
  await unlink(join(source, backupManifest))
  const modify = (transform: (sql: string) => string) => {
    const db = new DatabaseSync(join(source, 'library.sqlite'))
    try {
      const original = db.prepare("SELECT sql FROM sqlite_schema WHERE type='trigger' AND name='remember_page_name'").get()
      db.exec('DROP TRIGGER remember_page_name')
      db.exec(transform(String(original?.sql)))
    } finally { db.close() }
  }
  modify(sql => sql.replaceAll('\n', '\r\n      '))
  expect((await inspectBackup(source)).notes).toBe(1)
  modify(sql => sql.replace('BEGIN', 'BEGIN DELETE FROM items;'))
  await expect(inspectBackup(source)).rejects.toThrow('danificado')
})

it.skipIf(process.platform === 'win32')('recusa links físicos ou simbólicos em uma cópia externa', async () => {
  const source = await backup()
  const fake = join(source, 'assets', randomUUID() + '.pdf')
  for (const create of [link, symlink]) {
    await create(join(source, 'pages', id + '.md'), fake)
    await expect(inspectBackup(source)).rejects.toThrow()
    await unlink(fake)
  }
  await symlink(join(live, 'assets'), join(source, 'assets', 'alias'))
  await expect(inspectBackup(source)).rejects.toThrow()
})

it.each([
  "INSERT INTO pending_purge (id, location) VALUES(?, 'pages')",
  'INSERT INTO pending_restore (id) VALUES(?)',
  'INSERT INTO pending_trash (id) VALUES(?)',
])('recusa uma fila de exclusão que prejudicaria uma nota ativa (%s)', async command => {
  const source = await backup()
  await unlink(join(source, backupManifest))
  const db = new DatabaseSync(join(source, 'library.sqlite'))
  try { db.prepare(command).run(id) } finally { db.close() }
  await expect(inspectBackup(source)).rejects.toThrow('danificado')
})
