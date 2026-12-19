import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'

for (const reason of ['SIGTERM', 'shutdown', 'query-session-end', 'app.quit'] as const) {
  test(`${reason} grava o texto digitado imediatamente antes de sair`, async ({ app, page, dataDir }) => {
    test.skip(reason === 'SIGTERM' && process.platform === 'win32', 'O Windows termina o processo diretamente.')
    const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
    const path = join(dataDir, 'pages', id + '.md')
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await page.clock.install()
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000))
    await editor.fill('Alteração')
    await expect.poll(() => readFile(path, 'utf8')).toContain('Alteração')
    await editor.press('Control+End')
    await page.keyboard.insertText(' pendente')
    await expect(editor).toHaveText('Alteração pendente')
    expect(await readFile(path, 'utf8')).not.toContain('pendente')
    const child = app.process()
    const closed = app.waitForEvent('close', { timeout: 8_000 })
    if (reason === 'SIGTERM') {
      child.kill('SIGTERM')
    } else {
      const prevented = await app.evaluate(({ app, BrowserWindow, powerMonitor }, reason) => {
        let prevented = false
        const event = { preventDefault() { prevented = true } }
        if (reason === 'app.quit') app.quit()
        else if (reason === 'shutdown') powerMonitor.emit('shutdown', event)
        else BrowserWindow.getAllWindows()[0].emit('query-session-end', event)
        return prevented
      }, reason)
      if (reason !== 'app.quit') expect(prevented).toBe(true)
    }
    await closed
    expect(child.signalCode).toBeNull()
    expect(child.exitCode).toBe(0)
    expect(await readFile(path, 'utf8')).toContain('Alteração pendente')
  })
}

test('a consulta de fim de sessão preserva as duas versões quando a nota mudou em disco', async ({ app, page, dataDir }) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const path = join(dataDir, 'pages', id + '.md')
  const other = 'Versão de outro editor\n'
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await writeFile(path, other)
  await editor.fill('Texto da janela')
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    ipcMain.on('notes:close-result', (_event, saved) => {
      if (!saved) process.env.FOLIO_SAVE_FAILURES = String(Number(process.env.FOLIO_SAVE_FAILURES ?? 0) + 1)
    })
    BrowserWindow.getAllWindows()[0].emit('query-session-end', { preventDefault() {} })
  })
  await expect.poll(() => app.evaluate(() => process.env.FOLIO_SAVE_FAILURES)).toBe('4')
  await expect(editor).toHaveAttribute('contenteditable', 'true')
  await expect(editor).toHaveText('Texto da janela')
  expect(await readFile(path, 'utf8')).toBe(other)
  await page.getByRole('button', { name: 'Salvar cópia', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).lastPageId)).not.toBe(id)
})

test('a perda de uma resposta permite continuar editando e fechar normalmente depois', async ({ app, page, dataDir }) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Antes do cancelamento')
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    // Drop just the first acknowledgement, after the editor has been locked.
    const channel = 'notes:close-result'
    const listener = ipcMain.listeners(channel)[0] as (event: Electron.IpcMainEvent, saved: boolean, id: number) => void
    ipcMain.removeListener(channel, listener)
    ipcMain.once(channel, () => {
      ipcMain.on(channel, listener)
      process.env.FOLIO_DROPPED_REPLY = '1'
    })
    BrowserWindow.getAllWindows()[0].emit('query-session-end', { preventDefault() {} })
  })
  await expect.poll(() => app.evaluate(() => process.env.FOLIO_DROPPED_REPLY)).toBe('1')
  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await expect(editor).toHaveAttribute('contenteditable', 'true', { timeout: 7_000 })
  await editor.fill('Depois do cancelamento')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  expect(await readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).toContain('Depois do cancelamento')
})
