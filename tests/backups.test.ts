// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Backups } from '../electron/backups'
import { inspectBackup, restoreBackup } from '../electron/backup-restore'
import { serializeSettings, settingsFileName } from '../electron/settings-file'
import { Library } from '../electron/storage'
import { animation } from './synthetic/images'
import { mediaPath } from './synthetic/paths'

let root: string, folder: string, library: Library, backups: Backups
const warn = vi.fn()
const completed = async () => {
  await vi.waitFor(() => expect(backups.status().running).toBe(false), { timeout: 5000, interval: 10 })
  return backups.status()
}

beforeEach(async () => {
  warn.mockClear()
  root = await mkdtemp(join(tmpdir(), 'folio-plan-'))
  folder = await mkdtemp(join(tmpdir(), 'folio-destination-'))
  library = await Library.open(root)
  backups = new Backups(library, warn)
  await backups.open()
})

afterEach(async () => {
  vi.useRealTimers()
  await backups.close()
  await library.close()
  await Promise.all([root, folder].map(path => rm(path, { recursive: true, force: true, maxRetries: 3 })))
})

it('não inicia antes da escolha, rejeita a biblioteca e não acompanha atalhos para dentro dela', async () => {
  expect(backups.start()).toMatchObject({ folder: null, running: false })
  await expect(backups.configure(root)).rejects.toThrow('fora da biblioteca')
  const alias = join(folder, 'atalho')
  await symlink(join(root, 'pages'), alias, 'junction')
  await expect(backups.configure(alias)).rejects.toThrow('fora da biblioteca')
  expect(backups.status().folder).toBeNull()
})

it('aguarda as posições antes de calcular a assinatura e não duplica a cópia agendada sem mudanças', async () => {
  await backups.close()
  const filename = randomUUID() + '.mp4'
  const ref = { src: '../assets/' + filename, name: 'Aula' }
  await writeFile(join(root, 'assets', filename), 'Aula')
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const save = vi.fn(async () => {
    await waiting
    await library.attachmentDocument(ref, { type: 'position', position: 11.95 })
    return true
  })
  backups = new Backups(library, warn, undefined, save)
  const digest = vi.spyOn(library, 'backupMetadataDigest')
  await backups.configure(folder)
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(backups.start()).toMatchObject({ running: true, lastBackup: null })
  expect(digest).not.toHaveBeenCalled()
  expect(await readdir(folder)).toEqual([])
  release()
  const first = await completed()
  expect(first.error).toBeNull()
  backups.start(false)
  expect(await completed()).toEqual(first)
  expect(save).toHaveBeenCalledTimes(2)
  expect(await readdir(folder)).toHaveLength(1)
  const restored = await Library.open(first.lastBackup!)
  try {
    expect((await restored.attachmentDocument(ref)).position).toBe(11.95)
  } finally { await restored.close() }
})

it('se só o vídeo avançou, o backup diário aguarda a gravação e consulta o tempo atual de novo após falha', async () => {
  await backups.close()
  const filename = randomUUID() + '.mp4'
  const ref = { src: '../assets/' + filename, name: 'Aula' }
  await writeFile(join(root, 'assets', filename), 'Aula')
  let position = 6
  const save = vi.fn(async () => {
    await library.attachmentDocument(ref, { type: 'position', position })
    return true
  })
  backups = new Backups(library, warn, undefined, save)
  const hour = 3_600_000
  const clock = vi.useFakeTimers()
  await backups.configure(folder)
  const first = await completed()
  const digest = vi.spyOn(library, 'backupMetadataDigest')
  position = 11.95
  save.mockResolvedValueOnce(false)
  clock.advanceTimersByTime(24 * hour)
  const failed = await completed()
  expect(failed.error).toContain('Não foi possível guardar a posição de reprodução.')
  expect(warn).toHaveBeenCalledWith(failed.error)
  expect(failed.lastBackup).toBe(first.lastBackup)
  expect(failed.completedAt).toBe(first.completedAt)
  expect(digest).not.toHaveBeenCalled()
  expect(await readdir(folder)).toHaveLength(1)
  position = 25.5
  clock.advanceTimersByTime(59 * 60_000)
  expect(backups.status()).toEqual(failed)
  clock.advanceTimersByTime(60_000)
  expect(backups.status().running).toBe(true)
  const retried = await completed()
  expect(retried.error).toBeNull()
  expect(retried.lastBackup).not.toBe(first.lastBackup)
  expect(save).toHaveBeenCalledTimes(3)
  clock.advanceTimersByTime(24 * hour)
  expect(await completed()).toEqual(retried)
  expect(save).toHaveBeenCalledTimes(4)
  expect(await readdir(folder)).toHaveLength(2)
  vi.useRealTimers()
  const restored = await Library.open(retried.lastBackup!)
  try {
    expect((await restored.attachmentDocument(ref)).position).toBe(25.5)
  } finally { await restored.close() }
})

