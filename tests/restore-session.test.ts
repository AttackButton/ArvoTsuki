// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copyBackup } from '../electron/backup-copy'
import { LibraryCatalog } from '../electron/library-catalog'
import { libraryActions, openLibrarySession } from '../electron/library-session'
import { NativeLibrarySource, NoteTransfers } from '../electron/note-transfers'
import { RestoreSession } from '../electron/restore-session'
import { Library } from '../electron/storage'

let temp: string, folder: string, snapshot: string, id: string, profile: string
let catalog: LibraryCatalog, restores: RestoreSession

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), 'restore-session-'))
  folder = join(temp, 'backups')
  profile = join(temp, 'profile')
  await mkdir(folder)
  catalog = await LibraryCatalog.open(profile)
  restores = new RestoreSession(catalog, () => () => {})
  const source = await Library.open(join(temp, 'source'), 'pt-BR', { examples: false })
  try {
    id = (await source.create('page', null, 'Relatório', 'Original')).id
    await source.savePage(id, 'Revisado', (await source.readPage(id)).revision)
    const signal = new AbortController().signal
    const captured = await source.captureBackup(signal)
    try { snapshot = await copyBackup(captured.directory, folder, signal) }
    finally { await captured.dispose() }
  } finally { await source.close() }
})

afterEach(async () => {
  vi.useRealTimers()
  await restores.close()
  await rm(temp, { recursive: true, force: true })
})

it('vincula a restauração à pasta escolhida, exige confiança e não substitui um destino existente', async () => {
  const first = (await restores.preview(snapshot))!
  const next = (await restores.preview(join(snapshot, 'trash')))!
  await expect(restores.restore(first.token, 'Primeira', true)).rejects.toThrow('expirou')
  await expect(restores.restore(next.token, 'Outra', false)).rejects.toThrow('Confie')
  await expect(restores.restore(next.token, '../substituir', true)).rejects.toThrow()
  const collision = join(next.parent, next.name)
  await mkdir(collision, { recursive: true })
  await writeFile(join(collision, 'manter.txt'), 'ok')
  await expect(restores.restore(next.token, next.name, true)).rejects.toThrow('existe')
  expect(await readFile(join(collision, 'manter.txt'), 'utf8')).toBe('ok')
  restores.cancel(next.token)
  await expect(restores.restore(next.token, 'Outra', true)).rejects.toThrow('expirou')
  expect(catalog.state().entries).toHaveLength(1)
})

it('limpa a pasta reservada ao mudar uma nota após a prévia e libera o agendamento', async () => {
  const resume = vi.fn()
  restores = new RestoreSession(catalog, () => resume)
  const preview = (await restores.preview(snapshot))!
  await writeFile(join(snapshot, 'pages', id + '.md'), 'Modificada')
  await expect(restores.restore(preview.token, 'Teste', true)).rejects.toThrow('mudou')
  expect(await readdir(preview.parent)).toEqual([])
  expect(resume).toHaveBeenCalledOnce()
  expect(catalog.state().entries).toHaveLength(1)
})

it('o cancelamento durante a cópia não registra uma biblioteca e libera os backups', async () => {
  const resume = vi.fn()
  restores = new RestoreSession(catalog, () => resume)
  const actions = libraryActions(catalog, {
    checkReady() {}, chooseFolder: async () => snapshot, confirmOpen: async () => false,
    showFolder: async () => {}, switchTo: async () => { throw Error('unexpected switch') },
  }, restores)
  const { token, parent } = (await actions({ type: 'previewBackup' }))!.restore!
  const copying = actions({ type: 'restoreBackup', token, name: 'Teste', trusted: true })
  await expect(actions({ type: 'open' })).rejects.toThrow('Aguarde')
  await actions({ type: 'cancelRestore', token })
  expect(await copying).toBeNull()
  expect(catalog.state().entries).toHaveLength(1)
  expect(await readdir(parent)).toEqual([])
  expect(resume).toHaveBeenCalledOnce()
})

it('preserva o histórico de um backup antigo para consulta na primeira sessão', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3650 * 86400_000)
  const actions = libraryActions(catalog, {
    checkReady() {}, chooseFolder: async () => snapshot, confirmOpen: async () => false,
    showFolder: async () => {},
    async switchTo(entry, reviewingBackup) {
      const session = await openLibrarySession(entry, reviewingBackup)
      try {
        const versions = await session.library.listPageVersions(id)
        expect(versions).toHaveLength(1)
        expect(await session.library.readPageVersion(id, versions[0].id)).toBe('Original')
      } finally { await session.close(false) }
      const reopened = await openLibrarySession(entry)
      try { expect(await reopened.library.listPageVersions(id)).toEqual([]) }
      finally { await reopened.close(false) }
    },
  }, restores)
  const preview = (await actions({ type: 'previewBackup' }))!.restore!
  await actions({ type: 'restoreBackup', token: preview.token, name: preview.name, trusted: true })
  expect(catalog.state().entries).toHaveLength(2)
})

it('protege backups em importações recursivas e mistas sem bloquear pastas comuns chamadas pages', async () => {
  const library = await Library.open(profile, 'pt-BR', { examples: false })
  try {
    const choose = { paths: [folder] }
    const transfers = new NoteTransfers(library, async () => choose.paths)
    const request = { type: 'import', source: 'folder', includeSubfolders: true } as const
    const pages = join(folder, 'pages')
    await mkdir(pages)
    const common = join(pages, 'Estudos.md')
    await writeFile(common, 'Anotações')
    await expect(transfers.preview(request)).rejects.toThrow('contém uma biblioteca')
    choose.paths = [join(snapshot, 'pages', id + '.md')]
    await expect(transfers.preview({ ...request, source: 'files' })).rejects.toBeInstanceOf(NativeLibrarySource)
    choose.paths.push(common)
    await expect(transfers.preview({ ...request, source: 'files' })).rejects.toThrow('único backup')
    choose.paths = [pages]
    const plan = (await transfers.preview(request))!
    expect(plan.notes).toBe(1)
    expect(await library.list()).toEqual([])
  } finally { await library.close() }
})
