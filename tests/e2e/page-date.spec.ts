import type { Locator, Page } from '@playwright/test'
import { mkdir, readFile, rename, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'
import { headerControls } from './header'

const dateLine = (page: Page) => page.locator('.paper time.page-created-at')
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const activeId = (page: Page) => page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
const snapshot = (page: Page, id: string) => page.evaluate((id) => window.desktop.readPage(id), id)
const fields = ['Dia da semana', 'Dia do mês', 'Mês', 'Ano', 'Hora'] as const
type Field = typeof fields[number]
const zone = 'Pacific/Auckland'

test('o caminho da nota acompanha a hierarquia, a aba ativa e a reabertura da biblioteca', async ({
  page, dataDir, app,
}) => {
  const id = await activeId(page)
  const file = join(dataDir, 'pages', id + '.md')
  const initial = await readFile(file)
  const articlePath = 'Estudos › Direito › Constitucional › Artigo 5º'
  const header = headerControls(page)
  const pathLine = page.locator('.paper .page-library-path')
  await header.button.click()
  await expect(header.path).not.toBeChecked()
  await expect(pathLine).toHaveCount(0)
  await editor(page).getByText('Direitos fundamentais', { exact: true }).click()
  await header.button.click()
  await header.path.click()
  await expect(editor(page)).toBeFocused()
  await expect(pathLine).toHaveText(articlePath)
  await expect(page.locator('.paper time + .page-library-path')).toBeVisible()
  await header.date.uncheck()
  await expect(dateLine(page)).toHaveCount(0)
  await expect(pathLine).toHaveText(articlePath)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const otherId = await activeId(page)
  expect(otherId).not.toBe(id)
  const otherFile = join(dataDir, 'pages', otherId + '.md')
  await expect(pathLine).toHaveText('Projetos › ArcoVerde')
  const otherBytes = await readFile(otherFile)
  await treeRow(page, 'ArcoVerde').press('F2')
  const renameNote = page.getByRole('dialog', { name: 'Renomear' })
  await renameNote.getByLabel('Nome').fill('Planejamento')
  await renameNote.getByRole('button', { name: 'Salvar' }).click()
  await expect(pathLine).toHaveText('Projetos › Planejamento')
  await treeRow(page, 'Projetos').dragTo(treeRow(page, 'Direito'))
  const movedPath = 'Estudos › Direito › Projetos › Planejamento'
  await expect(pathLine).toHaveText(movedPath)
  await editor(page).press('Control+s')
  expect(await readFile(otherFile)).toEqual(otherBytes)
  expect(await readFile(file)).toEqual(initial)

  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    const reopenedHeader = headerControls(win)
    await reopenedHeader.button.click()
    await expect(reopenedHeader.path).toBeChecked()
    await expect(win.locator('.paper .page-library-path')).toHaveText(movedPath)
    await win.getByRole('tab', { name: 'Artigo 5º', exact: true }).click()
    await expect(win.locator('.paper .page-library-path')).toHaveText(articlePath)
    await expect(dateLine(win)).toHaveCount(0)
  } finally {
    await reopened.close()
  }
})

test('Ctrl+S pode gravar a data mesmo se a última preferência visual falhou em disco', async ({ page, dataDir }) => {
  const file = join(dataDir, 'pages', (await activeId(page)) + '.md')
  const dialog = await dateSettings(page)
  await dialog.getByLabel('Incluir a data de criação no arquivo Markdown').check()
  await savePreferences(dialog)
  const config = join(dataDir, 'preferences.json')
  const backup = config + '.backup'
  await rename(config, backup)
  await mkdir(config)
  try {
    const header = headerControls(page)
    await header.button.click()
    await header.date.uncheck()
    await expect(page.getByRole('alert')).toBeVisible()
    expect(await readFile(file, 'utf8')).not.toContain('<!-- notarium:created-at=')
    await editor(page).press('Control+s')
    await expect.poll(() => readFile(file, 'utf8')).toContain('<!-- notarium:created-at=')
  } finally {
    await rmdir(config)
    await rename(backup, config)
  }
})

async function dateSettings(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Formato da data da nota', { exact: true }).click()
  return dialog
}

async function savePreferences(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialog).toHaveCount(0)
}

function localFormat(stamp: string, locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(new Date(stamp))
}

async function useTestTimezone(page: Page) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setTimezoneOverride', { timezoneId: zone })
  await page.reload()
}

