import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lockLibrary } from '../../electron/library-session'
import { test, expect, closeTestApp, launch } from './electronFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const selector = (page: Page, name = 'Minha biblioteca') => button(page, 'Alternar biblioteca · ' + name)
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function switchWindow(app: ElectronApplication, action: () => Promise<void>, name: string) {
  const events = await app.evaluateHandle(({ app, BrowserWindow, ipcMain }) => {
    const order: string[] = []
    const source = BrowserWindow.getAllWindows()[0]
    source.once('closed', () => order.push('origem fechada'))
    app.once('browser-window-created', (_event, target) => {
      ipcMain.once('notes:library-ready', event => {
        if (event.sender === target.webContents) order.push('conteúdo pronto')
      })
      target.once('show', () => {
        if (!source.isDestroyed() && source.isVisible() && !source.isEnabled()) order.push('origem visível e bloqueada')
        order.push('destino visível')
      })
    })
    return order
  })
  const [page] = await Promise.all([app.waitForEvent('window', { timeout: 10000 }), action()])
  await expect(selector(page, name)).toBeVisible()
  await expect.poll(() => events.jsonValue()).toEqual([
    'conteúdo pronto', 'origem visível e bloqueada', 'destino visível', 'origem fechada',
  ])
  await events.dispose()
  return page
}

async function newLibrary(page: Page, name: string) {
  await selector(page).click()
  await button(page, 'Nova biblioteca…').click()
  await page.getByRole('textbox', { name: 'Nome da biblioteca' }).fill(name)
}

function windowState(app: ElectronApplication) {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return { ...win.getNormalBounds(), maximized: win.isMaximized() }
  })
}

test('preserva posição, tamanho normal e maximização ao criar, alternar e reabrir bibliotecas', async ({ app, page, dataDir }) => {
  await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const area = screen.getDisplayMatching(win.getBounds()).workArea
    win.setBounds({ x: area.x + 32, y: area.y + 24, width: 955, height: 651 })
  })
  await newLibrary(page, 'Outra')
  const first = await windowState(app)
  const source = await app.evaluateHandle(({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const state = { name: '', vetoed: false }
    app.once('browser-window-created', async () => {
      // Once the save is committed only the replacement handles session end.
      win.emit('query-session-end', { preventDefault() { state.vetoed = true } })
      state.name = await win.webContents.executeJavaScript('document.querySelector(".library-switch bdi")?.textContent')
    })
    return state
  })
  const other = await switchWindow(app, () => button(page, 'Criar').click(), 'Outra')
  expect(await source.jsonValue()).toEqual({ name: 'Minha biblioteca', vetoed: false })
  await source.dispose()
  await expect.poll(() => windowState(app)).toEqual(first)

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(865, 595))
  await selector(other, 'Outra').click()
  const normal = await windowState(app)
  expect(normal.width).toBeLessThan(first.width)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize())
  const maximized = { ...normal, maximized: true }
  await expect.poll(() => windowState(app)).toEqual(maximized)
  await switchWindow(app, () => button(other, 'Minha biblioteca').click(), 'Minha biblioteca')
  await expect.poll(() => windowState(app)).toEqual(maximized)
  await closeTestApp(app)

  const reopened = await launch(dataDir)
  try {
    await expect(selector(await reopened.firstWindow())).toBeVisible()
    await expect.poll(() => windowState(reopened)).toEqual(maximized)
    await reopened.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize())
    await expect.poll(() => windowState(reopened)).toEqual(normal)
  } finally { await closeTestApp(reopened) }
})