it('uma falha ao salvar o progresso mantém a última cópia e uma nova tentativa consulta os players outra vez', async () => {
  await backups.close()
  const save = vi.fn(async () => true)
  backups = new Backups(library, warn, undefined, save)
  await backups.configure(folder)
  const first = await completed()
  save.mockResolvedValueOnce(false)
  backups.start()
  const failed = await completed()
  expect(failed.error).toContain('Não foi possível guardar a posição de reprodução.')
  expect(failed.lastBackup).toBe(first.lastBackup)
  expect(await readdir(folder)).toHaveLength(1)
  expect(warn).toHaveBeenCalledWith(failed.error)
  backups.start()
  const next = await completed()
  expect(next.error).toBeNull()
  expect(next.lastBackup).not.toBe(first.lastBackup)
  expect(await readdir(folder)).toHaveLength(2)
  expect(save).toHaveBeenCalledTimes(3)
})

it.each([true, false])('fechar durante a coleta de posições cancela a cópia e não anuncia falha (manual = %s)', async manual => {
  await backups.configure(folder)
  const first = await completed()
  await backups.close()
  const save = vi.fn((signal: AbortSignal) => new Promise<boolean>(resolve => {
    signal.addEventListener('abort', () => resolve(false), { once: true })
  }))
  backups = new Backups(library, warn, undefined, save)
  await backups.open()
  backups.start(manual)
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
  await backups.close()
  expect(backups.status().running).toBe(false)
  expect(backups.status().lastBackup).toBe(first.lastBackup)
  expect(await readdir(folder)).toHaveLength(1)
  expect(warn).not.toHaveBeenCalled()
})

it('não procura uma pasta nem avisa na abertura quando o usuário não configurou o backup', async () => {
  await backups.close()
  const changed = vi.fn()
  backups = new Backups(library, warn, changed)
  const clock = vi.useFakeTimers()
  await backups.open()
  expect(clock.getTimerCount()).toBe(0)
  clock.advanceTimersByTime(48 * 3_600_000)
  expect(await backups.recheck()).toMatchObject({ folder: null, destinationError: null, error: null })
  expect(changed).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
})

it('exclui a troca durante a cópia e permite retomar backups após uma troca cancelada', async () => {
  expect((await backups.configure(folder)).running).toBe(true)
  expect(() => backups.pauseForLibrarySwitch()).toThrow('Aguarde a conclusão do backup')
  await completed()
  const resume = backups.pauseForLibrarySwitch()
  await expect(backups.configure(null)).rejects.toThrow('Aguarde a conclusão do backup')
  expect(backups.start()).toMatchObject({ running: false })
  resume()
  expect(backups.start()).toMatchObject({ running: true })
  expect((await completed()).error).toBeNull()
})

it('recusa backups dentro de uma segunda biblioteca inclusive pelo histórico de pastas', async () => {
  const path = join(folder, 'assets')
  await mkdir(path)
  await backups.configure(path)
  await completed()
  await backups.configure(null)
  const other = await Library.open(folder)
  try {
    await expect(backups.configure(folder)).rejects.toThrow('fora de outras bibliotecas')
    await expect(backups.configure(path)).rejects.toThrow('fora de outras bibliotecas')
    await expect(backups.checkFolder(await realpath(path), true)).rejects.toThrow('indisponível')
  } finally { await other.close() }
})

