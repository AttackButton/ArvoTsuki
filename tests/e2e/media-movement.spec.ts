import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './electronFixture'

const asset = '84ef4072-66f8-455b-9302-4b6d1b7aaf2d.png'
const video = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'
for (const kind of ['imagem', 'vídeo']) {
  for (const marked of [false, true]) {
    test(`Alt+↑/↓ move ${kind} ${marked ? 'com numeração' : 'sem marcador'} e conserva o anexo ao reabrir`,
      async ({ page, dataDir }) => {
        await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
        await copyFile(join(process.cwd(), 'build', 'icon.png'), join(dataDir, 'assets', asset))
        const media = kind === 'imagem' ? `![Figura](../assets/${asset} "Legenda")` : video
        const initial = '# Antes\n\n' + (marked ? '7. ' : '') + media + '\n\nDepois\n'
        const id = await page.evaluate(async value => {
          const api = window.desktop
          await api.setPreferences({ includeYoutubeSourceLink: true })
          const id = (await api.preferences()).lastPageId!
          await api.savePage(id, value, (await api.readPage(id)).revision)
          return id
        }, initial)
        await page.reload()
        const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
        const node = kind === 'imagem' ? editor.getByAltText('Figura') : editor.locator('figure.youtube-card')
        const selectMedia = async () => {
          if (kind === 'imagem') await node.click()
          else await node.locator('figcaption').click({ position: { x: 4, y: 4 } })
          await expect(node).toHaveClass(/ProseMirror-selectednode/)
        }
        const order = () => editor.evaluate(el => [...el.querySelectorAll(':scope > :not(.ProseMirror-widget)')].map(block =>
          block.matches('figure') || block.querySelector('img[data-page-image],figure') ? 'mídia' : block.textContent))
        const verify = async (expected: string[]) => {
          await expect.poll(order).toEqual(expected)
          await expect(node).toHaveCount(1)
          expect(await node.evaluate(el => el.closest('li')?.dataset.listMarker ?? null)).toBe(marked ? '7.' : null)
          await expect(editor.locator('li[data-list-marker="7."]')).toHaveCount(marked ? 1 : 0)
          if (kind === 'imagem') {
            await expect(node).toHaveAttribute('src', 'folio-asset://local/' + asset)
            await expect(node).toHaveAttribute('title', 'Legenda')
          } else {
            await expect(node.getByRole('link', { name: /Abrir no YouTube/ })).toHaveText('Aula')
            const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
            await expect(node.getByRole('link', { name: url })).toHaveAttribute('href', url)
          }
        }
        const original = ['Antes', 'mídia', 'Depois']
        const moved = ['mídia', 'Antes', 'Depois']
        await verify(original)
        await selectMedia()
        await page.keyboard.press('Alt+ArrowUp')
        await verify(moved)
        await page.keyboard.press('Alt+ArrowDown')
        await verify(original)
        await page.keyboard.press('Control+z')
        await verify(moved)
        await page.keyboard.press('Control+s')
        await expect.poll(() => page.evaluate(async ({ id, identifier }) => {
          const md = (await window.desktop.readPage(id)).markdown
          return md.includes(identifier) && md.indexOf(identifier) < md.indexOf('Antes')
        }, { id, identifier: kind === 'imagem' ? asset : 'dQw4w9WgXcQ' })).toBe(true)
        await page.reload()
        await verify(moved)
        await selectMedia()
        const left = () => node.evaluate(el => el.getBoundingClientRect().left)
        const originalLeft = await left()
        await page.keyboard.press('Tab')
        await expect.poll(left).toBeGreaterThan(originalLeft + 8)
        await page.keyboard.press('Shift+Tab')
        await expect.poll(left).toBeCloseTo(originalLeft, 0)
        await verify(moved)
        await page.keyboard.press('Control+.')
        await expect.poll(() => node.evaluate(el => !!el.closest('ul > li'))).toBe(true)
        await page.keyboard.press('Control+.')
        await expect.poll(() => node.evaluate(el => !!el.closest('li'))).toBe(false)
      })
  }
}

