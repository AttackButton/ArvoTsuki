import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function sizes(page: Page, kind: 'imagens' | 'vídeos') {
  await page.getByRole('button', { name: 'Mais formatação', exact: true }).click()
  await page.getByRole('button', { name: 'Tamanho ' + (kind === 'imagens' ? 'das imagens' : 'dos vídeos'), exact: true }).click()
}
const youtube = 'dQw4w9WgXcQ'
const card = (width: number) => '<figure data-video-id="' + youtube + '"><a href="https://www.youtube.com/watch?v=' + youtube +
  '"><img src="https://i.ytimg.com/vi/' + youtube + '/hqdefault.jpg" alt="Aula" width="' + width + '"></a></figure>'

test('vídeos mantêm 16:9 e usam uma referência até de página fechada, com desfazer protegido por revisão', async ({ page }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const ids = await page.evaluate(async cards => {
    const api = window.desktop
    const a = (await api.preferences()).lastPageId!
    const item = (await api.list()).find(node => node.id === a)!
    await api.savePage(a, cards[0] + '\n\n' + cards[1] + '\n', (await api.readPage(a)).revision)
    const nested = await api.create('notebook', item.parentId, 'Vídeos')
    const b = await api.create('page', nested.id, 'Referência', cards[2])
    const other = await api.create('notebook', null, 'Outro caderno')
    const c = await api.create('page', other.id, 'Avulsa', cards[3])
    return [a, b.id, c.id]
  }, [270, 320, 420, 200].map(card))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const videos = editor.locator('figure.youtube-card')
  const widths = () => videos.evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().width)))
  await expect.poll(widths).toEqual([270, 320])
  await sizes(page, 'vídeos')
  await page.getByRole('button', { name: 'Igualar à menor altura' }).click()
  await expect.poll(widths).toEqual([270, 270])
  await editor.press('Control+z')
  await expect.poll(widths).toEqual([270, 320])
  await sizes(page, 'vídeos')
  await page.getByRole('button', { name: 'Aplicar em outras notas…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho dos vídeos' })
  await dialog.getByLabel('Ajuste').selectOption('maxHeight')
  await dialog.getByLabel('Aplicar em').selectOption('folder')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(widths).toEqual([420, 420])
  const markdown = (id: string) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  expect(await markdown(ids[2])).toContain('width="200"')
  const first = await editor.locator('.youtube-poster').first().boundingBox()
  expect(first!.width / first!.height).toBeCloseTo(16 / 9, 1)
  await sizes(page, 'vídeos')
  await page.getByRole('button', { name: 'Aplicar em outras notas…' }).click()
  await dialog.getByLabel('Ajuste').selectOption('auto')
  await dialog.getByLabel('Aplicar em').selectOption('library')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(() => markdown(ids[2])).not.toContain('width=')
  await page.evaluate(async id => {
    const api = window.desktop
    await api.savePage(id, 'Alteração externa\n', (await api.readPage(id)).revision)
  }, ids[2])
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(widths).toEqual([420, 420])
  await expect.poll(() => markdown(ids[1])).toContain('width="420"')
  await expect.poll(() => markdown(ids[2])).toBe('Alteração externa\n')
  await expect(page.getByText('Ver avisos (1)')).toBeVisible()
})

test('imagens em notas fechadas usam o tamanho proporcional exibido da referência no caderno', async ({ page }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 120
    const image = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await image.arrayBuffer()) })
    const pageId = (await api.preferences()).lastPageId!
    const parent = (await api.list()).find(node => node.id === pageId)!.parentId
    const a = await api.create('page', parent, 'Menor', '<img src="' + src + '" alt="Figura" width="84">')
    const nested = await api.create('notebook', parent, 'Figuras')
    const b = await api.create('page', nested.id, 'Maior', '![Figura](' + src + ')')
    return [a.id, b.id]
  })
  await page.reload()
  await sizes(page, 'imagens')
  await page.getByRole('button', { name: 'Aplicar em outras notas…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho das imagens' })
  await dialog.getByLabel('Ajuste').selectOption('minHeight')
  await dialog.getByLabel('Aplicar em').selectOption('notebook')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  const read = () => page.evaluate(async ids => Promise.all(ids.map(async id => (await window.desktop.readPage(id)).markdown)), ids)
  await expect.poll(read).toEqual([expect.stringContaining('height="42"'), expect.stringContaining('height="42"')])
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(read).toEqual([expect.stringContaining('width="84"'), expect.stringContaining('![Figura]')])
})
