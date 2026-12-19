import {
  test as base,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import identity from '../../config/identity.json' with { type: 'json' }

// Default to an isolated headless display. Video compositor regressions can
// also be checked on a real Wayland desktop using the same temporary profile.
const display =
  process.platform !== 'linux' ? ['--disable-gpu'] :
    process.env.ARVOTSUKI_TEST_WAYLAND === '1' ? ['--ozone-platform=wayland'] :
      ['--ozone-platform=headless', '--screen-info={1440x900}', '--disable-gpu']

// Headless only isolates the display. Keep decoding and the media clock, but
// never route test audio to the desktop, even on a real Wayland display.
const testSwitches = [...display, '--disable-audio-output', '--mute-audio']
const running = new Set<ElectronApplication>()

export function testLaunchOptions(dataDir: string, extraSwitches: string[] = [], language = 'pt-BR', extraEnv: Record<string, string> = {}) {
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter((pair): pair is [string, string] => pair[1] !== undefined)),
    ...extraEnv, ARVOTSUKI_LANGUAGE: language, ARVOTSUKI_DATA_DIR: dataDir,
    // Never let a profile override inherited from the desktop select a real library.
    [identity.environmentPrefix + '_LANGUAGE']: language,
    [identity.environmentPrefix + '_DATA_DIR']: dataDir,
    ARVOTSUKI_E2E_WORKER: String(process.pid),
  }
  return { args: [...testSwitches, ...extraSwitches, 'tests/e2e/electron-main.cjs'], env }
}

export async function launch(...args: Parameters<typeof testLaunchOptions>) {
  const app = await electron.launch(testLaunchOptions(...args))
  const child = app.process()
  if (child.exitCode === null && child.signalCode === null) {
    running.add(app)
    child.once('exit', () => running.delete(app))
  }
  return app
}

// A save dialog can veto app.quit(). Bound teardown and signal only the
// specific child owned by this worker, never an app found by name.
export async function closeTestApp(app: ElectronApplication) {
  if (!running.has(app)) return
  const child = app.process()
  const exited = once(child, 'exit')
  const timer = setTimeout(() => child.kill('SIGKILL'), 8000)
  try {
    await Promise.all([app.close(), exited])
    if (child.signalCode === 'SIGKILL') throw Error('O Electron de teste não encerrou em 8 segundos.')
  } catch (error) {
    if (running.has(app)) {
      child.kill('SIGKILL')
      await exited
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export const test = base.extend<{ dataDir: string; app: ElectronApplication; page: Page }>({
  dataDir: async ({}, use) => {
    const path = await mkdtemp(join(tmpdir(), 'folio-e2e-'))
    try {
      await use(path)
    } finally {
      // Covers manual launches and reopenings as well as the app fixture.
      const remaining = [...running]
      await Promise.all(remaining.map(closeTestApp))
      await rm(path, { recursive: true, force: true, maxRetries: 5 })
      if (remaining.length) throw Error(`O teste deixou ${remaining.length} instância(s) do Electron aberta(s).`)
    }
  },
  app: async ({ dataDir }, use) => {
    const fresh = !existsSync(join(dataDir, 'library.sqlite'))
    const app = await launch(dataDir)
    try {
      if (fresh) await (await app.firstWindow()).getByRole('button', { name: 'Configurar depois' }).click()
      await use(app)
    } finally {
      await closeTestApp(app)
    }
  },
  page: async ({ app }, use) => {
    const page = await app.firstWindow()
    await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeVisible()
    await use(page)
  },
})
export { expect }
