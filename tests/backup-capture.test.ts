// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { serializeSettings, settingsFileName } from '../electron/settings-file'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, link: vi.fn(fs.link), open: vi.fn(fs.open), rename: vi.fn(fs.rename) }
})

let root: string, lib: Library, signal: AbortSignal
const captures = async () => (await readdir(root)).filter(name => name.startsWith('.backup-'))
const restart = async () => {
  await lib.close()
  lib = await Library.open(root)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-capture-'))
  lib = await Library.open(root)
  signal = new AbortController().signal
})
afterEach(async () => {
  vi.mocked(open).mockReset()
  vi.mocked(link).mockReset()
  vi.mocked(rename).mockReset()
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('reabre o conjunto capturado com árvore, anexos, recuperação, lixeira e apenas os JSONs da biblioteca', async () => {
  const folder = await lib.create('notebook', null, 'Referências')
  const attachment = randomUUID() + '.mp4'
  await writeFile(join(root, 'assets', attachment), 'Vídeo')
  const markdown = '[Aula](../assets/' + attachment + ')'
  const note = await lib.create('page', folder.id, 'Aula', markdown)
  const archived = await lib.create('page', folder.id, 'Referência', 'Lixeira')
  await lib.remove(archived.id)
  await lib.setPreferences({ theme: 'light', confirmMediaDeletion: false })
  await lib.saveBounds({ x: 21, y: 35, width: 960, height: 620 })
  await lib.checkpointPage(note.id, 'Edição pendente', (await lib.readPage(note.id)).revision)
  for (const name of ['backup-location.json', 'Preferences', 'Cookies', 'Local State', 'debug.json', 'pages/.temp.md', 'assets/.file.tmp'])
    await writeFile(join(root, name), 'ignorar')
  const before = await lib.list()
  const settings = serializeSettings(await lib.preferences())
  const capture = await lib.captureBackup(signal)
  try {
    expect(await readdir(capture.directory)).toEqual([
      settingsFileName, 'assets', 'library.sqlite', 'media-editing.json', 'pages', 'preferences.json', 'trash', 'window.json',
    ].sort())
    expect(await readdir(root)).not.toContain(settingsFileName)
    expect(await readFile(join(capture.directory, settingsFileName), 'utf8')).toBe(settings)
    expect(await readdir(join(capture.directory, 'assets'))).toEqual([attachment])
    expect(await readdir(join(capture.directory, 'pages'))).not.toContain('.temp.md')
    await lib.rename(note.id, 'Agora')
    await writeFile(join(root, 'pages', note.id + '.md'), 'Alteração externa')
    await lib.purgeTrash(archived.id)
    await unlink(join(root, 'assets', attachment))
    await lib.setPreferences({ theme: 'dark' })
    const restored = await Library.open(capture.directory)
    try {
      expect(await restored.list()).toEqual(before)
      expect((await restored.readPage(note.id)).markdown).toBe(markdown)
      expect(await restored.preferences()).toMatchObject({ theme: 'light', confirmMediaDeletion: false })
      expect(await restored.getBounds()).toMatchObject({ x: 21, y: 35, width: 960, height: 620 })
      expect(await readFile(join(capture.directory, 'assets', attachment), 'utf8')).toBe('Vídeo')
      const [copy] = await restored.listRecoveries()
      expect(await restored.readRecovery(copy.id)).toEqual('Edição pendente')
      expect(await restored.listTrash()).toMatchObject([{ id: archived.id }])
      await restored.restore(archived.id, folder.id)
      expect((await restored.readPage(archived.id)).markdown).toBe('Lixeira')
    } finally { await restored.close() }
  } finally {
    await Promise.all([capture.dispose(), capture.dispose()])
  }
  expect(await captures()).toEqual([])
})

it('libera a fila de gravação antes da cópia dos anexos em volumes sem links físicos', async () => {
  const file = join(root, 'assets', randomUUID() + '.mp4')
  await writeFile(file, 'material')
  const page = await lib.create('page', null, 'Conferência', 'Antes')
  const { revision } = await lib.readPage(page.id)
  await lib.setPreferences({ theme: 'light' })
  const original = await lib.portableSettings()
  vi.mocked(link).mockRejectedValue(Object.assign(Error('Sem suporte'), { code: 'EPERM' }))
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(open).mockImplementation(async (path, ...args) => {
    if (path === file) {
      await lib.savePage(page.id, 'Depois', revision)
      await lib.setPreferences({ theme: 'dark' })
    }
    return fs.open(path, ...args)
  })
  const capture = await lib.captureBackup(signal)
  try {
    expect(await readFile(join(capture.directory, 'assets', basename(file)), 'utf8')).toBe('material')
    expect(await readFile(join(capture.directory, 'pages', page.id + '.md'), 'utf8')).toBe('Antes')
    expect((await lib.readPage(page.id)).markdown).toBe('Depois')
    expect(await readFile(join(capture.directory, settingsFileName), 'utf8')).toBe(original)
    expect(await lib.portableSettings()).not.toBe(original)
  } finally { await capture.dispose() }
})

it('rejeita uma origem que mudou durante a captura e limpa todos os temporários', async () => {
  const page = await lib.create('page', null, 'Original', 'A')
  const file = join(root, 'pages', page.id + '.md')
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(link).mockImplementation(async (from, to) => {
    await fs.link(from, to)
    if (from === file) await writeFile(file, 'Outro texto')
  })
  await expect(lib.captureBackup(signal)).rejects.toThrow('alterado')
  expect(await captures()).toEqual([])
  expect((await lib.readPage(page.id)).markdown).toBe('Outro texto')
})

it('não publica um conjunto incompleto se um Markdown ativo estiver ausente', async () => {
  const note = await lib.create('page', null, 'Ausente', 'Original')
  await unlink(join(root, 'pages', note.id + '.md'))
  await expect(lib.captureBackup(signal)).rejects.toThrow('Faltam arquivos')
  expect(await captures()).toEqual([])
})

it('preserva a transferência pendente para a lixeira mesmo quando o arquivo ainda está em pages', async () => {
  const page = await lib.create('page', null, 'Arquivada', 'Ainda disponível')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(rename).mockRejectedValueOnce(Object.assign(Error('Ocupado'), { code: 'EBUSY' }))
  try { await lib.remove(page.id) } finally { warn.mockRestore() }
  const capture = await lib.captureBackup(signal)
  try {
    const copy = await Library.open(capture.directory)
    try {
      expect(await copy.listTrash()).toMatchObject([{ id: page.id }])
      expect(await readFile(join(capture.directory, 'trash', page.id + '.md'), 'utf8')).toBe('Ainda disponível')
    } finally { await copy.close() }
  } finally { await capture.dispose() }
  await unlink(join(root, 'pages', page.id + '.md'))
  await expect(lib.captureBackup(signal)).rejects.toThrow('Faltam arquivos')
})

it.skipIf(process.platform === 'win32')('não segue atalhos simbólicos de arquivos nem de diretórios', async () => {
  const path = join(root, 'assets', randomUUID() + '.png')
  await symlink(join(root, 'library.sqlite'), path)
  await expect(lib.captureBackup(signal)).rejects.toThrow('link simbólico')
  await unlink(path)
  await rename(join(root, 'assets'), join(root, 'anexos'))
  await symlink(join(root, 'anexos'), join(root, 'assets'))
  await expect(lib.captureBackup(signal)).rejects.toThrow('link simbólico')
  expect(await captures()).toEqual([])
})

it('cancela sem sobras e só limpa diretórios interrompidos do próprio ArvoTsuki', async () => {
  const abort = new AbortController()
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(link).mockImplementationOnce(async (from, to) => {
    await fs.link(from, to)
    abort.abort()
  })
  await expect(lib.captureBackup(abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await captures()).toEqual([])
  const capture = await lib.captureBackup(signal)
  const prefix = join(root, '.backup-')
  const unrelated = prefix + randomUUID()
  await mkdir(unrelated)
  const stale = prefix + randomUUID()
  await mkdir(stale)
  await writeFile(join(stale, '.notarium-capture'), '')
  await restart()
  expect(await stat(unrelated)).toBeTruthy()
  expect(await stat(dirname(capture.directory))).toBeTruthy()
  await expect(stat(stale)).rejects.toMatchObject({ code: 'ENOENT' })
  await capture.dispose()
})
