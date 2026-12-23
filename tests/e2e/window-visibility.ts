import { expect, type ElectronApplication, type Page } from '@playwright/test'

export async function minimizeAndRestore(app: ElectronApplication, page: Page, whileMinimized: () => Promise<void>) {
  const minimized = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  let simulated = false
  try {
    await expect.poll(minimized).toBe(true)
    // Playwright can force the renderer to stay visible while the native
    // window is minimized. Supply the missing visibility event in that case.
    simulated = await page.evaluate(() => {
      if (document.hidden) return false
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      return true
    })
    await whileMinimized()
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
    await expect.poll(minimized).toBe(false)
    if (simulated) await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  await expect.poll(() => page.evaluate(() => document.hidden)).toBe(false)
}