it('guarda os três últimos destinos distintos sem agendar cópias ao reabrir com o backup desativado', async () => {
  const paths = await Promise.all(['a', 'b', 'c', 'd'].map(async name => {
    const path = join(folder, name)
    await mkdir(path)
    return realpath(path)
  }))
  for (const path of [...paths, paths[1]]) {
    await backups.configure(path)
    expect((await completed()).error).toBeNull()
  }
  const recentFolders = [paths[1], paths[3], paths[2]]
  expect(backups.status().recentFolders).toEqual(recentFolders)
  await backups.close()
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status()).toMatchObject({ folder: paths[1], recentFolders })
  await backups.configure(null)
  await backups.close()
  await rename(paths[1], paths[1] + '-movida')
  const changed = vi.fn()
  backups = new Backups(library, warn, changed)
  const clock = vi.useFakeTimers()
  try {
    await backups.open()
    expect(clock.getTimerCount()).toBe(0)
    clock.advanceTimersByTime(48 * 3600000)
    expect(backups.start()).toMatchObject({ folder: null, recentFolders, running: false, error: null, destinationError: null })
    expect(changed).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
  await expect(backups.checkFolder(paths[0], true)).rejects.toThrow('Plano de backup inválido')
  const { target } = await backups.checkFolder(paths[2], true)
  await backups.configure(target)
  expect(await completed()).toMatchObject({ folder: paths[2], recentFolders: [paths[2], paths[1], paths[3]], error: null })
  expect(await readdir(paths[2])).toHaveLength(2)
})

it('aproveita o plano antigo, mas ignora destinos de outro perfil e o antigo estado nulo', async () => {
  const file = join(root, 'backup-location.json')
  await backups.configure(folder)
  const first = await completed()
  await backups.close()
  const legacy = JSON.parse(await readFile(file, 'utf8'))
  delete legacy.recentFolders
  await writeFile(file, JSON.stringify(legacy))
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status()).toEqual(first)
  expect((await backups.configure(null)).recentFolders).toEqual([first.folder])
  await backups.close()
  const saved = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...saved, profile: folder }))
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status()).toMatchObject({ folder: null, recentFolders: [], error: expect.stringContaining('desativado') })
  await backups.close()
  await writeFile(file, 'null')
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status()).toMatchObject({ folder: null, recentFolders: [], error: null })
})

it('não reativa um destino desconectado ou trocado, mesmo durante o aviso de mesmo disco', async () => {
  const path = join(await realpath(folder), 'disco')
  await mkdir(path)
  await backups.configure(path)
  await completed()
  const off = await backups.configure(null)
  const { target } = await backups.checkFolder(path, true)
  await rename(path, path + '-original')
  await expect(backups.checkFolder(path, true)).rejects.toThrow('indisponível')
  await expect(readdir(path)).rejects.toMatchObject({ code: 'ENOENT' })
  await mkdir(path)
  await expect(backups.checkFolder(path, true)).rejects.toThrow('A pasta de destino mudou')
  await expect(backups.configure(target)).rejects.toThrow('A pasta de destino mudou')
  expect(backups.status()).toEqual(off)
  expect(await readdir(path)).toEqual([])
  expect(await readdir(path + '-original')).toHaveLength(1)
})

it('limpar os caminhos preserva o agendamento ativo, o relógio dos lembretes e os arquivos de cada destino', async () => {
  const previous = join(await realpath(folder), 'anterior')
  const active = join(await realpath(folder), 'atual')
  await mkdir(previous)
  await mkdir(active)
  await backups.configure(previous)
  const first = await completed()
  await backups.configure(active)
  const second = await completed()
  const clock = join(root, 'backup-notice.json')
  const reminder = await readFile(clock, 'utf8')
  const file = join(root, 'backup-location.json')
  const firstFiles = await readdir(first.lastBackup!)
  const secondFiles = await readdir(second.lastBackup!)
  expect(await backups.forgetFolder(active)).toEqual(second)
  const cleared = await backups.forgetFolder(null)
  expect(cleared).toEqual({ ...second, recentFolders: [active] })
  expect(await readFile(file, 'utf8')).not.toContain('anterior')
  expect(await readFile(clock, 'utf8')).toBe(reminder)
  await backups.close()
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status()).toEqual(cleared)
  await backups.configure(null)
  expect(await backups.forgetFolder(active)).toMatchObject({ folder: null, recentFolders: [] })
  expect(JSON.parse(await readFile(file, 'utf8'))).toBeNull()
  await expect(backups.checkFolder(active, true)).rejects.toThrow('Plano de backup inválido')
  expect(await readdir(first.lastBackup!)).toEqual(firstFiles)
  expect(await readdir(second.lastBackup!)).toEqual(secondFiles)
})

