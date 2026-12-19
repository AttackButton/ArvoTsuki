import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect, launch } from './studyFixture'

async function mockFolderPicker(app: ElectronApplication, paths: string[]) {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => {
      const path = paths.shift()
      return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
    }
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  }, paths)
}

async function openPanel(page: Page) {
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await page.getByRole('button', { name: 'Backup da biblioteca…' }).click()
  const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
  await expect(panel).toContainText('Backups automáticos desativados')
  return panel
}

const disablePrompt = (page: Page) => page.getByRole('dialog', { name: 'Desativar backups automáticos?' })

test('a pasta escolhida recebe uma biblioteca independente que reabre com suas notas e anexos', async ({ app, page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'folio-e2e-backup-'))
  const source = await readFile('build/icon.png')
  const { id, asset } = await page.evaluate(async png => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const image = await api.importImage({ kind: 'bytes', name: 'Diagrama.png', bytes: Uint8Array.from(atob(png), c => c.charCodeAt(0)) })
    await api.savePage(id, 'Exemplo\n\n![Diagrama](' + image.src + ')\n', (await api.readPage(id)).revision)
    return { id, asset: image.src.split('/').at(-1)! }
  }, source.toString('base64'))
  await page.reload()
  try {
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(editor.getByAltText('Diagrama')).toBeVisible()
    await editor.press('Control+Home')
    await page.keyboard.insertText('Revisão ')
    await mockFolderPicker(app, [folder])
    const panel = await openPanel(page)
    await panel.getByRole('button', { name: 'Escolher pasta…' }).click()
    await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
    const status = await page.evaluate(() => window.desktop.backupStatus())
    const backup = status.lastBackup!
    expect(status.error).toBeNull()
    expect(await readdir(folder)).toHaveLength(1)
    expect(await readdir(backup)).not.toContain('backup-location.json')
    expect(await readdir(backup)).not.toContain('backup-notice.json')
    expect(await readFile(join(backup, 'assets', asset))).toEqual(source)
    const disable = panel.getByRole('button', { name: 'Desativar', exact: true })
    await disable.click()
    await expect(disablePrompt(page).getByRole('button', { name: 'Manter ativados' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(disablePrompt(page)).toBeHidden()
    expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder: status.folder, lastBackup: backup })
    // A copy started independently invalidates a pending confirmation.
    await disable.click()
    await expect(disablePrompt(page)).toBeVisible()
    await page.evaluate(() => window.desktop.backupNow())
    await expect(disablePrompt(page)).toBeHidden()
    await expect(disable).toBeEnabled()
    const updated = await page.evaluate(() => window.desktop.backupStatus())
    expect(updated).toMatchObject({ folder: status.folder, running: false, error: null })
    expect(updated.lastBackup).not.toBe(backup)
    await disable.click()
    await disablePrompt(page).getByRole('button', { name: 'Desativar', exact: true }).click()
    await expect(panel).toContainText('Backups automáticos desativados')
    await panel.getByRole('button', { name: 'Concluir' }).click()
    await expect(panel).toBeHidden()
    await editor.fill('Alterada depois do backup')
    await expect(page.locator('.save-state')).toHaveText('Salvo')
    const restored = await launch(backup)
    try {
      const second = await restored.firstWindow()
      const note = second.getByRole('textbox', { name: 'Conteúdo da nota' })
      await expect(note).toContainText('Revisão Exemplo')
      await expect(note.getByAltText('Diagrama')).toBeVisible()
      expect(await second.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(id)
      expect(await second.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder: null, recentFolders: [] })
    } finally { await restored.close() }
  } finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }) }
})

