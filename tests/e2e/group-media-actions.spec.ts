import { expect, test } from './studyFixture'

test('aplica as opções somente às mídias compatíveis dentro da seleção e desfaz o grupo de uma vez', async ({ page }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ webAnimationMode: 'file', webMediaMode: 'file', showWebVideoThumbnails: false })
    const video = (title: string) => '<figure data-notarium="media"><a href="https://exemplo.org/a.mp4">' + title + '</a></figure>'
    const audio = '<figure data-notarium="media" data-loop="false"><a href="https://exemplo.org/b.mp3">Voz</a></figure>'
    const image = '<img src="https://exemplo.org/movimento.gif" alt="Movimento" width="90">'
    const youtube = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'
    await api.savePage(id, ['Antes', video('Primeiro'), 'Texto preservado.', image, youtube, audio, video('Fora'), 'Depois'].join('\n\n'),
      (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cards = editor.locator('figure.media-file')
  const youtube = editor.locator('figure.youtube-card')
  const middle = editor.getByText('Texto preservado.', { exact: true })
  const right = { button: 'right' } as const
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  const count = async (attr: string) => (await saved()).split(attr).length - 1
  const selectGroup = async () => {
    await cards.nth(0).locator('strong').click()
    await cards.nth(1).locator('strong').click({ modifiers: ['Shift'] })
  }
  await selectGroup()
  await middle.click(right)
  await expect(page.getByRole('button', { name: /^Ativar loop na seleção/ })).toBeEnabled()
  await expect(page.getByRole('button', { name: /^Ativar loop na seleção/ })).toHaveAttribute('title', /Reiniciar automaticamente/)
  await expect(page.getByRole('button', { name: /^Desativar loop na seleção/ })).toHaveAttribute('title', /Parar cada áudio ou vídeo/)
  await expect(page.getByRole('button', { name: 'Abrir no aplicativo padrão' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Desativar loop na seleção' }).click()
  await editor.press('Control+s')
  await expect.poll(() => count('data-loop="false"')).toBe(2)
  await editor.press('Control+z')
  await editor.press('Control+s')
  await expect.poll(() => count('data-loop="false"')).toBe(1)

  await youtube.locator('figcaption').click(right)
  await page.getByRole('button', { name: 'Exibição na nota…' }).click()
  await expect(page.getByRole('button', { name: 'Exibir ao clicar' })).toHaveAttribute('title', /abrir ou reproduzir/)
  await page.getByRole('button', { name: 'Exibir ao clicar' }).click()
  await editor.press('Control+s')
  await expect.poll(() => count('data-playback-mode="click"')).toBe(3)
  await middle.click(right)
  await page.getByRole('button', { name: 'Remover 4 mídias da seleção' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(/\b4\b/)
  await dialog.getByRole('button', { name: 'Remover', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(cards.locator('strong')).toHaveText(['Fora'])
  await expect(middle).toBeVisible()
  await expect(youtube).toHaveCount(0)
  await editor.press('Control+z')
  await expect(cards.locator('strong')).toHaveText(['Primeiro', 'Voz', 'Fora'])
  await editor.press('Control+s')
  await expect.poll(() => count('data-playback-mode="click"')).toBe(3)
  await page.reload()
  await selectGroup()
  await cards.nth(2).locator('strong').click(right)
  await expect(page.getByRole('button', { name: 'Repetir em loop', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Exibição na nota…' }).click()
  await expect(page.getByRole('button', { name: 'Usar preferências do aplicativo' })).toHaveAttribute('aria-pressed', 'true')
})
