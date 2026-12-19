import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const source = 'https://example.org/leitura'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const lines = Array.from({ length: 45 }, (_, i) => 'Parágrafo de leitura ' + i).join('\n\n')

async function seed(page: Page, first: string, second?: string) {
  await page.evaluate(async ({ first, second }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, first, (await api.readPage(id)).revision)
    if (second) {
      const other = (await api.list()).find(item => item.name === 'ArcoVerde' && item.kind === 'page')!
      await api.savePage(other.id, second, (await api.readPage(other.id)).revision)
    }
    await api.setPreferences({ pageZoom: 120 })
  }, { first, second })
  await page.reload()
}

async function openPanel(page: Page) {
  await editor(page).getByRole('button', { name: /, Consultar$/ }).click()
  return page.getByRole('dialog', { name: 'Consultar', exact: true })
}

async function expectNearTop(target: Locator) {
  await expect.poll(() => target.evaluate(el => {
    const text = el.closest<HTMLElement>('.tiptap')!
    const area = text.closest('.paper-scroll')!
    const lineHeight = parseFloat(getComputedStyle(text).lineHeight) * text.currentCSSZoom
    const gap = (el.getClientRects()[0].top - area.getBoundingClientRect().top) / lineHeight
    return gap > .85 && gap < 2.15
  })).toBe(true)
}

test('clicar em Nota atual fecha as citações e conserva o ponto de leitura e a seleção', async ({ page }) => {
  await seed(page, ['**Selecionado**', lines, '[Consultar](' + source + ')', '# Referências', lines,
    '[Ver trecho](' + source + ')', '# Continuação', lines].join('\n\n'))
  const text = editor(page)
  const target = text.getByRole('link', { name: 'Ver trecho', exact: true })
  await text.getByRole('button', { name: 'Recolher seção: Referências' }).click()
  await expect(target).toBeHidden()
  const selected = text.getByText('Selecionado', { exact: true })
  await selected.dblclick()
  const selection = () => page.evaluate(() => getSelection()?.toString())
  const scroll = () => page.locator('.paper-scroll').evaluate(area => area.scrollTop)
  await expect.poll(selection).toBe('Selecionado')
  await text.getByRole('button', { name: /, Consultar$/ }).scrollIntoViewIfNeeded()
  await expect(selected).not.toBeInViewport()
  const before = await scroll()
  expect(before).toBeGreaterThan(0)

  const panel = await openPanel(page)
  await panel.getByRole('button', { name: 'Quem cita este destino (2)' }).click()
  const occurrence = panel.locator('.link-result').filter({ hasText: 'Ver trecho' })
  await occurrence.getByText('Nota atual', { exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(target).toBeHidden()
  await expect.poll(scroll).toBe(before)
  await expect(selected).not.toBeInViewport()
  await expect.poll(selection).toBe('Selecionado')
})

test('Todos os links abre a seção na própria nota e posiciona a ocorrência até o limite de rolagem', async ({ page }) => {
  await seed(page, ['[Consultar](' + source + ')', '# Referências', lines, '[Ver trecho](' + source + ')',
    lines, '[Última linha](https://example.org/fim)'].join('\n\n'))
  const text = editor(page)
  const target = text.getByRole('link', { name: 'Ver trecho', exact: true })
  await text.getByRole('button', { name: 'Recolher seção: Referências' }).click()
  await expect(target).toBeHidden()
  const panel = await openPanel(page)
  await panel.locator('.link-result').getByText('Ver trecho', { exact: true }).click()
  await expectNearTop(target)
  await expect(text).toBeFocused()
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('Ver trecho')

  await openPanel(page)
  await panel.locator('.link-result').getByText('Última linha', { exact: true }).click()
  await expect(text.getByRole('link', { name: 'Última linha' })).toBeInViewport()
  await expect.poll(() => text.evaluate(el => {
    const area = el.closest('.paper-scroll')!
    return area.scrollHeight - area.clientHeight - area.scrollTop
  })).toBeLessThanOrEqual(1)
})

test('visitar o cartão de vídeo de outra nota posiciona o início do cartão abaixo das abas', async ({ page }) => {
  const video = 'dQw4w9WgXcQ'
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const card = '[![Vídeo de referência](https://i.ytimg.com/vi/' + video + '/hqdefault.jpg)](https://www.youtube.com/watch?v=' + video + ')'
  await seed(page, '[Consultar](' + source + ')', [lines, card, lines].join('\n\n'))
  const panel = await openPanel(page)
  await panel.locator('.link-result').getByText('Vídeo de referência', { exact: true }).click()
  const selected = editor(page).locator('figure.youtube-card.ProseMirror-selectednode')
  await expectNearTop(selected)
  await expect(editor(page)).toBeFocused()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(selected.locator('iframe')).toHaveCount(0)
})
