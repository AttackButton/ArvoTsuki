import { mediaPath } from '../synthetic/paths'
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { pdfHref } from '../../src/shared/pdf-link'
import { closeTestApp, expect, launch, test } from './electronFixture'
import { currentPdfPage } from './pdf'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const card = (page: Page) => editor(page).locator('figure.pdf-card').filter({ hasText: 'Revisão.pdf' })
const citation = (page: Page) => editor(page).locator('a[data-library-link="pdf"]')
const broken = (page: Page) => citation(page).locator('.pdf-citation[data-link-state=unavailable]')
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
// Two quick visits to the same editor can turn into a double click at the same point.
const nearStart = { position: { x: 10, y: 10 } }

async function prepare(page: Page) {
  const state = await page.evaluate(async path => {
    const api = window.desktop
    const { src } = await api.importMedia(path)
    const original = { src, name: 'Aula.pdf' }
    const file = (await api.attachmentDocument(original)).id
    const copy = await api.attachmentDocument(original, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const ref = { src, name: copy.name, documentId: copy.id }
    const mark = crypto.randomUUID()
    await api.attachmentDocument(ref, {
      type: 'editMarks', before: [], after: [
        { id: mark, page: 2, label: 'Trecho', kind: 'highlight', color: '#ffe596', boxes: [[.1, .25, .3, .1]] },
      ],
    })
    const figure = '<figure data-notarium="document" data-document-id="' + copy.id + '"><a href="' + src + '">Revisão.pdf</a></figure>'
    const source = await api.create('page', null, 'Leitura', ['Antes', figure, 'Depois'].join('\n\n'))
    const target = await api.create('page', null, 'Destino', 'Outro texto')
    return { origin: source.id, target: target.id, reading: copy.id, mark, file, ref }
  }, mediaPath('duas-paginas.pdf'))
  const href = pdfHref({ ...state, occurrence: randomUUID(), format: 'panel', color: 'none', page: 2 })
  const summary = await page.evaluate(async ({ origin, target, ref, href }) => {
    const api = window.desktop
    // The original shares the bytes but cannot stand in for the independent reading.
    const original = '<figure data-notarium="document"><a href="' + ref.src + '">Aula.pdf</a></figure>'
    const summary = await api.create('page', null, 'Resumo', '[Trecho](' + href + ')\n\n' + original)
    const other = await api.create('page', null, 'Anexos', 'Outra leitura')
    await api.setPreferences({ pdfExpand: false, lastPageId: origin, openPageIds: [origin, summary.id, target, other.id] })
    return summary.id
  }, { ...state, href })
  await page.reload()
  await expect(card(page)).toBeVisible()
  return { ...state, summary }
}

async function activate(page: Page, name: string) {
  const target = tab(page, name)
  await target.click()
  await expect(target).toHaveAttribute('aria-selected', 'true')
}

async function cut(page: Page, via: 'keyboard' | 'menu' = 'keyboard') {
  await card(page).locator('figcaption strong').click()
  if (via === 'menu') {
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await page.getByRole('group', { name: 'Editar' }).getByRole('button', { name: 'Recortar', exact: true }).click()
  } else await page.keyboard.press('Control+x')
  await expect(card(page)).toHaveCount(0)
}

async function pasteAtEnd(page: Page) {
  await editor(page).press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(card(page)).toBeVisible()
}

async function unavailable(page: Page, { note = 'Resumo', message = 'Esta leitura de PDF não está em nenhuma nota ativa.' } = {}) {
  await citation(page).click(nearStart)
  await expect(page.getByRole('alert')).toContainText(message)
  await expect(tab(page, note)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('dialog.pdf-reference')).toHaveCount(0)
  await expect(editor(page).locator('.document-preview')).toBeHidden()
  await page.getByRole('button', { name: 'Fechar aviso' }).click()
}

async function expectReading(page: Page, destination: string) {
  await expect(tab(page, destination)).toHaveAttribute('aria-selected', 'true')
  const current = currentPdfPage(card(page))
  await expect(current).toHaveAttribute('data-page', '2')
  await expect(current.locator('.pdf-highlight.pdf-pulse')).toBeInViewport()
  await expect(page.locator('dialog.pdf-reference')).toHaveCount(0)
}

async function follow(page: Page, destination: string) {
  await citation(page).click()
  await expectReading(page, destination)
}

test('recortar desativa a citação até desfazer ou colar na mesma nota', async ({ page }) => {
  await prepare(page)
  await cut(page)
  await activate(page, 'Resumo')
  await expect(broken(page)).toBeVisible()
  await unavailable(page)
  await activate(page, 'Leitura')
  await expect(editor(page).getByText('Depois', { exact: true })).toBeVisible()
  await editor(page).press('Control+z')
  await expect(card(page)).toBeVisible()
  await activate(page, 'Resumo')
  await expect(citation(page)).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
  await follow(page, 'Leitura')
  await cut(page, 'menu')
  await pasteAtEnd(page)
  await activate(page, 'Resumo')
  await citation(page).click(nearStart)
  await expectReading(page, 'Leitura')
})

test('uma seleção citada na própria nota acompanha o recorte e o desfazer sem trocar de aba', async ({ page }) => {
  const source = await prepare(page)
  const mark = randomUUID()
  const href = pdfHref({ ...source, mark, occurrence: randomUUID(), format: 'text', color: 'none', page: 2 })
  await page.evaluate(async ({ origin, ref, mark, href }) => {
    const api = window.desktop
    await api.attachmentDocument(ref, { type: 'editMarks', before: [], after: [
      { id: mark, page: 2, label: 'Seleção', kind: 'quote', boxes: [[.1, .48, .3, .1]] },
    ] })
    const saved = await api.readPage(origin)
    await api.savePage(origin, saved.markdown + '\n\n[Seleção](' + href + ')', saved.revision)
  }, { ...source, mark, href })
  await page.reload()
  const preview = page.locator('.pdf-citation-preview')
  await citation(page).hover()
  await expect(preview).toContainText('Seleção')
  await cut(page)
  await unavailable(page, { note: 'Leitura' })
  await expect(broken(page)).toBeVisible()
  await editor(page).press('Control+z')
  await expect(card(page)).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
  await editor(page).press('Control+y')
  await expect(card(page)).toHaveCount(0)
  await expect(broken(page)).toBeVisible()
  await citation(page).hover()
  // The hover timer starts after 300 ms. Give a stale preview a chance to appear.
  await page.waitForTimeout(550)
  await expect(preview).toHaveCount(0)
  await editor(page).press('Control+z')
  await expect(card(page)).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
  await follow(page, 'Leitura')
  await expect(card(page).locator('.pdf-pulse')).toHaveAttribute('data-pdf-mark', mark)
})

test('prefere a origem entre várias cópias da mesma leitura e pede o destino quando ela sai', async ({ page }) => {
  await prepare(page)
  await card(page).locator('figcaption strong').click()
  await page.keyboard.press('Control+c')
  for (const name of ['Destino', 'Anexos']) {
    await activate(page, name)
    await pasteAtEnd(page)
  }
  await activate(page, 'Resumo')
  await follow(page, 'Leitura')
  await cut(page)
  await activate(page, 'Resumo')
  await citation(page).click(nearStart)
  const picker = page.locator('dialog.pdf-destinations')
  await expect(picker.getByRole('button', { name: /Destino/ })).toBeVisible()
  await expect(picker.getByRole('button', { name: /Resumo|Leitura/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(tab(page, 'Resumo')).toHaveAttribute('aria-selected', 'true')
  await citation(page).click()
  await picker.getByRole('button', { name: /Anexos/ }).click()
  await expect(picker).toBeHidden()
  await expectReading(page, 'Anexos')
})

test('a citação acompanha a leitura colada em outra nota e reencontra o destaque após reiniciar', async ({ app, page, dataDir }) => {
  await prepare(page)
  await cut(page)
  await activate(page, 'Destino')
  await pasteAtEnd(page)
  await activate(page, 'Resumo')
  await follow(page, 'Destino')
  await activate(page, 'Resumo')
  await expect(citation(page)).toBeVisible()
  await closeTestApp(app)
  const restarted = await launch(dataDir)
  try {
    await follow(await restarted.firstWindow(), 'Destino')
  } finally {
    await closeTestApp(restarted)
  }
})

for (const action of ['recortar sem colar', 'excluir o cartão']) {
  test(action + ' conserva a citação sem abrir o arquivo avulso, mesmo após reiniciar', async ({ app, page, dataDir }) => {
    await prepare(page)
    if (action === 'recortar sem colar') await cut(page)
    else {
      await card(page).locator('figcaption strong').click()
      await page.keyboard.press('Delete')
      await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click()
      await expect(card(page)).toHaveCount(0)
    }
    await activate(page, 'Resumo')
    await unavailable(page)
    await closeTestApp(app)
    const restarted = await launch(dataDir)
    try {
      const after = await restarted.firstWindow()
      await expect(broken(after)).toBeVisible()
      await unavailable(after)
    } finally {
      await closeTestApp(restarted)
    }
  })
}

test('a citação ignora a origem na Lixeira e volta a funcionar após restaurar', async ({ page }) => {
  const { origin } = await prepare(page)
  await activate(page, 'Resumo')
  await page.evaluate(id => window.desktop.remove(id), origin)
  await page.reload()
  await unavailable(page)
  await page.evaluate(id => window.desktop.restore(id, null), origin)
  await page.reload()
  await follow(page, 'Leitura')
})

test('remover o destaque impede o salto para a página antiga da leitura', async ({ page }) => {
  const { ref, mark } = await prepare(page)
  await activate(page, 'Resumo')
  await page.evaluate(({ ref, mark }) => window.desktop.attachmentDocument(ref,
    { type: 'removeMark', id: mark, expectedComment: '' }), { ref, mark })
  await unavailable(page, { message: 'Esta marcação não existe mais no PDF.' })
})

test('a citação reencontra a leitura na propriedade de outra nota após remover o cartão', async ({ page }) => {
  const { target, ref } = await prepare(page)
  await cut(page)
  await activate(page, 'Resumo')
  await expect(citation(page)).toBeVisible()
  await page.evaluate(async ({ target, ref }) => {
    const api = window.desktop
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: target, layout: {
      fields: [{ kind: 'name' }, { kind: 'file', name: 'Material', value: ref.src, title: ref.name, documentId: ref.documentId }],
    } })
  }, { target, ref })
  await page.reload()
  await citation(page).click()
  const reader = page.locator('dialog.pdf-reference')
  await expect(currentPdfPage(reader).locator('.pdf-highlight.pdf-pulse')).toBeInViewport()
  const close = reader.getByRole('button', { name: 'Fechar · Revisão.pdf', exact: true })
  await expect(close).toBeInViewport()
  await close.click()
  await expect(reader).toHaveCount(0)
  await expect(tab(page, 'Destino')).toHaveAttribute('aria-selected', 'true')
})

async function showLinks(page: Page) {
  await card(page).getByRole('button', { name: 'Opções do PDF' }).click()
  await card(page).locator('.pdf-card-menu').getByRole('button', { name: 'Quem cita' }).click()
}

for (const action of ['apagar a citação', 'enviar a nota para a Lixeira']) {
  test('Quem cita mantém o PDF em foco ao ' + action + ' com o painel aberto', async ({ page }) => {
    const { summary } = await prepare(page)
    await showLinks(page)
    const jump = card(page).locator('.pdf-citing .pdf-jump')
    await expect(jump).toHaveText('Resumo')
    if (action === 'apagar a citação') await page.evaluate(async id => {
      const api = window.desktop
      await api.savePage(id, 'Sem citação', (await api.readPage(id)).revision)
    }, summary)
    else await page.evaluate(id => window.desktop.remove(id), summary)
    await jump.click()
    await expect(page.getByRole('alert')).toContainText('Esta ocorrência foi alterada.')
    await expect(jump).toHaveCount(0)
    await expect(tab(page, 'Leitura')).toHaveAttribute('aria-selected', 'true')
    await expect(card(page).locator('.document-preview')).toBeVisible()
  })
}

test('Quem cita localiza a referência após mover o PDF e deixa de listá-la após apagar só o link', async ({ page }) => {
  const { ref, mark } = await prepare(page)
  await cut(page)
  await activate(page, 'Destino')
  await pasteAtEnd(page)
  await showLinks(page)
  await card(page).locator('.pdf-citing .pdf-jump').click()
  await expect(tab(page, 'Resumo')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toBe('Trecho')
  await page.keyboard.press('Delete')
  await expect(citation(page)).toHaveCount(0)
  await activate(page, 'Destino')
  await showLinks(page)
  await expect(card(page).getByText('Nenhuma nota cita esta marcação.')).toBeVisible()
  const reading = await page.evaluate(ref => window.desktop.attachmentDocument(ref), ref)
  expect(reading.marks.map(m => m.id)).toEqual([mark])
})

test('manter as citações ao remover um destaque preserva o trecho sem pintura e permite desfazer', async ({ page }) => {
  const { ref, mark } = await prepare(page)
  const kind = () => page.evaluate(async ({ ref, mark }) =>
    (await window.desktop.attachmentDocument(ref)).marks.find(m => m.id === mark)?.kind, { ref, mark })
  const button = (name: string) => card(page).getByRole('button', { name, exact: true })
  await activate(page, 'Resumo')
  await follow(page, 'Leitura')
  await button('Marcadores e destaques').click()
  await button('Remover destaque').click()
  await expect(card(page).getByRole('checkbox', { name: 'Excluir também os links das notas' })).not.toBeChecked()
  await button('Confirmar remoção').click()
  await expect.poll(kind).toBe('quote')
  await activate(page, 'Resumo')
  await expect(citation(page)).toBeVisible()
  await expect(broken(page)).toHaveCount(0)
  await citation(page).click(nearStart)
  await expect(tab(page, 'Leitura')).toHaveAttribute('aria-selected', 'true')
  await expect(card(page).locator('.pdf-pulse')).toHaveAttribute('data-pdf-mark', mark)
  await card(page).locator('.document-preview').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(kind).toBe('highlight')
  await expect(card(page).locator('.pdf-highlight').first()).toBeVisible()
})
