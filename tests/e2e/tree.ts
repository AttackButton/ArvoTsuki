import type { Page } from '@playwright/test'

export function treeRow(page: Page, name: string) {
  return page.getByRole('tree').getByRole('treeitem', { name, exact: true })
}

export async function openTreeNoteInNewTab(page: Page, name: string) {
  await treeRow(page, name).click({ button: 'right' })
  await page.getByRole('button', { name: 'Abrir nota em nova aba', exact: true }).click()
  await page.getByRole('tab', { name, exact: true, selected: true }).waitFor()
}

export function childNames(page: Page, parent: string) {
  return page.evaluate(async (name) => {
    const nodes = await window.desktop.list()
    const parentId = nodes.find((node) => node.name === name)!.id
    return nodes
      .filter((node) => node.parentId === parentId)
      .sort((a, b) => a.position - b.position)
      .map((node) => node.name)
  }, parent)
}

export async function trashViaContextMenu(page: Page, name: string) {
  await treeRow(page, name).click({ button: 'right' })
  await page.getByRole('button', { name: /Enviar para a lixeira/ }).click()
}