test('a data aparece acima do editor e alterná-la preserva a seleção e o Markdown', async ({ page, dataDir }) => {
  await useTestTimezone(page)
  const id = await activeId(page)
  const initial = await snapshot(page, id)
  const file = join(dataDir, 'pages', id + '.md')
  const bytes = await readFile(file)
  const header = headerControls(page)
  const toggle = header.date
  const time = dateLine(page)
  await header.button.click()
  await expect(toggle).toBeChecked()
  await expect(time).toBeVisible()
  await expect(time).toHaveAttribute('datetime', initial.createdAt)
  const day = localFormat(initial.createdAt, 'pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
  await expect(time).toContainText(day[0].toLocaleUpperCase('pt-BR') + day.slice(1))
  await expect(time).toContainText(localFormat(initial.createdAt, 'pt-BR', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }))
  const geometry = await time.evaluate((line) => {
    const content = line.closest('.paper')!.querySelector<HTMLElement>('[contenteditable=true]')!
    return {
      above: line.getBoundingClientRect().bottom <= content.getBoundingClientRect().top,
      smaller: parseFloat(getComputedStyle(line).fontSize) < parseFloat(getComputedStyle(content).fontSize),
      editable: line instanceof HTMLElement && line.isContentEditable,
    }
  })
  expect(geometry).toEqual({ above: true, smaller: true, editable: false })
  const heading = editor(page).getByRole('heading', { name: 'Direitos fundamentais' })
  await heading.click()
  await heading.evaluate((element) => {
    const text = element.firstChild!
    window.getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length)
  })
  const selection = () => page.evaluate(() => window.getSelection()?.toString())
  await expect.poll(selection).toBe('Direitos fundamentais')
  await header.button.click()
  await toggle.click()
  await expect(time).toHaveCount(0)
  await expect(editor(page)).toBeFocused()
  expect(await selection()).toBe('Direitos fundamentais')
  await toggle.press('Space')
  await expect(toggle).toBeFocused()
  await expect(toggle).toBeChecked()
  await expect(time).toBeVisible()
  expect(await snapshot(page, id)).toEqual(initial)
  expect(await readFile(file)).toEqual(bytes)

  await editor(page).focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' revisão da página')
  await page.keyboard.press('Control+s')
  await expect.poll(() => readFile(file, 'utf8')).toContain('revisão da página')
  expect(await readFile(file, 'utf8')).not.toContain(day.slice(1))
  const changed = await snapshot(page, id)
  expect(changed.revision).not.toBe(initial.revision)
  expect(changed.createdAt).toBe(initial.createdAt)
  await page.reload()
  await expect(time).toHaveAttribute('datetime', initial.createdAt)
  await expect(editor(page)).toContainText('revisão da página')
})

test('o formato regional e os componentes escolhidos aparecem na página, inclusive isoladamente', async ({ page }) => {
  await useTestTimezone(page)
  const id = await activeId(page)
  const initial = await snapshot(page, id)
  const time = dateLine(page)
  const options = await dateSettings(page)
  await expect(options.getByLabel('Formato regional')).toHaveValue('pt-BR')
  await options.getByLabel('Formato regional').selectOption('en-US')
  await options.getByRole('combobox', { name: 'Relógio', exact: true }).selectOption('h12')
  await expect(options.getByLabel('Prévia da data da nota')).toContainText('Tuesday, July 30, 2024')
  await savePreferences(options)
  await expect(time).toContainText(localFormat(initial.createdAt, 'en-US', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }))
  const individual: Record<Field, Intl.DateTimeFormatOptions> = {
    'Dia da semana': { weekday: 'long' }, 'Dia do mês': { day: 'numeric' },
    'Mês': { month: 'long' }, 'Ano': { year: 'numeric' },
    'Hora': { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' },
  }
  for (const field of fields) {
    await test.step('Mostrar somente ' + field, async () => {
      const dialog = await dateSettings(page)
      const box = (name: Field) => dialog.getByRole('checkbox', { name, exact: true })
      if (!(await box(field).isChecked())) await box(field).check()
      for (const other of fields) if (other !== field) await box(other).uncheck()
      await expect(box(field)).toBeDisabled()
      await savePreferences(dialog)
      await expect(time).toHaveText(localFormat(initial.createdAt, 'en-US', individual[field]))
    })
  }
  expect(await snapshot(page, id)).toEqual(initial)
})