it('protege o destino se a cópia automática começar entre a escolha da pasta e a confirmação', async () => {
  const [previous, active, next] = await Promise.all(['anterior', 'atual', 'nova'].map(async name => {
    const path = join(folder, name)
    await mkdir(path)
    return realpath(path)
  }))
  await backups.configure(previous)
  await completed()
  await backups.configure(active)
  const before = await completed()
  const { target } = await backups.checkFolder(next)
  const id = (await library.preferences()).lastPageId!
  await library.savePage(id, 'Edição antes da cópia', (await library.readPage(id)).revision)

  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  const capture = library.captureBackup.bind(library)
  const pending = vi.spyOn(library, 'captureBackup').mockImplementationOnce(async signal => {
    await paused
    return capture(signal)
  })
  try {
    backups.start(false)
    await vi.waitFor(() => expect(pending).toHaveBeenCalledOnce(), { timeout: 5000, interval: 10 })
    const message = 'Aguarde a conclusão do backup.'
    await expect(backups.configure(target)).rejects.toThrow(message)
    await expect(backups.configure(null)).rejects.toThrow(message)
    await expect(backups.forgetFolder(previous)).rejects.toThrow(message)
    await expect(backups.forgetFolder(null)).rejects.toThrow(message)
    await expect(backups.checkFolder(next)).rejects.toThrow(message)
    expect(backups.status()).toEqual({ ...before, running: true })
  } finally {
    resume()
    pending.mockRestore()
  }
  const after = await completed()
  expect(after).toMatchObject({ folder: active, recentFolders: [active, previous], error: null })
  expect(after.lastBackup).not.toBe(before.lastBackup)
  expect(await readFile(join(after.lastBackup!, 'pages', id + '.md'), 'utf8')).toBe('Edição antes da cópia')
  expect(await readdir(active)).toHaveLength(2)
  expect(await readdir(next)).toEqual([])
})

it('agenda cópias após 24 horas, ignora a biblioteca inalterada e preserva as cópias ao desativar', async () => {
  expect((await backups.configure(folder)).running).toBe(true)
  const first = await completed()
  expect(first.lastBackup).toBeTruthy()
  expect(first.error).toBeNull()
  await backups.close()
  const clock = vi.useFakeTimers()
  backups = new Backups(library, warn)
  try {
    await backups.open()
    clock.advanceTimersByTime(23 * 3600000)
    expect(backups.status().running).toBe(false)
    clock.advanceTimersByTime(3600000)
    expect(backups.status().running).toBe(true)
  } finally { vi.useRealTimers() }
  expect(await completed()).toEqual(first)
  const id = (await library.preferences()).lastPageId!
  const page = await library.readPage(id)
  await library.savePage(id, 'Nova edição', page.revision)
  backups.start(false)
  const second = await completed()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  const note = (path: string) => readFile(join(path, 'pages', id + '.md'), 'utf8')
  expect(await note(first.lastBackup!)).toBe(page.markdown)
  expect(await note(second.lastBackup!)).toBe('Nova edição')
  await backups.configure(null)
  await backups.close()
  backups = new Backups(library, warn)
  await backups.open()
  expect(backups.status().folder).toBeNull()
  expect(await readdir(folder)).toHaveLength(2)
  expect(warn).not.toHaveBeenCalled()
})

it('inclui configurações portáteis e detecta mudanças só nas preferências, ignorando exportações na origem', async () => {
  await library.setPreferences({ theme: 'light' })
  const original = serializeSettings(await library.preferences())
  await backups.configure(folder)
  const first = await completed()
  const settings = (path: string) => readFile(join(path, settingsFileName), 'utf8')
  expect(await settings(first.lastBackup!)).toBe(original)
  expect(await readdir(root)).not.toContain(settingsFileName)

  // A library restored from a full snapshot might still contain the old export.
  await writeFile(join(root, settingsFileName), 'Arquivo antigo')
  backups.start(false)
  expect(await completed()).toEqual(first)
  await library.setPreferences({ theme: 'dark' })
  backups.start(false)
  const second = await completed()
  expect(second.error).toBeNull()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  const updated = await settings(second.lastBackup!)
  expect(updated).toBe(serializeSettings(await library.preferences()))
  expect(updated).not.toBe(original)
  expect(await settings(first.lastBackup!)).toBe(original)
  expect(await settings(root)).toBe('Arquivo antigo')
  await backups.close()
  await library.close()
  library = await Library.open(root)
  backups = new Backups(library, warn)
  await backups.open()
  backups.start(false)
  expect(await completed()).toEqual(second)
  expect(await readdir(folder)).toHaveLength(2)
  expect(warn).not.toHaveBeenCalled()
})

