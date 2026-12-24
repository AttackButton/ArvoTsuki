// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAttachment } from '../electron/document-file'
import { MarkdownFiles } from '../electron/markdown-file'
import { Library } from '../electron/storage'
import { projectLinkPrefix } from '../src/shared/link-scheme'

let root: string, profile: string, drafts: string, library: Library, files: MarkdownFiles
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-markdown-drafts-'))
  profile = join(root, 'perfil')
  drafts = join(profile, 'markdown-drafts')
  library = await Library.open(profile)
  files = new MarkdownFiles(library, profile)
})
afterEach(async () => {
  await files.clear()
  await library.close()
  await rm(root, { recursive: true, force: true })
})

async function external() {
  const path = join(root, 'Anotações.Markdown')
  const original = Buffer.from('\ufeffTítulo\r\n\r\nPrimeira edição')
  await writeFile(path, original)
  const src = projectLinkPrefix + await library.registerProject(path) + '.markdown'
  const opened = await files.open(src)
  const draft = { text: opened.text + '\nRascunho!', original: opened.text, revision: opened.fingerprint }
  return { src, path, original, opened, draft }
}

it('recupera após reiniciar, preserva o vínculo e exige nova autorização da janela para gravar', async () => {
  const { src, path, original, opened, draft } = await external()
  expect(await files.readDraft(src)).toBeNull()
  expect(await readdir(profile)).not.toContain('markdown-drafts')
  await files.writeDraft(src, draft)
  expect(await readFile(path)).toEqual(original)
  const [name] = await readdir(drafts)
  expect(name).toMatch(/^[a-f0-9]{64}\.json$/)
  const record = await readFile(join(drafts, name), 'utf8')
  expect(record).not.toContain(root)
  expect(record).not.toContain(opened.revision)
  if (process.platform !== 'win32') {
    expect((await stat(drafts)).mode & 0o077).toBe(0)
    expect((await stat(join(drafts, name))).mode & 0o077).toBe(0)
  }
  await library.close()
  library = await Library.open(profile)
  files = new MarkdownFiles(library, profile)
  const current = await files.open(src)
  expect(current.fingerprint).toBe(opened.fingerprint)
  expect(current.revision).not.toBe(opened.revision)
  expect(await files.readDraft(src)).toEqual(draft)
  await expect(files.readDraft(src.replace(projectLinkPrefix, 'outro://project/'))).rejects.toThrow()
  await expect(files.save(src, draft.revision, draft.text)).rejects.toThrow()
  await expect(files.save(src, opened.revision, draft.text)).rejects.toThrow()
  expect(await readFile(path)).toEqual(original)
  const saved = await files.save(src, current.revision, draft.text)
  expect(saved.fingerprint).toBe((await files.open(src)).fingerprint)
  expect(saved.fingerprint).not.toBe(current.fingerprint)
  expect(await files.readDraft(src)).toEqual(draft)
  await files.writeDraft(src, null)
  expect(await files.readDraft(src)).toBeNull()
  expect(await readdir(drafts)).toEqual([])
})

it('detecta alterações de bytes mesmo com o mesmo texto na tela e recupera um rascunho com original movido', async () => {
  const { src, path, draft } = await external()
  await files.writeDraft(src, draft)
  await files.clear()
  await writeFile(path, draft.original)
  const reopened = await files.open(src)
  expect(reopened.text).toBe(draft.original)
  expect(reopened.fingerprint).not.toBe(draft.revision)
  expect(await files.readDraft(src)).toEqual(draft)
  await rename(path, path + '.mudou')
  await expect(files.open(src)).rejects.toThrow()
  expect(await files.readDraft(src)).toEqual(draft)
  const update = { ...draft, text: 'Ainda editável' }
  await files.writeDraft(src, update)
  expect(await files.readDraft(src)).toEqual(update)
  await files.writeDraft(src, null)
  expect(await files.readDraft(src)).toBeNull()
  expect(await readFile(path + '.mudou', 'utf8')).toBe(draft.original)
})

