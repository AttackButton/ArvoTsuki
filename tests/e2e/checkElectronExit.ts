import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw error
  }
}

// Independent of worker teardown. A failed worker may never return from
// electron.launch(). Only check PIDs registered by this particular run.
export default async function checkElectronExit() {
  const directory = await mkdtemp(join(tmpdir(), 'folio-test-pids-'))
  process.env.ARVOTSUKI_E2E_PIDS = directory
  return async () => {
    try {
      let remaining = (await readdir(directory)).map(Number).filter(alive)
      for (let i = 0; remaining.length && i < 20; i++) {
        await delay(100)
        remaining = remaining.filter(alive)
      }
      if (remaining.length) throw Error('Processos do Electron de teste ainda ativos: ' + remaining.join(', '))
    } finally {
      delete process.env.ARVOTSUKI_E2E_PIDS
      await rm(directory, { recursive: true, force: true })
    }
  }
}
