import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab } from './tree'

const menu = (page: Page) => page.getByRole('button', { name: 'Menu de abas', exact: true })
const counter = (page: Page) => menu(page).locator('.tab-count')

async function openPreferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').fill('contador de abas')
  return { dialog, select: dialog.getByLabel('Contador de abas abertas') }
}

async function setMode(page: Page, mode: string) {
  const { dialog, select } = await openPreferences(page)
  await select.selectOption(mode)
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.mouse.move(1, 1)
}

test('o submenu de contagem e as preferências compartilham o mesmo modo após recarregar', async ({ page }) => {
  const name = 'Mostrar quantidade de abas'
  const opener = page.getByRole('menuitem', { name, exact: true })
  const submenu = page.getByRole('menu', { name, exact: true })
  const option = (label: string) => submenu.getByRole('menuitemradio', { name: label, exact: true })
  await menu(page).press('ArrowDown')
  await opener.press('ArrowRight')
  await expect(submenu.getByRole('menuitemradio')).toHaveCount(4)
  await expect(option('Automático')).toBeChecked()
  await expect(option('Automático')).toBeFocused()
  await page.keyboard.press('End')
  await expect(option('Oculto')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(opener).toBeHidden()
  await expect(counter(page)).toBeHidden()
  await expect(menu(page)).toHaveAttribute('title', 'Menu de abas')

  await page.reload()
  const { dialog, select } = await openPreferences(page)
  await expect(select).toHaveValue('hidden')
  await select.selectOption('always')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(counter(page)).toBeVisible()
  await expect(menu(page)).toHaveAttribute('title', 'Menu de abas · 1 aba aberta')

  await page.getByRole('tab').click({ button: 'right' })
  await opener.hover()
  await expect(option('Sempre visível')).toBeChecked()
  await expect(option('Sempre visível')).toBeFocused()
  await expect(submenu.getByRole('menuitemradio', { checked: true })).toHaveCount(1)
  await option('Temporário').click()
  await expect(opener).toBeHidden()

  await openPreferences(page)
  await expect(select).toHaveValue('temporary')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
})

test('o contador automático aparece no hover e pelo teclado sem deslocar a faixa nem alterar a dica da aba', async ({ page }) => {
  const tab = page.getByRole('tab')
  const bar = page.getByRole('tablist')
  const count = counter(page)
  await expect(menu(page)).toHaveAttribute('title', 'Menu de abas · 1 aba aberta')
  await expect(count).toBeHidden()
  const initial = await bar.boundingBox()
  await tab.hover()
  await expect(tab).toHaveAttribute('title', 'Estudos › Direito › Constitucional › Artigo 5º')
  await expect(count).toBeVisible()
  await expect(count).toHaveText('1')
  expect(await bar.boundingBox()).toEqual(initial)
  await page.mouse.move(1, 1)
  await expect(count).toBeHidden()
  await tab.press('Home')
  await expect(tab).toBeFocused()
  await expect(count).toBeVisible()
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).focus()
  await expect(count).toBeHidden()
  await menu(page).hover()
  await expect(count).toBeVisible()
  await count.click()
  await expect(page.getByRole('menuitem', { name: 'Abas abertas', exact: true })).toContainText('1')
})

test('o contador aparece e desaparece gradualmente e respeita a preferência de movimento reduzido', async ({ page }) => {
  const count = counter(page)
  const tab = page.getByRole('tab')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await count.evaluate(element => {
    element.addEventListener('transitionend', event => {
      if (event instanceof TransitionEvent && event.propertyName === 'opacity')
        element.dataset.lastOpacity = getComputedStyle(element).opacity
    })
  })
  await tab.hover()
  await expect(count).toHaveAttribute('data-last-opacity', '1')
  await page.mouse.move(1, 1)
  await expect(count).toHaveAttribute('data-last-opacity', '0')
  await expect(count).toBeHidden()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tab.hover()
  await expect(count).toHaveCSS('transition-duration', '0s')
  await expect(count).toHaveCSS('opacity', '1')
  await page.mouse.move(1, 1)
  await expect(count).toBeHidden()
})

test('o contador automático acompanha o espaço disponível mesmo com o ponteiro fora da faixa', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const ids = []
    for (let n = 1; n <= 5; n++) ids.push((await api.create('page', null, 'Capítulo ' + n)).id)
    await api.setPreferences({ openPageIds: ids, lastPageId: ids[0] })
  })
  await page.mouse.move(1, 1)
  await page.reload()
  const count = counter(page)
  await expect(menu(page)).toHaveAttribute('title', 'Menu de abas · 5 abas abertas')
  for (const width of [740, 1240, 740]) {
    await page.setViewportSize({ width, height: 640 })
    const overflow = width === 740
    await expect(page.locator('.tab-scrollbar')).toBeVisible({ visible: overflow })
    await expect(count).toBeVisible({ visible: overflow })
    if (overflow) await expect(count).toHaveText('5')
  }
})

test('o temporário renova a contagem ao abrir ou fechar uma aba e o hover continua disponível', async ({ page }) => {
  await setMode(page, 'temporary')
  await page.clock.install()
  const count = counter(page)
  await expect(count).toBeHidden()
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(count).toHaveText('2')
  await expect(count).toBeVisible()
  await page.clock.fastForward(1200)
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Control+w')
  await expect(count).toHaveText('1')
  await page.clock.fastForward(1100)
  await expect(count).toBeVisible()
  await page.clock.fastForward(1300)
  await expect(count).toBeHidden()
  await page.getByRole('tab').hover()
  await expect(count).toBeVisible()
})

test('a exibição permanente persiste ao reiniciar e o modo oculto dispensa a contagem nas dicas e na faixa', async ({ page, app, dataDir }) => {
  const bar = page.getByRole('tablist')
  const initial = await bar.boundingBox()
  await setMode(page, 'always')
  await expect(counter(page)).toBeVisible()
  expect(await bar.boundingBox()).toEqual(initial)
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(counter(win)).toBeVisible()
    await expect(counter(win)).toHaveText('1')
    await win.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Control+w')
    await expect(counter(win)).toBeVisible()
    await expect(counter(win)).toHaveText('0')
    await expect(menu(win)).toHaveAttribute('title', 'Menu de abas · 0 abas abertas')
    await win.keyboard.press('Control+Shift+t')
    await expect(counter(win)).toHaveText('1')
    await setMode(win, 'hidden')
    await openTreeNoteInNewTab(win, 'ArcoVerde')
    const tab = win.getByRole('tab', { name: 'ArcoVerde', exact: true })
    await tab.hover()
    await expect(tab).toHaveAttribute('title', 'Projetos › ArcoVerde')
    await expect(menu(win)).toHaveAttribute('title', 'Menu de abas')
    await expect(counter(win)).toBeHidden()
  } finally {
    await reopened.close()
  }
})
