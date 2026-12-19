import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

function calendar(page: Page) {
  const panel = page.getByRole('region', { name: 'Calendário', exact: true })
  return {
    panel,
    toggle: page.getByRole('button', { name: 'Calendário', exact: true }),
    days: panel.locator('button[data-date]'),
    day: (key: string) => panel.locator(`button[data-date="${key}"]`),
    selected: panel.locator('button[data-date][aria-pressed=true]'),
    notes: page.getByRole('group', { name: 'Notas do dia', exact: true }),
  }
}

test('o calendário navega pelo dia bissexto, muda o início da semana e cabe no painel estreito', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2028, 1, 15, 12))
  await page.evaluate(() => window.desktop.setPreferences({ panelWidth: 170 }))
  await page.reload()
  const { panel, toggle, days, day, selected } = calendar(page)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  const trash = page.getByRole('complementary', { name: 'Cadernos' }).getByRole('button', { name: 'Lixeira' })
  const bounds = (await trash.boundingBox())!
  expect((await toggle.boundingBox())!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width - 1)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(selected).toHaveAttribute('data-date', '2028-02-15')
  await expect(days.first()).toHaveAttribute('data-date', '2028-01-31')
  await expect(days.last()).toBeInViewport({ ratio: 1 })
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

  await day('2028-02-29').click()
  await day('2028-02-29').press('ArrowRight')
  await expect(day('2028-03-01')).toBeFocused()
  await page.keyboard.press('PageUp')
  await expect(selected).toHaveAttribute('data-date', '2028-02-01')
  await page.keyboard.press('PageDown')
  await expect(selected).toHaveAttribute('data-date', '2028-03-01')
  await page.keyboard.press('ArrowLeft')
  await expect(selected).toHaveAttribute('data-date', '2028-02-29')
  await panel.getByRole('button', { name: 'Mês anterior' }).click()
  await expect(selected).toHaveAttribute('data-date', /^2028-01-/)
  await panel.getByRole('button', { name: 'Próximo mês' }).click()
  await expect(selected).toHaveAttribute('data-date', /^2028-02-/)
  await panel.getByRole('button', { name: 'Hoje', exact: true }).click()
  await expect(selected).toHaveAttribute('data-date', '2028-02-15')
  await panel.getByRole('button', { name: 'Configurações do calendário' }).click()
  await page.getByRole('checkbox', { name: 'Começar a semana no domingo' }).check()
  await expect(days.first()).toHaveAttribute('data-date', '2028-01-30')
  await page.keyboard.press('Escape')
  await expect(panel).toBeVisible()
  await page.reload()
  await expect(days.first()).toHaveAttribute('data-date', '2028-01-30')
  await selected.press('Escape')
  await expect(panel).toBeHidden()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

