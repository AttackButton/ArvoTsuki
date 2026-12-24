// @vitest-environment node
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { runImport } from '../electron/import-command'
import { LibraryCatalog } from '../electron/library-catalog'
import { profileLayout } from '../electron/profile'
import { Library } from '../electron/storage'

test('Windows usa ArvoTsuki sob o appData do Electron e conserva a biblioteca selecionada ao reiniciar', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'win-profile-')))
  try {
    const appData = join(home, 'Dados do Usuário', 'Roaming')
    const profile = join(appData, 'ArvoTsuki')
    const layout = () => profileLayout(appData, home, { XDG_DATA_HOME: home, XDG_CONFIG_HOME: home }, 'win32')
    expect(layout()).toEqual({ userData: profile, data: profile })
    expect(await readdir(home)).toEqual([])
    await mkdir(join(profile, 'Cache'), { recursive: true })
    const list = await LibraryCatalog.open(layout().data)
    expect(list.current.path).toBe(profile)
    const original = await Library.open(list.current.path)
    const note = await original.create('page', null, 'Inicial', 'Nota da biblioteca original')
    await original.close()
    const active = await list.create('Anotações')
    await list.activate(active.id)

    const db = join(active.path, 'library.sqlite')
    const inode = (await stat(db, { bigint: true })).ino
    const manifest = join(home, 'estrutura.json')
    await writeFile(manifest, JSON.stringify({ items: [{ kind: 'page', name: 'Luz', markdown: 'Refração' }] }))
    const selected = (await LibraryCatalog.open(layout().data)).current
    expect(selected).toEqual(active)
    const imported = await runImport(selected.path, manifest)
    expect(imported.created).toBe(1)
    const page = imported.items[0]
    const library = await Library.open(selected.path)
    try {
      const saved = await library.readPage(page.id)
      expect(saved.markdown).toBe('Refração')
      await library.savePage(page.id, 'Refração e reflexão', saved.revision)
    } finally { await library.close() }

    const reopened = (await LibraryCatalog.open(layout().data)).current
    expect(reopened).toEqual(active)
    expect((await stat(db, { bigint: true })).ino).toBe(inode)
    expect(await readFile(join(reopened.path, 'pages', page.id + '.md'), 'utf8')).toBe('Refração e reflexão')
    expect(await readFile(join(profile, 'pages', note.id + '.md'), 'utf8')).toBe('Nota da biblioteca original')
    expect(await readdir(appData)).toEqual(['ArvoTsuki'])
  } finally { await rm(home, { recursive: true, force: true, maxRetries: 3 }) }
})
