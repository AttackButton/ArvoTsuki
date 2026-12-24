import { mediaPath } from '../synthetic/paths'
import type { ElectronApplication, Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { copyBackup } from '../../electron/backup-copy'
import { Library } from '../../electron/storage'
import { noteLink } from '../../src/shared/note-link'
import { closeTestApp, expect, launch, test as desktopTest } from './electronFixture'

const trashCount = '5 grupos · 8 itens'

async function snapshot(folder: string) {
  const library = await Library.open(join(folder, 'origem'), 'pt-BR')
  try {
    // The two libraries share the welcome page's UUID, but have different contents.
    const id = (await library.preferences()).lastPageId!
    await library.rename(id, 'Índice recuperado')
    const book = await library.create('notebook', null, 'Observatório')
    const note = await library.create('page', book.id, 'Lua', 'Fases da Lua')
    const deleted = await library.create('page', book.id, 'Rascunho', 'Trecho arquivado')
    await library.remove(deleted.id)
    // Four separate notes and one notebook archived with its three notes.
    const archived = await library.create('notebook', null, 'Arquivadas')
    for (let i = 1; i <= 3; i++) {
      const single = await library.create('page', book.id, 'Avulsa ' + i)
      await library.remove(single.id)
      await library.create('page', archived.id, 'Dentro do caderno ' + i)
    }
    await library.remove(archived.id)
    const trash = await library.listTrash()
    expect(trash).toHaveLength(5)
    expect(trash.reduce((sum, entry) => sum + entry.notebookCount + entry.pageCount, 0)).toBe(8)
    const image = await library.importImage({ kind: 'bytes', name: 'Figura.png', bytes: await readFile('build/icon.png') })
    const markdown = '[Ver a Lua](' + noteLink(note.id) + ')\n\n![Figura](' + image.src + ')'
    await library.savePage(id, markdown, (await library.readPage(id)).revision)
    await library.setPreferences({ theme: 'light', showWebVideoThumbnails: true, confirmTrashSinglePage: true })
    const signal = new AbortController().signal
    const capture = await library.captureBackup(signal)
    try {
      const path = await copyBackup(capture.directory, folder, signal)
      const tree = await library.list()
      const counts = [tree.filter(i => i.kind === 'notebook').length, tree.filter(i => i.kind === 'page').length,
        trashCount, (await readdir(join(path, 'assets'))).length].map(String)
      return { path, id, book, note, deleted, markdown, counts, trash }
    } finally { await capture.dispose() }
  } finally { await library.close() }
}

const test = desktopTest.extend<{ backup: Awaited<ReturnType<typeof snapshot>> }>({
  backup: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'arvo-restore-'))
    try { await use(await snapshot(folder)) }
    finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }) }
  },
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const restore = (page: Page) => page.getByRole('dialog', { name: 'Restaurar backup', exact: true })
const choose = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, folder) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
}, path)

async function fileMenu(page: Page, name: string) {
  await button(page, 'Arquivo').click()
  await button(page, name).click()
}