it('percebe padrões de outra geração da biblioteca mesmo sem preferences.json', async () => {
  await backups.configure(folder)
  const first = await completed()
  const initial = await library.portableSettings()
  await backups.close()
  await library.close()
  // The initialization version selects the layout for libraries without saved preferences.
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try { db.exec('UPDATE initialization SET version=1') } finally { db.close() }
  library = await Library.open(root)
  backups = new Backups(library, warn)
  await backups.open()
  expect(await readdir(root)).not.toContain('preferences.json')
  const legacy = await library.portableSettings()
  expect(legacy).not.toBe(initial)
  backups.start(false)
  const second = await completed()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  expect(await readFile(join(second.lastBackup!, settingsFileName), 'utf8')).toBe(legacy)
  backups.start(false)
  expect(await completed()).toEqual(second)
})

it('preserva backups antigos e cria outra cópia quando as configurações portáteis faltam ou estão corrompidas', async () => {
  await library.setPreferences({ theme: 'light' })
  await backups.configure(folder)
  const first = await completed()
  const expected = await library.portableSettings()
  const legacy = join(first.lastBackup!, settingsFileName)
  await rm(legacy)
  backups.start(false)
  const second = await completed()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  await expect(readFile(legacy)).rejects.toMatchObject({ code: 'ENOENT' })
  const restored = await Library.open(first.lastBackup!)
  try {
    expect((await restored.preferences()).theme).toBe('light')
  } finally { await restored.close() }

  const damaged = join(second.lastBackup!, settingsFileName)
  expect(await readFile(damaged, 'utf8')).toBe(expected)
  const corrupt = '!' + expected.slice(1)
  await writeFile(damaged, corrupt)
  backups.start(false)
  const third = await completed()
  expect(third.lastBackup).not.toBe(second.lastBackup)
  expect(await readFile(damaged, 'utf8')).toBe(corrupt)
  expect(await readFile(join(third.lastBackup!, settingsFileName), 'utf8')).toBe(expected)
  backups.start(false)
  expect(await completed()).toEqual(third)
  expect(await readdir(folder)).toHaveLength(3)
  expect(warn).not.toHaveBeenCalled()
})

it.skipIf(process.platform === 'win32')('não aceita um link simbólico como cópia válida das configurações', async () => {
  await backups.configure(folder)
  const first = await completed()
  const original = join(first.lastBackup!, settingsFileName)
  const moved = original + '.old'
  await rename(original, moved)
  await symlink(moved, original)
  backups.start(false)
  const current = await completed()
  expect(current.error).toBeNull()
  expect(current.lastBackup).not.toBe(first.lastBackup)
  expect(await realpath(original)).toBe(moved)
  expect(await readFile(join(current.lastBackup!, settingsFileName), 'utf8')).toBe(await library.portableSettings())
})

it('detecta edições só no SQLite e restaura duas leituras independentes com um único PDF', async () => {
  const filename = randomUUID() + '.pdf'
  const base = { src: '../assets/' + filename, name: 'Livro.pdf' }
  await writeFile(join(root, 'assets', filename), '%PDF-1.7')
  const initial = await library.attachmentDocument(base, { type: 'mark', page: 3, label: 'Capítulo 1', boxes: [] })
  const copy = await library.attachmentDocument(base, { type: 'copy', name: 'Revisão', clean: true })
  const review = { ...base, documentId: copy.id }
  await backups.configure(folder)
  const first = await completed()
  expect(first.error).toBeNull()
  const mark = await library.attachmentDocument(review, { type: 'mark', page: 9, label: 'Rever', boxes: [[0, 0.1, 0.5, 0.1]] })
  backups.start(false)
  const second = await completed()
  expect(second.error).toBeNull()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  // Updating a position changes the JSON, without advancing the document date.
  const position = await library.attachmentDocument(review, { type: 'position', position: 12 })
  expect(position.updatedAt).toEqual(mark.updatedAt)
  backups.start(false)
  const third = await completed()
  expect(third.error).toBeNull()
  expect(third.lastBackup).not.toBe(second.lastBackup)
  backups.start(false)
  expect(await completed()).toEqual(third)
  expect(await readdir(join(third.lastBackup!, 'assets'))).toEqual([filename])
  await rm(first.lastBackup!, { recursive: true })
  await rm(second.lastBackup!, { recursive: true })
  await rm(join(root, 'assets', filename))
  const restored = await Library.open(third.lastBackup!)
  try {
    expect(await restored.attachmentDocument(base)).toMatchObject({ id: initial.id, marks: initial.marks, position: 0 })
    expect(await restored.attachmentDocument(review)).toEqual({
      ...position, related: [{ id: initial.id, name: initial.name }],
    })
  } finally { await restored.close() }
  backups.start(false)
  const failed = await completed()
  expect(failed.error).toContain('Faltam anexos')
  expect(failed.lastBackup).toBe(third.lastBackup)
  expect(await readdir(folder)).toHaveLength(1)
})