test('seleciona GIF e áudio pelo menu sem reproduzir e mantém o recuo da mídia ao reabrir', async ({ page }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const audio = '<figure data-notarium="media"><a href="https://example.test/aula.mp3">Aula</a></figure>'
    const gif = 'Legenda ![Ilustração](https://example.test/aula.gif) completa.'
    await api.setPreferences({ webAnimationMode: 'click', webMediaMode: 'click' })
    await api.savePage(id, ['Antes', gif, audio, 'Fim'].join('\n\n'), (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const gif = editor.locator('.animation-card')
  const line = editor.locator('p:has(.animation-card)')
  const audio = editor.locator('figure.media-file')
  const select = page.getByRole('button', { name: 'Selecionar mídia', exact: true })
  await gif.getByRole('button', { name: /^Reproduzir/ }).click({ button: 'right' })
  await select.click()
  await expect(gif).toHaveClass(/ProseMirror-selectednode/)
  await expect(gif.getByRole('button', { name: /^Reproduzir/ })).toBeVisible()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(line).toHaveAttribute('data-indent', '1')
  await expect(line).toContainText('Legenda')
  await expect(line).toContainText('completa.')
  await page.keyboard.press('Alt+ArrowUp')
  await expect(editor.locator(':scope > *').first()).toContainText('Legenda')
  await expect(gif).toHaveClass(/ProseMirror-selectednode/)

  const left = () => audio.evaluate(el => el.getBoundingClientRect().left)
  const original = await left()
  await audio.getByRole('button', { name: /^Reproduzir áudio/ }).click({ button: 'right' })
  await select.click()
  await expect(audio).toHaveClass(/ProseMirror-selectednode/)
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(left).toBeGreaterThan(original + 5)
  await expect(audio.locator('audio')).toHaveCount(0)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => {
    const { markdown } = await window.desktop.readPage(id)
    return markdown.includes('data-indent') && markdown.indexOf('aula.gif') < markdown.indexOf('Antes')
  }, id)).toBe(true)
  await page.reload()
  await expect(editor.locator(':scope > *').first()).toContainText('completa.')
  await expect(line).toHaveAttribute('data-indent', '1')
  await expect.poll(left).toBeGreaterThan(original + 5)
  await audio.locator('strong').click({ button: 'right' })
  await select.click()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(left).toBeCloseTo(original, 0)
  await expect(audio.locator('audio')).toHaveCount(0)
})

test('cartão e imagem conservam largura de leitura e acompanham o marcador em recuos profundos', async ({ page, dataDir }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
  await copyFile(join(process.cwd(), 'build', 'icon.png'), join(dataDir, 'assets', asset))
  const figure = '<figure data-video-id="dQw4w9WgXcQ"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">'
    + '<img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" alt="Aula"></a></figure>'
  const markdown = '<ol><li data-item-indent="14"><p></p>' + figure + '</li>'
    + '<li data-item-indent="14"><p><img src="../assets/' + asset + '" alt="Figura"></p></li></ol>\n'
  await page.evaluate(async value => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, value, (await api.readPage(id)).revision)
    await api.setPreferences({ pageWidth: 320 })
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const figureItem = editor.locator('li').first()
  const card = figureItem.locator('figure')
  const image = editor.getByAltText('Figura')
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(200)
  const cardBox = (await card.boundingBox())!
  const imageBox = (await image.boundingBox())!
  expect(cardBox.width).toBeGreaterThan(200)
  expect(cardBox.width).toBeLessThanOrEqual(320)
  expect(imageBox.width).toBeGreaterThan(200)
  expect(imageBox.x).toBeCloseTo(cardBox.x, 0)
  expect(cardBox.y).toBeCloseTo((await figureItem.boundingBox())!.y, 0)
  await expect(figureItem).toHaveAttribute('data-list-marker', 'i.')
  // The empty head remains a valid insertion point before the object.
  await editor.focus()
  await figureItem.locator('[data-media-head]').evaluate(el => getSelection()!.collapse(el, 0))
  await page.keyboard.type('Legenda')
  await expect(figureItem.locator(':scope > p')).toHaveText('Legenda')
  expect((await card.boundingBox())!.y).toBeGreaterThan((await figureItem.boundingBox())!.y + 5)
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Backspace')
  await expect(figureItem.locator(':scope > p')).toHaveText('')
  expect((await card.boundingBox())!.y).toBeCloseTo((await figureItem.boundingBox())!.y, 0)
})