async function checkRestoredTrash(page: Page, expected: Awaited<ReturnType<typeof snapshot>>['trash']) {
  const entries = await page.evaluate(() => window.desktop.listTrash())
  expect(entries).toHaveLength(expected.length)
  expect(entries).toEqual(expect.arrayContaining(expected))
  const trash = button(page, 'Lixeira · 8 itens')
  await expect(trash.locator('.library-trash-count')).toHaveText('8')
  await trash.click()
  const dialog = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  await expect(dialog.locator('.trash-count')).toHaveText(trashCount)
  await expect(dialog.locator('.trash-row')).toHaveCount(5)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

test('restaura em outra biblioteca sem substituir a nota de mesmo UUID ou editar o backup', async ({ app, page, dataDir, backup }) => {
  const originalTree = await page.evaluate(() => window.desktop.list())
  expect(await page.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(backup.id)
  const source = join(backup.path, 'pages', backup.id + '.md')
  const contents = await readFile(source)
  const catalog = await readFile(join(backup.path, 'library.sqlite'))
  const files = await readdir(backup.path)
  await editor(page).fill('Edição da biblioteca atual')
  await choose(app, backup.path)
  await fileMenu(page, 'Restaurar backup…')
  const dialog = restore(page)
  await expect(dialog.locator('.restore-counts dd')).toHaveText(backup.counts)
  await expect(dialog.getByRole('radio', { name: /Biblioteca completa/ })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Nome da biblioteca' }).fill('Recuperada')
  const confirm = dialog.getByRole('button', { name: 'Restaurar e abrir' })
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /Confio na origem deste backup/ }).check()
  const [other] = await Promise.all([app.waitForEvent('window'), confirm.click()])
  await expect(button(other, 'Alternar biblioteca · Recuperada')).toBeVisible()
  await expect(editor(other).getByAltText('Figura')).toBeVisible()
  const tree = await other.evaluate(() => window.desktop.list())
  expect(tree).toEqual(expect.arrayContaining([backup.book, backup.note, expect.objectContaining({
    id: backup.id, name: 'Índice recuperado',
  })]))
  expect(tree.some(item => item.id === backup.deleted.id)).toBe(false)
  await checkRestoredTrash(other, backup.trash)
  expect(await other.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder: null, recentFolders: [] })
  expect(await other.evaluate(() => window.desktop.preferences())).toMatchObject({ theme: 'light' })
  const link = editor(other).getByRole('link', { name: 'Ver a Lua' })
  await expect(link).toHaveAttribute('href', noteLink(backup.note.id))
  await link.click({ modifiers: ['Control'] })
  await expect(editor(other)).toContainText('Fases da Lua')
  await closeTestApp(app)

  const reopened = await launch(dataDir)
  try {
    const current = await reopened.firstWindow()
    await expect(button(current, 'Alternar biblioteca · Recuperada')).toBeVisible()
    await checkRestoredTrash(current, backup.trash)
    expect((await current.evaluate(id => window.desktop.readPage(id), backup.id)).markdown).toBe(backup.markdown)
    await button(current, 'Alternar biblioteca · Recuperada').click()
    const [first] = await Promise.all([reopened.waitForEvent('window'), button(current, 'Minha biblioteca').click()])
    await expect(editor(first)).toHaveText('Edição da biblioteca atual')
    await expect(button(first, 'Lixeira · 0 itens')).toBeVisible()
    await expect(first.locator('.library-trash-count')).toBeHidden()
    expect(await first.evaluate(() => window.desktop.list())).toEqual(originalTree)
    expect(await first.evaluate(() => window.desktop.listTrash())).toEqual([])
  } finally { await closeTestApp(reopened) }
  expect(await readdir(backup.path)).toEqual(files)
  expect(await readFile(source)).toEqual(contents)
  expect(await readFile(join(backup.path, 'library.sqlite'))).toEqual(catalog)
})

async function fileHashes(root: string) {
  const files: Record<string, string> = {}
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    files[relative(root, path)] = entry.isDirectory() ? 'directory' :
      createHash('sha256').update(await readFile(path)).digest('hex')
  }
  return files
}

async function currentLibrary(page: Page, dataDir: string) {
  // The live SQLite files include session bookkeeping. Compare their logical
  // state and the actual note, attachment and trash files separately.
  const state = await page.evaluate(async () => {
    const api = window.desktop
    return { catalog: await api.libraryCatalog(), tree: await api.list(), trash: await api.listTrash(),
      preferences: await api.preferences() }
  })
  return {
    ...state,
    pages: await fileHashes(join(dataDir, 'pages')),
    trashFiles: await fileHashes(join(dataDir, 'trash')),
    assets: await fileHashes(join(dataDir, 'assets')),
  }
}

