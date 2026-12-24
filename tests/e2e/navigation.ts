import type { Page } from '@playwright/test'

export async function openSourceAction(page: Page) {
  await page.getByRole('button', { name: 'Abas recentemente acessadas', exact: true }).click()
  return page.getByRole('menuitem', { name: 'Voltar ao trecho de origem', exact: true })
}

export async function returnToSource(page: Page) {
  const action = await openSourceAction(page)
  await action.click()
}
