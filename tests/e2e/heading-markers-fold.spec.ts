import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function heading(page: Page, text: string) {
  await editor(page).getByText(text, { exact: true }).click()
  await page.getByRole('button', { name: 'Estilo do parágrafo' }).click()
  await page.getByRole('group', { name: 'Opções de formatação' })
    .getByRole('button', { name: 'Título 2', exact: true }).click()
}

for (const [prefix, list, marker, nextMarker] of [
  ['1. ', 'ol', '1.', '2.'],
  ['a. ', 'ol', 'a.', 'b.'],
  ['- ', 'ul', '•', '•'],
]) {
  test(`Título 2 com ${marker} conserva o marcador e recolhe até o próximo título ao reabrir`, async ({ page, app, dataDir }) => {
    await page.evaluate(async () => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.savePage(id, 'Plano\n\nTexto fora da lista', (await api.readPage(id)).revision)
    })
    await page.reload()
    const body = editor(page)
    await body.getByText('Plano', { exact: true }).click()
    await page.keyboard.press('Home')
    await page.keyboard.type(prefix)
    await expect(body.locator(`:scope > ${list} > li`)).toHaveAttribute('data-list-marker', marker)
    await page.keyboard.press('End')
    for (const text of ['Detalhe', 'Entrega']) {
      await page.keyboard.press('Enter')
      await page.keyboard.insertText(text)
    }
    await body.getByText('Detalhe', { exact: true }).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Tab')
    await heading(page, 'Plano')
    await body.getByRole('button', { name: 'Recolher seção: Plano', exact: true }).click()
    await expect(body.getByText('Entrega', { exact: true })).toBeHidden()
    await expect(body.getByText('Texto fora da lista', { exact: true })).toBeHidden()
    await body.getByRole('button', { name: 'Expandir seção: Plano', exact: true }).click()
    await heading(page, 'Entrega')

    async function check(current: Page, closed: boolean) {
      const note = editor(current)
      const items = note.locator(`:scope > ${list} > li`)
      await expect(items.locator(':scope > h2:visible')).toHaveText(['Plano', 'Entrega'])
      await expect(items.first()).toHaveAttribute('data-list-marker', marker)
      await expect(items.last()).toHaveAttribute('data-list-marker', nextMarker)
      const child = items.first().locator(`:scope > ${list} > li > p`)
      await expect(child).toHaveText('Detalhe')
      await expect(child).toBeVisible({ visible: !closed })
      await expect(note.locator(':scope > p:visible')).toHaveText(['Texto fora da lista'])
      await expect(note.locator('.heading-fold-toggle')).toHaveCount(2)
      await expect(note.getByRole('button', { name: 'Recolher seção: Entrega' })).toBeVisible()
      const name = closed ? 'Expandir seção: Plano' : 'Recolher seção: Plano'
      const arrow = note.getByRole('button', { name, exact: true })
      await expect(arrow).toHaveAttribute('aria-expanded', String(!closed))
      return arrow
    }

    const collapse = await check(page, false)
    await collapse.click()
    await check(page, true)
    await closeTestApp(app)
    const reopened = await launch(dataDir)
    try {
      const next = await reopened.firstWindow()
      const expand = await check(next, true)
      await expand.click()
      await check(next, false)
    } finally { await closeTestApp(reopened) }
  })
}