test('vincular e desvincular uma nota altera só o calendário e o vínculo permite reabrir a nota', async ({ page }) => {
  const { panel, toggle, day, selected, notes } = calendar(page)
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const original = await page.evaluate(id => window.desktop.readPage(id), id)
  const linked = () => page.evaluate(async id => (await window.desktop.preferences()).calendarDates[id], id)
  await page.clock.setFixedTime(new Date(original.createdAt))
  await page.reload()
  await toggle.click()
  await expect(selected).toHaveAttribute('data-has-notes')
  const today = (await selected.getAttribute('data-date'))!
  const key = today.slice(0, 8) + (today.endsWith('-14') ? '15' : '14')
  await day(key).click()
  await panel.getByRole('button', { name: 'Notas do dia', exact: true }).click()
  await notes.getByRole('button', { name: 'Vincular nota atual' }).click()
  await expect.poll(linked).toBe(key)
  await page.reload()
  await expect(day(key)).toHaveAttribute('data-has-notes')
  await treeRow(page, 'ArcoVerde').click()
  await expect(treeRow(page, 'ArcoVerde')).toHaveAttribute('aria-current', 'page')
  await day(key).click()
  await day(key).press('Enter')
  await notes.getByRole('button', { name: 'Artigo 5º', exact: true }).click()
  await expect(treeRow(page, 'Artigo 5º')).toHaveAttribute('aria-current', 'page')
  expect(await page.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({
    revision: original.revision, createdAt: original.createdAt,
  })
  await panel.getByRole('button', { name: 'Notas do dia', exact: true }).click()
  await notes.getByRole('button', { name: 'Desvincular nota atual' }).click()
  await expect.poll(linked).toBeUndefined()
  await expect(day(key)).not.toHaveAttribute('data-has-notes')
  expect((await page.evaluate(id => window.desktop.readPage(id), id)).revision).toBe(original.revision)
})

test('cria uma nota datada no caderno atual e conserva o vínculo ao desligar o plugin', async ({ page }) => {
  const { panel, toggle, selected } = calendar(page)
  const before = await page.evaluate(async () => window.desktop.list())
  const parent = before.find(item => item.name === 'Constitucional')!
  await toggle.click()
  await panel.getByRole('button', { name: 'Próximo mês' }).click()
  const date = (await selected.getAttribute('data-date'))!
  await panel.getByRole('button', { name: 'Criar nota para esta data' }).click()
  const active = page.getByRole('tree').locator('[aria-current=page]')
  await expect(active).not.toHaveAttribute('data-id', before.find(item => item.name === 'Artigo 5º')!.id)
  const id = (await active.getAttribute('data-id'))!
  const linked = () => page.evaluate(async id => (await window.desktop.preferences()).calendarDates[id], id)
  await expect.poll(linked).toBe(date)
  const after = await page.evaluate(() => window.desktop.list())
  expect(after).toHaveLength(before.length + 1)
  expect(after.find(item => item.id === id)).toMatchObject({ kind: 'page', parentId: parent.id })

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Preferências' })
  await settings.getByRole('searchbox').fill('calendario')
  await settings.getByRole('switch', { name: 'Calendário', exact: true }).uncheck()
  await settings.getByRole('button', { name: 'Salvar' }).click()
  await expect(settings).toBeHidden()
  await expect(toggle).toBeHidden()
  await expect(panel).toBeHidden()
  await page.reload()
  await expect(active).toHaveAttribute('data-id', id)
  await expect(toggle).toBeHidden()
  expect(await linked()).toBe(date)
})

test('salta de ano, volta a um vínculo e filtra os marcadores sem mexer nas notas', async ({ page }) => {
  const { panel, toggle, selected, notes } = calendar(page)
  await toggle.click()
  const controls = (name: string) => panel.getByRole('button', { name, exact: true })
  await expect(selected).toHaveAttribute('data-has-notes')
  const today = (await selected.getAttribute('data-date'))!
  await controls('Escolher mês e ano').click()
  const picker = page.getByRole('group', { name: 'Escolher mês e ano' })
  const year = today.startsWith('2028') ? '2032' : '2028'
  await picker.getByRole('spinbutton', { name: 'Ano' }).fill(year)
  await picker.getByRole('button', { name: 'Fev', exact: true }).click()
  const leapDay = year + '-02-29'
  if (await selected.getAttribute('data-date') !== leapDay) await calendar(page).day(leapDay).click()
  await controls('Notas do dia').click()
  await notes.getByRole('button', { name: 'Vincular nota atual' }).click()
  await expect(selected).toHaveAttribute('data-has-notes')
  await controls('Hoje').click()
  await expect(selected).toHaveAttribute('data-date', today)
  await controls('Configurações do calendário').click()
  await page.getByRole('checkbox', { name: 'Incluir notas por data de criação' }).uncheck()
  await expect(selected).not.toHaveAttribute('data-has-notes')
  await page.keyboard.press('Escape')
  await controls('Notas do dia').click()
  await notes.getByRole('button', { name: /Ir ao vínculo/ }).click()
  await expect(selected).toHaveAttribute('data-date', leapDay)
  await expect(selected).toHaveAttribute('data-has-notes')
  await controls('Configurações do calendário').click()
  await page.getByRole('checkbox', { name: 'Marcar dias com notas' }).uncheck()
  await page.keyboard.press('Escape')
  await expect(selected).not.toHaveAttribute('data-has-notes')
  await expect(controls('Notas do dia')).toContainText('1 nota')
})