test('reativa o backup na pasta recente selecionada e pede confirmação para continuar sem backup', async ({ app, page }) => {
  const root = await mkdtemp(join(tmpdir(), 'folio-e2e-recentes-'))
  try {
    const first = await realpath(await mkdtemp(join(root, 'a-')))
    const second = await realpath(await mkdtemp(join(root, 'b-')))
    await mockFolderPicker(app, [first, second])
    const panel = await openPanel(page)
    const done = panel.getByRole('button', { name: 'Concluir' })
    const prompt = page.getByRole('dialog', { name: 'Continuar sem backup automático?' })
    await done.click()
    await expect(prompt.getByRole('button', { name: 'Voltar' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(prompt).toBeHidden()
    await panel.getByRole('button', { name: 'Escolher pasta…' }).click()
    await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
    await panel.getByRole('button', { name: 'Alterar pasta…' }).click()
    await expect(panel).toContainText(second)
    await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
    await panel.getByRole('button', { name: 'Desativar', exact: true }).click()
    await disablePrompt(page).getByRole('button', { name: 'Desativar', exact: true }).click()
    await expect(panel.getByRole('radio', { name: second })).toBeChecked()
    await done.click()
    await openPanel(page)
    await done.click()
    await prompt.getByRole('button', { name: 'Continuar sem backup' }).click()
    await expect(panel).toBeHidden()

    await openPanel(page)
    await expect(panel.getByRole('radio', { name: second })).toBeChecked()
    const previous = panel.getByRole('radio', { name: first })
    await previous.check()
    await panel.getByRole('button', { name: 'Escolher outra pasta…' }).click()
    const enable = panel.getByRole('button', { name: 'Ativar backup' })
    await expect(enable).toBeEnabled()
    await expect(previous).toBeChecked()
    expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({
      folder: null, running: false, recentFolders: [second, first],
    })
    expect(await readdir(first)).toHaveLength(1)
    await enable.click()
    await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
    expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder: first, error: null })
    expect(await readdir(first)).toHaveLength(2)
    expect(await readdir(second)).toHaveLength(1)
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
})

test('remove uma pasta e limpa o histórico sem apagar os backups no disco', async ({ app, page }) => {
  const root = await mkdtemp(join(tmpdir(), 'folio-e2e-historico-'))
  try {
    const first = await realpath(await mkdtemp(join(root, 'a-')))
    const second = await realpath(await mkdtemp(join(root, 'b-')))
    await mockFolderPicker(app, [first, second])
    const status = () => page.evaluate(() => window.desktop.backupStatus())
    const copies: string[] = []
    for (const folder of [first, second]) {
      await page.evaluate(() => window.desktop.chooseBackupFolder())
      await expect.poll(status, { timeout: 10000 }).toMatchObject({ folder, running: false, error: null })
      copies.push((await status()).lastBackup!)
    }
    await page.evaluate(() => window.desktop.disableBackup())
    const panel = await openPanel(page)
    await expect(panel.getByRole('radio', { name: second })).toBeChecked()
    await panel.getByRole('button', { name: `Remover ${second} do histórico` }).click()
    await expect(panel.getByRole('radio', { name: first })).toBeChecked()
    await expect(panel.getByRole('radio')).toHaveCount(1)
    const clear = panel.getByRole('button', { name: 'Limpar histórico' })
    const prompt = page.getByRole('dialog', { name: 'Limpar o histórico de pastas?' })
    await clear.click()
    const cancel = prompt.getByRole('button', { name: 'Cancelar' })
    await expect(cancel).toBeFocused()
    await cancel.click()
    expect((await status()).recentFolders).toEqual([first])
    await clear.click()
    await prompt.getByRole('button', { name: 'Limpar histórico' }).click()
    const choose = panel.getByRole('button', { name: 'Escolher pasta…' })
    await expect(choose).toBeEnabled()
    await expect(clear).toBeHidden()
    await expect(panel.getByRole('button', { name: 'Ativar backup' })).toBeHidden()
    await panel.getByRole('button', { name: 'Concluir' }).click()
    await page.getByRole('button', { name: 'Continuar sem backup' }).click()
    await openPanel(page)
    await expect(choose).toBeEnabled()
    await expect(panel.getByRole('radio')).toHaveCount(0)
    expect(await status()).toMatchObject({ folder: null, recentFolders: [] })
    for (const copy of copies) expect(await readdir(copy)).toContain('library.sqlite')
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
})

test('configura o backup pelas Preferências sem salvar nem perder o rascunho dos lembretes', async ({ app, page }) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'folio-e2e-backup-preferencias-')))
  try {
    await mockFolderPicker(app, [folder])
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const preferences = page.getByRole('dialog', { name: 'Preferências' })
    const search = preferences.getByRole('searchbox')
    await search.fill('backup')
    const reminder = preferences.getByRole('checkbox', { name: 'Lembrar de configurar o backup' })
    await expect(reminder).toBeChecked()
    await reminder.uncheck()
    const shortcut = preferences.getByRole('button', { name: 'Backup da biblioteca…', exact: true })
    await expect(shortcut).toContainText('Backups automáticos desativados')
    await shortcut.click()
    const panel = page.getByRole('dialog', { name: 'Backup da biblioteca', exact: true })
    await panel.getByRole('button', { name: 'Escolher pasta…' }).click()
    await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
    await panel.getByRole('button', { name: 'Concluir' }).click()
    await expect(panel).toBeHidden()
    await expect(shortcut).toContainText('Backups automáticos ativados')
    await expect(shortcut).toContainText(folder)
    await expect(search).toHaveValue('backup')
    await expect(reminder).toBeVisible()
    await expect(reminder).not.toBeChecked()
    await preferences.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(preferences).toBeHidden()
    expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder, error: null })
    expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({ backupSetupReminder: true })
  } finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }) }
})
