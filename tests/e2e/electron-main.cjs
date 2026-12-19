// Playwright launches Electron in a separate process group on Linux. Even
// when the worker is killed before its fixture runs teardown, this temporary
// instance must exit. This entry point is never packaged with ArvoTsuki.
const { app } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const worker = Number(process.env.ARVOTSUKI_E2E_WORKER)
if (!Number.isSafeInteger(worker) || worker <= 1 || !process.env.ARVOTSUKI_DATA_DIR) {
  throw Error('O Electron de teste precisa de um processo responsável e de um perfil temporário.')
}

function checkWorker() {
  if (process.platform !== 'win32') {
    if (process.ppid !== worker) app.exit(1)
    return
  }
  // On Windows Playwright starts Electron through cmd.exe.
  try {
    process.kill(worker, 0)
    process.kill(process.ppid, 0)
  } catch (error) {
    if (error.code === 'ESRCH') app.exit(1)
  }
}
checkWorker()
setInterval(checkWorker, 500).unref()
const directory = process.env.ARVOTSUKI_E2E_PIDS
if (directory) writeFileSync(join(directory, String(process.pid)), '', { flag: 'a' })
require('../../dist-electron/main.cjs')
