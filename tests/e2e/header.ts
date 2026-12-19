import type { Page } from '@playwright/test'

export function headerControls(page: Page) {
  const menu = page.getByRole('group', { name: 'Cabeçalho', exact: true })
  return {
    button: page.getByRole('toolbar', { name: 'Formatação' }).getByRole('button', { name: 'Cabeçalho', exact: true }),
    name: menu.getByRole('checkbox', { name: 'Mostrar nome da nota', exact: true }),
    date: menu.getByRole('checkbox', { name: 'Mostrar data de criação', exact: true }),
    path: menu.getByRole('checkbox', { name: 'Mostrar caminho da nota', exact: true }),
    tags: menu.getByRole('checkbox', { name: 'Mostrar tags da nota', exact: true }),
  }
}