if (process.platform === 'linux' && process.env.ARVOTSUKI_TEST_WAYLAND !== '1') {
  test('a troca maximizada no segundo monitor conserva a nota e o tamanho normal ao desconectar a tela', async ({ dataDir }) => {
    const screens = ['--screen-info={1440x900}{1920x1200 devicePixelRatio=1.5}']
    const bounds = { x: 1486, y: 38, width: 958, height: 654, maximized: true }
    await writeFile(join(dataDir, 'window.json'), JSON.stringify(bounds))
    const app = await launch(dataDir, screens)
    try {
      const page = await app.firstWindow()
      await button(page, 'Configurar depois').click()
      await editor(page).fill('Nota no segundo monitor')
      await newLibrary(page, 'Projeto')
      const other = await switchWindow(app, () => button(page, 'Criar').click(), 'Projeto')
      await expect.poll(() => windowState(app)).toEqual(bounds)
      await selector(other, 'Projeto').click()
      const original = await switchWindow(app, () => button(other, 'Minha biblioteca').click(), 'Minha biblioteca')
      await expect(editor(original)).toHaveText('Nota no segundo monitor')
      await expect.poll(() => windowState(app)).toEqual(bounds)
      expect(await app.evaluate(({ BrowserWindow, screen }) =>
        screen.getDisplayMatching(BrowserWindow.getAllWindows()[0].getBounds()).scaleFactor)).toBe(1.5)
    } finally { await closeTestApp(app) }

    const single = await launch(dataDir)
    try {
      const page = await single.firstWindow()
      await expect(editor(page)).toHaveText('Nota no segundo monitor')
      const centered = { ...bounds, x: 241, y: 123 }
      await expect.poll(() => windowState(single)).toEqual(centered)
      expect(await single.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()))
        .toEqual({ x: 0, y: 0, width: 1440, height: 900 })
      await single.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize())
      await expect.poll(() => windowState(single)).toEqual({ ...centered, maximized: false })
      await expect(selector(page)).toBeInViewport()
      await expect(editor(page)).toBeInViewport()
    } finally { await closeTestApp(single) }
  })

  test('a escala de 125% não acumula arredondamentos e desconectar o monitor traz a janela de volta', async ({ dataDir }) => {
    const bounds = { x: 1485, y: 37, width: 959, height: 655, maximized: false }
    await writeFile(join(dataDir, 'window.json'), JSON.stringify(bounds))
    const app = await launch(dataDir, ['--screen-info={1440x900}{1920x1200 devicePixelRatio=1.25}'])
    try {
      const page = await app.firstWindow()
      await button(page, 'Configurar depois').click()
      expect(await windowState(app)).toEqual(bounds)
      await newLibrary(page, 'Outra')
      await switchWindow(app, () => button(page, 'Criar').click(), 'Outra')
      expect(await windowState(app)).toEqual(bounds)
    } finally { await closeTestApp(app) }

    const single = await launch(dataDir)
    try {
      await expect(selector(await single.firstWindow(), 'Outra')).toBeVisible()
      expect(await windowState(single)).toEqual({ ...bounds, x: 240, y: 122 })
    } finally { await closeTestApp(single) }
  })
}

test('alternar salva as duas notas, separa o estado e reabre a última biblioteca no mesmo perfil', async ({ app, page, dataDir }) => {
  const originalId = await page.evaluate(async () => {
    localStorage.setItem('local-test', 'original')
    return (await window.desktop.preferences()).lastPageId!
  })
  await editor(page).fill('Texto da primeira biblioteca')
  await newLibrary(page, 'Pesquisa')
  const other = await switchWindow(app, () => button(page, 'Criar').click(), 'Pesquisa')
  expect(await other.evaluate(() => localStorage.getItem('local-test'))).toBeNull()
  expect(await other.evaluate(() => window.desktop.list())).toEqual([])
  expect(await readFile(join(dataDir, 'pages', originalId + '.md'), 'utf8')).toContain('Texto da primeira biblioteca')
  await button(other, 'Nova nota').click()
  await other.getByRole('textbox', { name: 'Nome da nova nota' }).fill('Outra nota')
  await other.keyboard.press('Enter')
  await editor(other).fill('Rascunho da pesquisa')
  await selector(other, 'Pesquisa').click()
  await expect(button(other, 'Pesquisa')).toHaveAttribute('aria-current', 'true')
  const first = await switchWindow(app, () => button(other, 'Minha biblioteca').click(), 'Minha biblioteca')
  await expect(editor(first)).toHaveText('Texto da primeira biblioteca')
  expect(await first.evaluate(() => localStorage.getItem('local-test'))).toBe('original')
  await button(first, 'Recolher painel').click()
  await selector(first).click()
  const again = await switchWindow(app, () => button(first, 'Pesquisa').click(), 'Pesquisa')
  await expect(editor(again)).toHaveText('Rascunho da pesquisa')
  await expect(button(again, 'Recolher painel')).toBeVisible()
  expect(await app.evaluate(({ ipcMain }) => ipcMain.listenerCount('notes:close-result'))).toBe(1)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const current = await reopened.firstWindow()
    await expect(selector(current, 'Pesquisa')).toBeVisible()
    await expect(editor(current)).toHaveText('Rascunho da pesquisa')
  } finally { await closeTestApp(reopened) }
})

