import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import identity from '../../config/identity.json' with { type: 'json' }
import { closeTestApp, expect, launch, test } from './electronFixture'
import { treeRow } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const protocols = [
  { label: 'Atual', scheme: identity.protocol },
  { label: 'Anterior', scheme: 'arvotsuki' },
  { label: 'Original', scheme: 'notarium' },
]
const targetName = 'Referência de estudo'

test('Ctrl+K preserva os três protocolos da mesma nota e cada retorno à origem após reiniciar', async ({ app, page, dataDir }) => {
  const { source, target } = await page.evaluate(async ({ name, text }) => {
    const api = window.desktop
    const target = await api.create('page', null, name, 'Conteúdo do destino')
    const source = await api.create('page', null, 'Roteiro', text)
    await api.setPreferences({ lastPageId: source.id, openPageIds: [source.id, target.id] })
    return { source: source.id, target: target.id }
  }, { name: targetName, text: [...protocols.map(p => p.label), 'Fim'].join('\n\n') })
  await page.reload()
  const links = protocols.map(({ label, scheme }) => ({ label, href: scheme + '://note/' + target }))
  const markdown = () => readFile(join(dataDir, 'pages', source + '.md'), 'utf8')

  async function copyLink(app: ElectronApplication, page: Page) {
    await treeRow(page, targetName).click({ button: 'right' })
    await page.getByRole('button', { name: 'Copiar link da nota', exact: true }).click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(links[0].href)
  }

  async function roundTrips(page: Page) {
    const area = editor(page)
    await expect(area.getByRole('link')).toHaveCount(links.length)
    for (const { label, href } of links) {
      const link = area.getByRole('link', { name: label, exact: true })
      await expect(link).toHaveAttribute('href', href)
      await link.click({ modifiers: ['Control'] })
      await expect(area).toHaveText('Conteúdo do destino')
      await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
      await expect(link).toBeInViewport()
      await expect.poll(() => page.evaluate(() =>
        getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent)).toBe(label)
    }
  }

  await copyLink(app, page)
  const area = editor(page)
  for (const [i, { label, href }] of links.entries()) {
    await area.getByText(label, { exact: true }).dblclick()
    await area.press('Control+k')
    const dialog = page.getByRole('dialog', { name: 'Inserir link' })
    const address = dialog.getByLabel('Endereço')
    if (i === 0) await address.press('Control+v')
    else await address.fill(href)
    await expect(address).toHaveValue(href)
    await dialog.getByRole('button', { name: 'Inserir', exact: true }).click()
    await expect(area.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', href)
  }
  await roundTrips(page)
  await area.press('Control+End')
  await page.keyboard.insertText(' revisado')
  await area.press('Control+s')
  await expect.poll(markdown).toContain('Fim revisado')
  const saved = await markdown()
  for (const { label, href } of links) expect(saved).toContain('[' + label + '](' + href + ')')
  await closeTestApp(app)

  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(editor(next)).toContainText('Fim revisado')
    await copyLink(reopened, next)
    await roundTrips(next)
  } finally { await closeTestApp(reopened) }
  expect(await markdown()).toBe(saved)
})
