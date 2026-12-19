import { displayName } from '../../src/shared/branding'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const button = (scope: Locator | Page, name: string) => scope.getByRole('button', { name, exact: true })

async function newFile(page: Page, name: string) {
  await button(page, 'Adicionar propriedade').click()
  const form = page.getByRole('dialog', { name: 'Adicionar propriedade' })
  await form.getByLabel('Nome da propriedade', { exact: true }).fill(name)
  await form.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('file')
  return form
}

test('o campo Arquivo abre e mostra o projeto vinculado ou copiado após reabrir a nota', async ({ app, page, dataDir }) => {
  const calls = await app.evaluateHandle(({ shell, dialog }) => {
    const log = { prompts: 0, opened: [] as string[], shown: [] as string[] }
    dialog.showMessageBox = async () => ({ response: log.prompts++ === 0 ? 0 : 2, checkboxChecked: false })
    shell.openPath = async path => { log.opened.push(path); return '' }
    shell.showItemInFolder = path => { log.shown.push(path) }
    return log
  })
  await page.evaluate(() => window.desktop.setPreferences({ showOpenMediaInDefaultApp: false }))
  const original = join(dataDir, 'Fase 1.ldtk')
  await writeFile(original, JSON.stringify({ levels: [] }))
  const linked = await newFile(page, 'Mapa')
  const picker = linked.locator('input[type=file]')
  expect(await picker.getAttribute('accept')).toBeNull()
  await picker.setInputFiles(original)
  await expect(linked.getByLabel('Legenda')).toHaveValue('Fase 1.ldtk')
  // Cancelling a replacement must keep the previous choice and caption.
  await linked.getByLabel('Legenda').fill('Primeira fase')
  await picker.setInputFiles(original)
  await expect.poll(() => calls.evaluate(log => log.prompts)).toBe(2)
  await expect(button(linked, 'Salvar')).toBeEnabled()
  await expect(linked.getByLabel('Legenda')).toHaveValue('Primeira fase')
  await expect(linked.getByRole('alert')).toHaveCount(0)
  await button(linked, 'Salvar').click()
  await expect(linked).toBeHidden()

  const local = await newFile(page, 'Personagem')
  await expect(local.getByLabel('Reutilizar anexo')).toContainText('Primeira fase')
  await local.locator('.material-drop').evaluate(element => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([new Uint8Array(128)], 'Herói.ase'))
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await expect(local.getByLabel('Legenda')).toHaveValue('Herói.ase')
  await button(local, 'Salvar').click()
  await expect(local).toBeHidden()
  await page.reload()
  const sources = await page.evaluate(async () => {
    const api = window.desktop
    const fields = (await api.headers()).pages[(await api.preferences()).lastPageId!].fields
    return fields.flatMap(field => field.kind === 'file' ? [field.value] : [])
  })
  expect(sources).toEqual([expect.stringMatching(/^folio-local:\/\/project\/[\da-f-]+\.ldtk$/),
    expect.stringMatching(/^\.\.\/assets\/[\da-f-]+\.ase$/)])
  const copy = join(dataDir, 'assets', basename(sources[1]))
  const map = button(page, 'Abrir Mapa')
  const sprite = button(page, 'Abrir Personagem')
  await expect(map).toContainText('Vínculo externo')
  await expect(sprite).toContainText('Cópia no ' + displayName)
  const menu = page.getByRole('group', { name: 'Opções da propriedade', exact: true })
  for (const item of [map, sprite]) {
    await item.click()
    await item.click({ button: 'right' })
    await expect(button(menu, 'Abrir no aplicativo padrão')).toBeVisible()
    await expect(button(menu, 'Abrir no leitor lateral')).toHaveCount(0)
    await button(menu, 'Mostrar na pasta').click()
  }
  await expect.poll(() => calls.jsonValue()).toEqual({ prompts: 2, opened: [original, copy], shown: [original, copy] })
  await expect(page.getByRole('complementary', { name: 'Leitor lateral' })).toHaveCount(0)
})