it.each(['audio.m4a', 'video.webm', 'Quadros.webp'])('detecta e recupera alterações só nos marcadores de tempo de %s', async name => {
  const filename = randomUUID() + extname(name)
  const asset = '../assets/' + filename
  const bytes = name === 'Quadros.webp' ? animation('webp')
    : await readFile(mediaPath('playback/' + name))
  await writeFile(join(root, 'assets', filename), bytes)
  const ref = { src: asset, name }
  const saved = await library.mediaBookmarks(asset, { type: 'add', seconds: 0, title: 'Rever' })
  const copy = await library.attachmentDocument(ref, { type: 'copy', name: 'Estudo', clean: false })
  const empty = await library.attachmentDocument(ref, { type: 'copy', name: 'Nova leitura', clean: true })
  await backups.configure(folder)
  const first = await completed()
  const [mark] = await library.mediaBookmarks(asset, undefined, copy.id)
  // For WebP only the frame changes, so the backup must notice it even at the same time.
  const patch = name === 'Quadros.webp' ? { seconds: 0, title: 'Rever', frame: 1 } : { seconds: 0.25, title: 'Resumo' }
  const edited = await library.mediaBookmarks(asset, { type: 'edit', id: mark.id, ...patch }, copy.id)
  expect(edited[0]).toMatchObject(patch)
  backups.start(false)
  const second = await completed()
  expect(second.error).toBeNull()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  backups.start(false)
  expect(await completed()).toEqual(second)
  await library.mediaBookmarks(asset, { type: 'remove', id: saved[0].id })
  const target = await mkdtemp(join(folder, 'restaurado-'))
  const { fingerprint } = await inspectBackup(second.lastBackup!)
  await restoreBackup(second.lastBackup!, target, fingerprint, new AbortController().signal)
  const restored = await Library.open(target)
  try {
    expect(await restored.mediaBookmarks(asset)).toEqual(saved)
    expect(await restored.mediaBookmarks(asset, undefined, copy.id)).toEqual(edited)
    expect(await restored.mediaBookmarks(asset, undefined, empty.id)).toEqual([])
    expect(await readFile(join(target, 'assets', filename))).toEqual(bytes)
  } finally { await restored.close() }
})

it('refaz o backup automático se faltar o banco ou um anexo da pasta anterior', async () => {
  const asset = join('assets', randomUUID() + '.mp3')
  await writeFile(join(root, asset), 'Gravação')
  await backups.configure(folder)
  let previous = await completed()
  for (const path of ['library.sqlite', asset]) {
    await rm(join(previous.lastBackup!, path))
    backups.start(false)
    const current = await completed()
    expect(current.error).toBeNull()
    expect(current.lastBackup).not.toBe(previous.lastBackup)
    expect(await readFile(join(current.lastBackup!, asset), 'utf8')).toBe('Gravação')
    previous = current
  }
  expect(warn).not.toHaveBeenCalled()
})

it('percebe a posição do YouTube e o recolhimento de títulos sem repetir um backup apenas por regravar o mesmo estado', async () => {
  const id = (await library.preferences()).lastPageId!
  const { revision } = await library.readPage(id)
  await backups.configure(folder)
  const first = await completed()
  await library.saveYoutubePositions(id, { '12345678901:0': 2001 })
  backups.start(false)
  const second = await completed()
  expect(second.lastBackup).not.toBe(first.lastBackup)
  await library.saveHeadingFolds(id, revision, [5, 9])
  backups.start(false)
  const third = await completed()
  expect(third.lastBackup).not.toBe(second.lastBackup)
  await library.saveHeadingFolds(id, revision, [9, 5])
  backups.start(false)
  expect(await completed()).toEqual(third)
  await library.saveHeadingFolds(id, revision, [5, 9], { 5: 22 })
  backups.start(false)
  expect((await completed()).lastBackup).not.toBe(third.lastBackup)
  expect(warn).not.toHaveBeenCalled()
})

async function reopenWithMovedFolder() {
  const path = join(await realpath(folder), 'disco')
  await mkdir(path)
  await backups.configure(path)
  const first = await completed()
  await backups.close()
  const moved = path + '-offline'
  await rename(path, moved)
  const id = (await library.preferences()).lastPageId!
  await library.savePage(id, 'Edição pendente', (await library.readPage(id)).revision)
  const changed = vi.fn()
  const save = vi.fn(async () => true)
  backups = new Backups(library, warn, changed, save)
  const clock = vi.useFakeTimers()
  await backups.open()
  return { clock, changed, first, id, path, moved, save }
}

