import { expect, test } from './electronFixture'

for (const trigger of ['blur', 'pagehide', 'hidden', 'suspend'] as const) {
  test('adianta a gravação pendente ao receber ' + trigger, async ({ page, app }) => {
    const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
    const read = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown.trim(), id)
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await page.clock.install()
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000))
    await editor.fill('Texto')
    await expect.poll(read).toBe('Texto')
    await editor.press('Control+End')
    await page.keyboard.insertText(' pendente')
    await expect(editor).toHaveText('Texto pendente')
    expect(await read()).toBe('Texto')
    if (trigger === 'suspend') {
      await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend') })
    } else if (trigger === 'hidden') {
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        Reflect.deleteProperty(document, 'hidden')
      })
    } else await page.evaluate(name => window.dispatchEvent(new Event(name)), trigger)
    await expect.poll(read).toBe('Texto pendente')
    await expect(page.locator('.save-state')).toContainText('Salvo')
    await expect(editor).toBeEditable()
  })
}
