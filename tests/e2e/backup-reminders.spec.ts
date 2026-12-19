import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { Library } from '../../electron/storage'
import { expect, launch, test } from './electronFixture'

const reminder = (page: Page) => page.getByRole('region', { name: 'Lembrete de backup' })
const settings = (page: Page) => page.evaluate(() => window.desktop.preferences())
const noticePath = (dataDir: string) => join(dataDir, 'backup-notice.json')
const makeDue = (dataDir: string) => writeFile(noticePath(dataDir), JSON.stringify({
  configured: false, last: Date.now() - 400 * 86400000, shownCount: 0,
}))

test.beforeEach(async ({ dataDir }) => {
  const library = await Library.open(dataDir)
  await library.close()
  await makeDue(dataDir)
})

async function session(dataDir: string, check: (page: Page) => Promise<void>) {
  const app = await launch(dataDir)
  try {
    await check(await app.firstWindow())
  } finally { await app.close() }
}

test('adiar o lembrete mantém a frequência automática e evita repeti-lo ao reabrir', async ({ dataDir }) => {
  const started = Date.now()
  await session(dataDir, async page => {
    await reminder(page).getByRole('button', { name: 'Lembrar depois' }).click()
    await expect(reminder(page)).toBeHidden()
    const clock = JSON.parse(await readFile(noticePath(dataDir), 'utf8'))
    expect(clock).toMatchObject({ configured: false, shownCount: 1 })
    expect(clock.last).toBeGreaterThanOrEqual(started)
  })
  await session(dataDir, async page => {
    await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeEditable()
    await expect(reminder(page)).toBeHidden()
    expect(await settings(page)).toMatchObject({ backupSetupReminder: true, backupSetupMonths: 'auto' })
  })
})

test('configurar agora abre o painel de backup sem selecionar uma pasta automaticamente', async ({ dataDir }) => {
  await session(dataDir, async page => {
    await reminder(page).getByRole('button', { name: 'Configurar agora' }).click()
    await expect(page.getByRole('dialog', { name: 'Backup da biblioteca' })).toContainText('Backups automáticos desativados')
    await expect(reminder(page)).toBeHidden()
  })
})

test('dispensar o lembrete de configuração preserva o da unidade e permite ajustar ambos nas preferências', async ({ dataDir }) => {
  await session(dataDir, async page => {
    await reminder(page).getByRole('button', { name: 'Não lembrar novamente' }).click()
    await expect(reminder(page)).toBeHidden()
    await expect.poll(() => settings(page)).toMatchObject({ backupSetupReminder: false, backupDriveReminder: true })
  })
  // O intervalo já venceu de novo. Só a preferência deve impedir o aviso.
  await makeDue(dataDir)
  await session(dataDir, async page => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox').fill('lembretes de backup')
    const setup = dialog.getByRole('checkbox', { name: 'Lembrar de configurar o backup' })
    const drive = dialog.getByRole('checkbox', { name: 'Sugerir outra unidade para o backup' })
    const setupMonths = dialog.getByRole('combobox', { name: 'Intervalo do lembrete de configuração' })
    const driveMonths = dialog.getByRole('combobox', { name: 'Intervalo do lembrete de outra unidade' })
    await expect(setup).toBeVisible()
    await expect(reminder(page)).toBeHidden()
    await expect(setup).not.toBeChecked()
    await expect(setupMonths).toBeDisabled()
    await expect(setupMonths).toHaveValue('auto')
    await expect(drive).toBeChecked()
    await expect(driveMonths).toHaveValue('12')
    await setup.check()
    await setupMonths.selectOption('2')
    await driveMonths.selectOption('6')
    await drive.uncheck()
    await expect(driveMonths).toBeDisabled()
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(reminder(page)).toBeHidden()
  })
  await session(dataDir, async page => {
    await expect(reminder(page)).toBeVisible()
    expect(await settings(page)).toMatchObject({
      backupSetupReminder: true, backupSetupMonths: 2, backupDriveReminder: false, backupDriveMonths: 6,
    })
  })
})

test('a recuperação de uma edição interrompida tem prioridade sobre o lembrete vencido', async ({ dataDir }) => {
  const library = await Library.open(dataDir)
  try {
    const id = (await library.preferences()).lastPageId!
    await library.checkpointPage(id, 'Edição pendente', (await library.readPage(id)).revision)
  } finally { await library.close(false) }
  await session(dataDir, async page => {
    const recovery = page.getByRole('dialog', { name: 'Recuperar notas', exact: true })
    await expect(recovery).toContainText('Edição pendente')
    await expect(reminder(page)).toBeHidden()
    await recovery.getByRole('button', { name: 'Depois' }).click()
    await expect(recovery).toBeHidden()
  })
  expect(JSON.parse(await readFile(noticePath(dataDir), 'utf8')).shownCount).toBe(0)
})