it('sugere para restauração apenas a pasta original, inclusive após reconectar, sem alterar os avisos nem o agendamento', async () => {
  const { clock, changed, path, moved, save } = await reopenWithMovedFolder()
  clock.advanceTimersByTime(5_000)
  await vi.waitFor(() => expect(backups.status().destinationError).toBeTruthy())
  const before = backups.status()
  changed.mockClear()
  await expect(backups.restoreFolder()).resolves.toBeUndefined()
  await expect(readdir(path)).rejects.toMatchObject({ code: 'ENOENT' })
  await mkdir(path)
  await expect(backups.restoreFolder()).resolves.toBeUndefined()
  await rm(path, { recursive: true })
  await symlink(moved, path, 'junction')
  await expect(backups.restoreFolder()).resolves.toBeUndefined()
  await rm(path, { recursive: true })
  await rename(moved, path)
  clock.setSystemTime(Date.now() + 25 * 3_600_000)
  await expect(backups.restoreFolder()).resolves.toBe(path)
  expect(backups.status()).toEqual(before)
  expect(changed).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(await readdir(path)).toHaveLength(1)
  await backups.configure(null)
  expect(backups.status().recentFolders).toEqual([path])
  await expect(backups.restoreFolder()).resolves.toBeUndefined()
})

it('limita a espera do seletor de restauração e ignora uma consulta pendente ao fechar', async () => {
  const { clock, first, moved, path } = await reopenWithMovedFolder()
  await rename(moved, path)
  const slow = backups.restoreFolder()
  clock.advanceTimersByTime(4_000)
  await expect(slow).resolves.toBeUndefined()
  expect(backups.status()).toEqual(first)
  const pending = backups.restoreFolder()
  await backups.close()
  await expect(pending).resolves.toBeUndefined()
})

it('avisa ao reabrir com a pasta ausente e reconhece seu retorno após uma hora sem antecipar a cópia diária', async () => {
  const { clock, changed, first, path, moved, save } = await reopenWithMovedFolder()
  const plan = join(root, 'backup-location.json')
  const saved = await readFile(plan, 'utf8')
  clock.advanceTimersByTime(5000)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith({
    ...first, destinationError: expect.stringContaining('indisponível'),
  }))
  await expect(readdir(path)).rejects.toMatchObject({ code: 'ENOENT' })
  await rename(moved, path)
  clock.advanceTimersByTime(59 * 60_000)
  expect(backups.status().destinationError).toBeTruthy()
  clock.advanceTimersByTime(60_000)
  await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith(first))
  expect(save).not.toHaveBeenCalled()
  expect(await readFile(plan, 'utf8')).toBe(saved)
  expect(await readdir(path)).toHaveLength(1)
  expect(warn).not.toHaveBeenCalled()
})

it('recusa outra pasta no mesmo caminho e só faz a cópia vencida ao verificar de novo com o destino original', async () => {
  const { clock, first, id, path, moved, save } = await reopenWithMovedFolder()
  await mkdir(path)
  clock.advanceTimersByTime(5000)
  await vi.waitFor(() => expect(backups.status().destinationError).toContain('mudou'))
  expect(backups.status().lastBackup).toBe(first.lastBackup)
  expect(await readdir(path)).toEqual([])
  expect(save).not.toHaveBeenCalled()
  await rename(path, path + '-outra')
  await rename(moved, path)
  clock.setSystemTime(Date.parse(first.completedAt!) + 25 * 3_600_000)
  await backups.recheck()
  const next = await completed()
  expect(next).toMatchObject({ folder: path, error: null, destinationError: null })
  expect(save).toHaveBeenCalledOnce()
  expect(next.lastBackup).not.toBe(first.lastBackup)
  expect(await readFile(join(next.lastBackup!, 'pages', id + '.md'), 'utf8')).toBe('Edição pendente')
  expect(await readdir(path)).toHaveLength(2)
  expect(warn).not.toHaveBeenCalled()
})

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('acesso negado não indica que a pasta foi removida', async () => {
  const { clock, first, moved, path } = await reopenWithMovedFolder()
  await rename(moved, path)
  await chmod(folder, 0o000)
  try {
    await expect(realpath(path)).rejects.toMatchObject({ code: 'EACCES' })
    clock.advanceTimersByTime(5_000)
    expect(backups.status().checkingDestination).toBe(true)
    await vi.waitFor(() => expect(backups.status().checkingDestination).toBe(false))
    expect(backups.status()).toEqual(first)
    expect(warn).not.toHaveBeenCalled()
  } finally { await chmod(folder, 0o700) }
})