for (const [action, folder, dismiss] of [
  ['Importar notas…', 'raiz', 'Cancelar'],
  ['Importar notas…', 'pages', 'Escape'],
  ['Abrir biblioteca…', 'raiz', 'Fechar'],
  ['Abrir biblioteca…', 'pages', 'Cancelar'],
] as const) {
  test(`${action} reconhece o backup em ${folder} e preserva a biblioteca após ${dismiss} e reinício`, async ({ app, page, dataDir, backup }) => {
    await page.evaluate(async ({ id, pdf }) => {
      const api = window.desktop
      const archived = await api.create('page', null, 'Arquivo local', 'Manter na Lixeira')
      await api.remove(archived.id)
      const { src } = await api.importMedia(pdf)
      const text = 'Minha edição local\n\n<figure data-notarium="document"><a href="' + src + '">Local.pdf</a></figure>'
      await api.savePage(id, text, (await api.readPage(id)).revision)
      await api.setPreferences({ theme: 'dark', pageZoom: 120, pdfExpand: false })
    }, { id: backup.id, pdf: mediaPath('duas-paginas.pdf') })
    await page.reload()
    await expect(editor(page)).toContainText('Minha edição local')
    const before = await currentLibrary(page, dataDir)
    const source = await fileHashes(backup.path)
    const unchanged = async (current: Page) => {
      await expect(editor(current)).toContainText('Minha edição local')
      expect(await currentLibrary(current, dataDir)).toEqual(before)
      expect(await fileHashes(backup.path)).toEqual(source)
      await expect(readdir(join(dataDir, 'libraries'))).rejects.toMatchObject({ code: 'ENOENT' })
    }
    await choose(app, folder === 'pages' ? join(backup.path, 'pages') : backup.path)
    if (action === 'Importar notas…') {
      await fileMenu(page, action)
      await button(page, 'Escolher pasta').click()
    } else {
      await fileMenu(page, 'Bibliotecas')
      await button(page, action).click()
    }
    const dialog = restore(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.library-destination bdi').first()).toHaveText(await realpath(backup.path))
    await expect(dialog.locator('.restore-counts dd')).toHaveText(backup.counts)
    await expect(dialog.getByRole('radio', { name: 'Biblioteca completa' })).toBeChecked()
    const confirm = dialog.getByRole('button', { name: 'Restaurar e abrir' })
    const trust = dialog.getByRole('checkbox', { name: /Confio na origem/ })
    await expect(trust).not.toBeChecked()
    await expect(confirm).toBeDisabled()
    await dialog.getByRole('textbox', { name: 'Nome da biblioteca' }).fill('Não criar')
    await expect(dialog.locator('.library-destination bdi').last()).toHaveText(join(await realpath(dataDir), 'libraries', 'Não criar'))
    await trust.check()
    await expect(confirm).toBeEnabled()
    await unchanged(page)
    if (dismiss === 'Escape') await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: dismiss, exact: true }).click()
    await expect(dialog).toBeHidden()
    await unchanged(page)
    await closeTestApp(app)
    const reopened = await launch(dataDir)
    try { await unchanged(await reopened.firstWindow()) }
    finally { await closeTestApp(reopened) }
  })
}

test('restaura somente as configurações escolhidas depois da revisão e de Salvar', async ({ app, page, backup }) => {
  const before = await page.evaluate(() => window.desktop.preferences())
  const tree = await page.evaluate(() => window.desktop.list())
  await choose(app, backup.path)
  await fileMenu(page, 'Restaurar backup…')
  await restore(page).getByRole('radio', { name: /Somente configurações/ }).check()
  await restore(page).getByRole('button', { name: 'Revisar configurações' }).click()
  const review = page.getByRole('dialog', { name: 'Importar configurações?' })
  await expect(review.getByRole('checkbox', { name: 'Aparência e navegação' })).toBeChecked()
  await expect(review.getByRole('checkbox', { name: 'Conexões externas' })).not.toBeChecked()
  await expect(review.getByRole('checkbox', { name: 'Exclusão e histórico' })).not.toBeChecked()
  await review.getByRole('button', { name: 'Revisar alterações' }).click()
  const prefs = page.getByRole('dialog', { name: 'Preferências', exact: true })
  await expect(prefs).toBeVisible()
  expect((await page.evaluate(() => window.desktop.preferences())).theme).toBe(before.theme)
  await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(prefs).toBeHidden()
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({
    theme: 'light', showWebVideoThumbnails: before.showWebVideoThumbnails,
    confirmTrashSinglePage: before.confirmTrashSinglePage, lastPageId: before.lastPageId,
  })
  expect((await page.evaluate(() => window.desktop.libraryCatalog())).entries).toHaveLength(1)
  expect(await page.evaluate(() => window.desktop.list())).toEqual(tree)
})