test('abas usam o instante da própria página e a visibilidade e o formato voltam na próxima sessão', async ({
  page, app, dataDir,
}) => {
  const first = await snapshot(page, await activeId(page))
  const next = await page.evaluate(async () => {
    const api = window.desktop
    const projects = (await api.list()).find((node) => node.name === 'Projetos')!
    const note = await api.create('page', projects.id, 'Outra data')
    return api.readPage(note.id)
  })
  expect(next.createdAt).not.toBe(first.createdAt)
  await page.reload()
  await openTreeNoteInNewTab(page, 'Outra data')
  await expect(dateLine(page)).toHaveAttribute('datetime', next.createdAt)
  const dialog = await dateSettings(page)
  await dialog.getByLabel('Formato regional').selectOption('en-US')
  for (const field of fields) {
    if (field !== 'Mês') await dialog.getByRole('checkbox', { name: field, exact: true }).uncheck()
  }
  await savePreferences(dialog)
  const month = await dateLine(page).innerText()
  const header = headerControls(page)
  await header.button.click()
  await header.date.uncheck()
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(dateLine(page)).toHaveCount(0)
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(editor(win)).toContainText('Direitos fundamentais')
    const reopenedHeader = headerControls(win)
    await reopenedHeader.button.click()
    await expect(reopenedHeader.date).not.toBeChecked()
    await expect(dateLine(win)).toHaveCount(0)
    await reopenedHeader.date.check()
    await expect(dateLine(win)).toHaveAttribute('datetime', first.createdAt)
    await win.getByRole('tab', { name: /Outra data$/ }).click()
    await expect(dateLine(win)).toHaveAttribute('datetime', next.createdAt)
    await expect(dateLine(win)).toHaveText(month)
    await expect(editor(win)).toHaveText('')
  } finally {
    await reopened.close()
  }
})

test('gravar a data no arquivo é opcional, independente da exibição, e preserva linhas escritas à mão', async ({
  page, dataDir,
}) => {
  const id = await activeId(page)
  const file = join(dataDir, 'pages', id + '.md')
  const initial = await readFile(file, 'utf8')
  const markdownOption = 'Incluir a data de criação no arquivo Markdown'
  const dialog = await dateSettings(page)
  await expect(dialog.getByLabel(markdownOption)).not.toBeChecked()
  await dialog.getByLabel('Formato regional').selectOption('en-US')
  for (const field of fields) {
    if (field !== 'Mês') await dialog.getByRole('checkbox', { name: field, exact: true }).uncheck()
  }
  await dialog.getByLabel(markdownOption).check()
  await savePreferences(dialog)
  const month = await dateLine(page).innerText()
  const header = headerControls(page)
  await header.button.click()
  await header.date.uncheck()
  await expect(dateLine(page)).toHaveCount(0)
  await editor(page).press('Control+s')
  const parts = (md: string) => {
    const blank = md.indexOf('\n\n')
    return { firstLine: md.slice(0, blank), body: md.slice(blank + 2) }
  }
  await expect.poll(async () => parts(await readFile(file, 'utf8')).firstLine).toContain('<!-- notarium:created-at=')
  const written = parts(await readFile(file, 'utf8'))
  expect(written.firstLine.split('<!--')[0].trim()).toBe(month)
  expect(written.body).toBe(initial)

  // Even the exact visible date can be legitimate user text on the first line of a note.
  const manualBody = month + '\n\nTexto original\n'
  const newPage = await page.evaluate(async (body) => {
    const api = window.desktop
    const projects = (await api.list()).find((node) => node.name === 'Projetos')!
    return api.create('page', projects.id, 'Data manual', body)
  }, manualBody)
  const otherFile = join(dataDir, 'pages', newPage.id + '.md')
  const generated = parts(await readFile(otherFile, 'utf8'))
  expect(generated.firstLine).toContain('<!-- notarium:created-at=')
  expect(generated.body).toBe(manualBody)
  await page.reload()
  await openTreeNoteInNewTab(page, 'Data manual')
  await expect(dateLine(page)).toHaveCount(0)
  await expect(editor(page).locator('p')).toHaveText([month, 'Texto original'])
  await editor(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' revisado')
  await expect.poll(() => readFile(otherFile, 'utf8')).toContain('Texto original revisado')
  const autosaved = parts(await readFile(otherFile, 'utf8'))
  expect(autosaved.firstLine).toBe(generated.firstLine)
  expect(autosaved.body).toContain(month)

  const settings = await dateSettings(page)
  await settings.getByLabel(markdownOption).uncheck()
  await savePreferences(settings)
  await editor(page).press('Control+s')
  await expect.poll(() => readFile(otherFile, 'utf8')).toBe(autosaved.body)
  await page.reload()
  await expect(editor(page).locator('p')).toHaveText([month, 'Texto original revisado'])
})