it('uma consulta lenta não indica pasta removida e não muda o prazo diário', async () => {
  const { clock, first, moved, path } = await reopenWithMovedFolder()
  await rename(moved, path)
  // Expire the lookup before allowing any filesystem callbacks to settle.
  clock.advanceTimersByTime(9_000)
  await vi.waitFor(() => expect(backups.status().checkingDestination).toBe(false))
  expect(backups.status()).toEqual(first)
  clock.advanceTimersByTime(24 * 3_600_000 - 9_000)
  expect(backups.status().running).toBe(true)
  vi.useRealTimers()
  expect((await completed()).lastBackup).not.toBe(first.lastBackup)
  expect(warn).not.toHaveBeenCalled()
})

it('adiar o aviso não impede as novas consultas e desativar invalida a consulta em andamento', async () => {
  const { clock, changed, first } = await reopenWithMovedFolder()
  clock.advanceTimersByTime(5_000)
  await vi.waitFor(() => expect(backups.status().destinationError).toBeTruthy())
  backups.dismissDestinationWarning()
  clock.advanceTimersByTime(3_600_000)
  expect(backups.status()).toMatchObject({ checkingDestination: true, destinationDismissed: true })
  await vi.waitFor(() => expect(backups.status().checkingDestination).toBe(false))
  expect(backups.status()).toMatchObject({ destinationDismissed: true, lastBackup: first.lastBackup })
  const pending = backups.recheck()
  await backups.configure(null)
  await pending
  changed.mockClear()
  clock.advanceTimersByTime(48 * 3_600_000)
  expect(backups.status()).toMatchObject({ folder: null, destinationError: null, destinationDismissed: false })
  expect(changed).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
})

it('não recria uma pasta desconectada e mantém o último backup até a próxima tentativa', async () => {
  await backups.configure(folder)
  const first = await completed()
  expect(first.error).toBeNull()
  await rename(folder, folder + '-offline')
  try {
    backups.start()
    const status = await completed()
    expect(status.lastBackup).toBe(first.lastBackup)
    expect(status.error).toContain('Não foi possível concluir')
    expect(warn).toHaveBeenCalledTimes(1)
    await expect(readdir(folder)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await rename(folder + '-offline', folder) }
  backups.start()
  expect((await completed()).error).toBeNull()
  expect(await readdir(folder)).toHaveLength(2)
})

it('tenta novamente uma hora após a falha com o destino original e as alterações pendentes', async () => {
  await backups.configure(folder)
  const first = await completed()
  const id = (await library.preferences()).lastPageId!
  await library.savePage(id, 'Edição pendente', (await library.readPage(id)).revision)
  await rename(folder, folder + '-offline')
  const clock = vi.useFakeTimers()
  try {
    backups.start(false)
    const failed = await completed()
    expect(failed.error).toContain('indisponível')
    expect(failed.lastBackup).toBe(first.lastBackup)
    clock.advanceTimersByTime(59 * 60_000)
    expect(backups.status()).toEqual(failed)
  } finally { await rename(folder + '-offline', folder) }
  clock.advanceTimersByTime(60_000)
  expect(backups.status().running).toBe(true)
  vi.useRealTimers()
  const next = await completed()
  expect(next.error).toBeNull()
  expect(await readFile(join(next.lastBackup!, 'pages', id + '.md'), 'utf8')).toBe('Edição pendente')
})

it('mantém um plano inválido inativo e intacto', async () => {
  const path = join(root, 'backup-location.json')
  await writeFile(path, '{')
  await backups.open()
  expect(backups.status().error).toContain('desativado')
  expect(backups.status().folder).toBeNull()
  expect(await readFile(path, 'utf8')).toBe('{')
})

it('interrompe o backup se outro diretório passar a ocupar o mesmo caminho', async () => {
  const path = join(folder, 'disco')
  await mkdir(path)
  await backups.configure(path)
  const first = await completed()
  expect(first.error).toBeNull()
  await rename(path, path + '-anterior')
  await mkdir(path)
  backups.start()
  expect((await completed()).error).toContain('A pasta de destino mudou')
  expect(await readdir(path)).toEqual([])
  expect(await readdir(path + '-anterior')).toHaveLength(1)
})