it('isola o mesmo anexo por perfil e biblioteca e mantém os rascunhos fora dos backups', async () => {
  const { src } = await importAttachment(profile, { name: 'Documento.md', bytes: Buffer.from('Primeira') })
  const opened = await files.open(src)
  const draft = { original: opened.text, text: 'Alterado', revision: opened.fingerprint }
  await files.writeDraft(src, draft)
  const saved = await files.save(src, opened.revision, draft.text)
  expect((await files.open(src)).text).toBe('Primeira')
  expect(await files.readDraft(saved.src)).toBeNull()
  expect(await files.readDraft(src)).toEqual(draft)
  expect(await new MarkdownFiles(library, join(root, 'outro-perfil')).readDraft(src)).toBeNull()
  const capture = await library.captureBackup(new AbortController().signal)
  try {
    expect(await readdir(capture.directory)).not.toContain('markdown-drafts')
    const other = await Library.open(capture.directory)
    try {
      const reopened = new MarkdownFiles(other, profile)
      expect(await reopened.readDraft(src)).toBeNull()
      await reopened.writeDraft(src, { ...draft, text: 'Outra biblioteca' })
      expect(await reopened.readDraft(src)).toMatchObject({ text: 'Outra biblioteca' })
      expect(await files.readDraft(src)).toEqual(draft)
    } finally { await other.close() }
  } finally { await capture.dispose() }
})

it('respeita a ordem das escritas e preserva rascunhos vazios ou com caracteres fora da codificação do arquivo', async () => {
  const { src, path, draft } = await external()
  await writeFile(path, Buffer.from('Café', 'latin1'))
  const { text: original, fingerprint: revision } = await files.open(src)
  const changed = { original, revision, text: 'Café ☀️' }
  await Promise.all([files.writeDraft(src, draft), files.writeDraft(src, changed), files.clear()])
  expect(await files.readDraft(src)).toEqual(changed)
  expect(await readdir(drafts)).toHaveLength(1)
  await files.writeDraft(src, { ...changed, text: '' })
  expect(await files.readDraft(src)).toMatchObject({ text: '' })
  await Promise.all([files.writeDraft(src, changed), files.writeDraft(src, null)])
  expect(await files.readDraft(src)).toBeNull()
  expect(await readFile(path)).toEqual(Buffer.from('Café', 'latin1'))
})

it('recusa caminhos livres, tipos estranhos e registros inválidos sem alterar o último rascunho', async () => {
  const { src, path, draft } = await external()
  await files.writeDraft(src, draft)
  for (const bad of [path, pathToFileURL(path).href, 'https://example.org/nota.md', src.replace('.markdown', '.md'),
    projectLinkPrefix + randomUUID() + '.md', '../assets/' + randomUUID() + '.md', '../pages/' + randomUUID() + '.md',
    '../assets/' + randomUUID() + '.txt', null as never]) {
    await expect(files.writeDraft(bad, draft)).rejects.toThrow()
    await expect(files.readDraft(bad)).rejects.toThrow()
    await expect(files.writeDraft(bad, null)).rejects.toThrow()
  }
  for (const bad of [{ ...draft, revision: '' }, { ...draft, text: 12 }, { ...draft, original: null },
    { ...draft, text: 'x'.repeat(4 * 1024 * 1024 + 1) }, undefined])
    await expect(files.writeDraft(src, bad as never)).rejects.toThrow()
  expect(await files.readDraft(src)).toEqual(draft)
  const [name] = await readdir(drafts)
  const file = join(drafts, name)
  const damaged = (await readFile(file, 'utf8')).replace('Rascunho!', 'Alterado!')
  await writeFile(file, damaged)
  await expect(files.readDraft(src)).rejects.toThrow('rascunho')
  expect(await readFile(file, 'utf8')).toBe(damaged)
})

it.skipIf(process.platform === 'win32')('recusa desvios por links simbólicos e físicos na área privada', async () => {
  const { src, path, original, draft } = await external()
  const target = join(root, 'destino')
  await mkdir(target, { mode: 0o700 })
  await symlink(target, drafts)
  await expect(files.writeDraft(src, draft)).rejects.toThrow()
  expect(await readdir(target)).toEqual([])
  await rm(drafts)
  await files.writeDraft(src, draft)
  const [name] = await readdir(drafts)
  const file = join(drafts, name)
  await rm(file)
  for (const create of [symlink, link]) {
    await create(path, file)
    await expect(files.readDraft(src)).rejects.toThrow()
    await expect(files.writeDraft(src, draft)).rejects.toThrow()
    await expect(files.writeDraft(src, null)).rejects.toThrow()
    expect(await readFile(path)).toEqual(original)
    await rm(file)
  }
})