test('a biblioteca vazia oferece o primeiro caderno no centro do painel, inclusive pelo teclado', async ({ app, page }) => {
  await newLibrary(page, 'Projetos')
  const empty = await switchWindow(app, () => button(page, 'Criar').click(), 'Projetos')
  const create = button(empty, 'Criar primeiro caderno')
  await expect(create).toBeVisible()
  const offset = await create.evaluate(element => {
    const box = element.getBoundingClientRect()
    const panel = element.parentElement!.getBoundingClientRect()
    return Math.max(Math.abs(box.left + box.right - panel.left - panel.right),
      Math.abs(box.top + box.bottom - panel.top - panel.bottom))
  })
  expect(offset).toBeLessThan(2)
  await create.focus()
  await create.press('Enter')
  await expect(empty.getByRole('dialog', { name: 'Novo caderno' })).toBeVisible()
})

test('gerenciar renomeia só na lista e permite reabrir a pasta removida sem apagar o conteúdo', async ({ app, page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'library-external-'))
  try {
    await newLibrary(page, 'Viagens')
    await page.getByLabel('Escolher outra pasta').check()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    const other = await switchWindow(app, () => button(page, 'Escolher pasta…').click(), 'Viagens')
    const item = await other.evaluate(() => window.desktop.create('page', null, 'Itinerário'))
    await selector(other, 'Viagens').click()
    await button(other, 'Gerenciar bibliotecas…').click()
    const current = button(other, 'Remover Viagens da lista')
    const original = button(other, 'Remover Minha biblioteca da lista')
    await expect(current).toBeDisabled()
    await expect(current).toHaveAccessibleDescription(/Abra outra biblioteca/)
    await expect(original).toBeDisabled()
    await expect(original).toHaveAccessibleDescription(/biblioteca original/)
    expect((await current.boundingBox())!.x).toBe((await original.boundingBox())!.x)
    await button(other, 'Renomear Viagens').click()
    await other.getByRole('textbox', { name: 'Nome da biblioteca' }).fill('Roteiros')
    await button(other, 'Salvar').click()
    const manager = other.getByRole('dialog', { name: 'Gerenciar bibliotecas' })
    await expect(manager.getByRole('group', { name: 'Roteiros' })).toBeVisible()
    const first = await switchWindow(app, () => manager.getByRole('button', { name: 'Alternar biblioteca · Minha biblioteca' }).click(), 'Minha biblioteca')
    await selector(first).click()
    await button(first, 'Gerenciar bibliotecas…').click()
    const remove = button(first, 'Remover Roteiros da lista')
    await expect(remove).toBeEnabled()
    await expect(remove).toHaveAccessibleDescription(/Os arquivos permanecerão na pasta/)
    expect((await remove.boundingBox())!.x).toBe((await button(first, 'Remover Minha biblioteca da lista').boundingBox())!.x)
    await remove.click()
    await button(first, 'Remover da lista').click()
    await expect(first.getByRole('group', { name: 'Roteiros' })).toHaveCount(0)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    }, join(folder, 'Viagens'))
    await button(first, 'Abrir biblioteca…').click()
    await expect(button(first, 'Abrir biblioteca…')).toBeEnabled()
    expect((await first.evaluate(() => window.desktop.libraryCatalog())).entries).toHaveLength(1)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    const restored = await switchWindow(app, () => button(first, 'Abrir biblioteca…').click(), 'Viagens')
    expect((await restored.evaluate(() => window.desktop.list())).map(row => row.id)).toEqual([item.id])
  } finally {
    await closeTestApp(app)
    await rm(folder, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('uma falha ao salvar cancela a troca e o editor volta a aceitar alterações', async ({ app, page }) => {
  await newLibrary(page, 'Rascunhos')
  await app.evaluate(({ ipcMain }) => {
    const channel = 'notes:close-result'
    const listener = ipcMain.listeners(channel)[0] as (event: Electron.IpcMainEvent, saved: boolean, id: number) => void
    ipcMain.removeListener(channel, listener)
    ipcMain.once(channel, (event, _saved, id) => {
      ipcMain.on(channel, listener)
      listener(event, false, id)
    })
  })
  await button(page, 'Criar').click()
  await expect(page.getByRole('alert')).toContainText('A biblioteca atual continua aberta')
  await expect(page.getByRole('group', { name: 'Rascunhos' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true')
  await editor(page).fill('Posso continuar editando')
  await selector(page).click()
  await switchWindow(app, () => button(page, 'Rascunhos').click(), 'Rascunhos')
})

test('sair enquanto a próxima janela carrega preserva a edição e reabre a biblioteca escolhida', async ({ app, page, dataDir }) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  await editor(page).fill('Salvar antes da troca')
  await newLibrary(page, 'Acervo')
  await app.evaluate(({ app }) => {
    app.once('browser-window-created', (_event, next) => {
      next.webContents.once('did-finish-load', () => app.quit())
    })
  })
  const closed = app.waitForEvent('close', { timeout: 12000 })
  await button(page, 'Criar').click()
  await closed
  expect(await readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).toContain('Salvar antes da troca')
  const reopened = await launch(dataDir)
  try {
    const current = await reopened.firstWindow()
    await expect(selector(current, 'Acervo')).toBeVisible()
    await expect(button(current, 'Criar primeiro caderno')).toBeVisible()
  } finally { await closeTestApp(reopened) }
})

test('ao iniciar com o volume ausente, avisa na biblioteca original e preserva o caminho salvo', async ({ app, page, dataDir }) => {
  await newLibrary(page, 'Móvel')
  await switchWindow(app, () => button(page, 'Criar').click(), 'Móvel')
  await closeTestApp(app)
  const path = join(dataDir, 'libraries', 'Móvel')
  await rename(path, path + '-offline')
  const fallback = await launch(dataDir)
  try {
    const view = await fallback.firstWindow()
    await expect(selector(view)).toBeVisible()
    await expect(view.getByText(/Não foi possível abrir “Móvel”/)).toBeVisible()
    await expect(readFile(join(path, 'library.sqlite'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await closeTestApp(fallback) }
  await rename(path + '-offline', path)
  const reconnected = await launch(dataDir)
  try { await expect(selector(await reconnected.firstWindow(), 'Móvel')).toBeVisible() }
  finally { await closeTestApp(reconnected) }
})

test('uma pasta em uso por outro perfil não impede o acesso à original nem recebe novas gravações', async ({ app, page, dataDir }) => {
  await newLibrary(page, 'Ocupada')
  await switchWindow(app, () => button(page, 'Criar').click(), 'Ocupada')
  await closeTestApp(app)
  const release = await lockLibrary(join(dataDir, 'libraries', 'Ocupada'))
  try {
    const fallback = await launch(dataDir)
    try {
      const view = await fallback.firstWindow()
      await expect(selector(view)).toBeVisible()
      await expect(view.getByText(/Não foi possível abrir “Ocupada”/)).toBeVisible()
      const message = await view.evaluate(async () => {
        const { entries } = await window.desktop.libraryCatalog()
        try { await window.desktop.libraryAction({ type: 'switch', id: entries[1].id }) }
        catch (error) { return String(error) }
      })
      expect(message).toContain('já está aberta')
      await expect(editor(view)).toBeEditable()
      await editor(view).fill('Anotação da biblioteca original')
    } finally { await closeTestApp(fallback) }
  } finally { release() }
})
