// @vitest-environment node
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LibraryCatalog } from '../electron/library-catalog'
import { libraryActions, lockLibrary, openLibrarySession } from '../electron/library-session'

let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'library-lock-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('mantém o bloqueio da pasta até concluir o fechamento e permite reabri-la depois', async () => {
  const catalog = await LibraryCatalog.open(root)
  const session = await openLibrarySession(catalog.current)
  try {
    await expect(lockLibrary(root)).rejects.toThrow('já está aberta')
    await expect(openLibrarySession(catalog.current)).rejects.toThrow('já está aberta')
  } finally { await session.close(false) }
  const release = await lockLibrary(root)
  release()
})

it('não usa um arquivo compartilhado para bloquear a pasta', async () => {
  const target = join(root, 'texto.md')
  await writeFile(target, 'preservar')
  await link(target, join(root, 'library-session.sqlite'))
  await expect(lockLibrary(root)).rejects.toThrow('inválida')
  expect(await readFile(target, 'utf8')).toBe('preservar')
})

it('ignora caminhos do renderer e impede operações simultâneas durante a escolha de uma pasta', async () => {
  const catalog = await LibraryCatalog.open(root)
  let cancel!: () => void
  const picker = new Promise<undefined>(resolve => { cancel = () => resolve(undefined) })
  const run = libraryActions(catalog, {
    chooseFolder: () => picker,
    confirmOpen: async () => { throw Error() },
    checkReady() {},
    showFolder: async () => { throw Error() },
    switchTo: async () => { throw Error() },
  })
  const request = { type: 'open', path: root } as const
  const opening = run(request)
  await expect(run({ type: 'create', name: 'Concorrente' })).rejects.toThrow('Aguarde')
  cancel()
  expect(await opening).toBeNull()
  expect(catalog.state().entries).toHaveLength(1)
  expect(await run({ type: 'rename', id: catalog.current.id, name: 'Pessoal' })).toMatchObject({
    entries: [{ name: 'Pessoal' }],
  })
})
