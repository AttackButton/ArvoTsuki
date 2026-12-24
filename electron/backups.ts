import { t } from '../src/i18n'
import { createHash } from 'node:crypto'
import { access, constants, lstat, mkdir, readdir, readFile, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { BackupStatus } from '../src/shared/api'
import { atomicWrite, isSettingFile, type Library } from './storage'
import { readSettingsFile, settingsFileName } from './settings-file'
import { copyBackup } from './backup-copy'
import { compareBackupDrives } from './backup-drives'
import { saveBackupNoticeClock, startupBackupNotice } from './backup-notices'

const hour = 60 * 60 * 1000
const day = 24 * hour
const mountDelay = 5_000
// Give a slow mount a bounded chance to answer before the earliest daily run.
const probeTimeout = 4_000
const settingsFile = 'backup-location.json'
type Destination = { folder: string; identity: string }
type Plan = Destination & Pick<BackupStatus, 'lastBackup' | 'completedAt'> & {
  profile: string
  fingerprint: string | null
}

function remainingTime(plan: Plan) {
  const elapsed = plan.completedAt ? Date.now() - Date.parse(plan.completedAt) : day
  return day - Math.max(0, elapsed)
}

// Only remember locations in this profile. Opening the panel must not wake
// a disconnected drive or write anything to it.
function recentDestinations(current: Destination | null, saved: unknown): Destination[] {
  const items: Destination[] = []
  const previous = Array.isArray(saved) ? saved.slice(0, 3) : []
  for (const item of [current, ...previous]) {
    if (typeof item?.folder !== 'string' || !isAbsolute(item.folder) ||
        typeof item.identity !== 'string' || !item.identity ||
        items.some(other => other.folder === item.folder)) continue
    items.push({ folder: item.folder, identity: item.identity })
    if (items.length === 3) break
  }
  return items
}

// A missing or replaced folder is distinct from a slow drive or denied access.
class DestinationMismatch extends Error {}

async function destination(profile: string, path: string) {
  const folder = await realpath(path)
  const inside = relative(profile, folder)
  if (!inside || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + sep)))
    throw new DestinationMismatch(t('Escolha uma pasta fora da biblioteca do {app}.'))
  const info = await lstat(folder, { bigint: true })
  if (!info.isDirectory()) throw new DestinationMismatch(t('O destino do backup precisa ser uma pasta.'))
  // Another library (even one absent from the picker) may occupy a
  // previously valid destination. Never write a backup into its data.
  for (let parent = folder; ; parent = dirname(parent)) {
    const database = await lstat(join(parent, 'library.sqlite')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (database) throw new DestinationMismatch(t('Escolha uma pasta fora de outras bibliotecas e de cópias de segurança.'))
    if (dirname(parent) === parent) break
  }
  // A mount point can still exist as a different directory after unplugging.
  return { folder, identity: info.ino + '-' + info.birthtimeNs }
}

async function verifyDestination(profile: string, expected: Destination) {
  const target = await destination(profile, expected.folder).catch((cause: NodeJS.ErrnoException) => {
    const message = t('A pasta de backup está indisponível. Reconecte a unidade ou escolha outra pasta.')
    if (cause instanceof DestinationMismatch || cause.code === 'ENOENT' || cause.code === 'ENOTDIR')
      throw new DestinationMismatch(message)
    throw Error(message)
  })
  if (target.folder !== expected.folder || target.identity !== expected.identity)
    throw new DestinationMismatch(t('A pasta de destino mudou. Verifique a unidade ou escolha a pasta novamente.'))
  return target
}

async function withProbeTimeout<T>(probe: Promise<T>) {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([probe, new Promise<never>((_, reject) => {
      timeout = setTimeout(reject, probeTimeout)
      timeout.unref()
    })])
  } finally { clearTimeout(timeout) }
}

// Once a day, compare catalog and file metadata without reading videos or
// hashing entire notes. Internal saves replace the file, including on undo.
async function fingerprint(library: Library, signal: AbortSignal) {
  const digest = createHash('sha256')
  const assets = new Map<string, bigint>()
  digest.update(await library.backupMetadataDigest())
  for (const subdir of ['', 'pages', 'pages/.recovery', 'trash', 'assets']) {
    const path = join(library.root, subdir)
    if (!(await lstat(path)).isDirectory()) throw Error(t('Pasta de origem inválida ou com link simbólico.'))
    const files = (await readdir(path)).sort()
    for (const name of files) {
      signal.throwIfAborted()
      if (name.startsWith('.') || name.endsWith('.tmp') || name === settingsFile || name === 'window.json') continue
      if (!subdir && !isSettingFile(name)) continue
      const file = join(path, name)
      try {
        const stat = await lstat(file, { bigint: true })
        if (!stat.isFile()) throw Error(t('Arquivo de origem inválido ou com link simbólico.'))
        if (subdir === 'assets') assets.set(name, stat.size)
        if (!subdir) digest.update(name).update(await readFile(file))
        else digest.update([subdir, name, stat.ino, stat.size, stat.mtimeNs].join('\0') + '\0')
      } catch (error) {
        // A draft can become the saved page between readdir and lstat.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  return { signature: digest.digest('hex'), assets }
}

// A dated directory may still exist after an accidental partial deletion.
// Keep the daily check cheap even for large videos on a removable disk.
async function hasCompleteBackup(folder: string, assets: Map<string, bigint>, settings: string, signal: AbortSignal) {
  try {
    if (!(await lstat(folder)).isDirectory()) return false
    const catalog = await lstat(join(folder, 'library.sqlite'))
    if (!catalog.isFile() || !catalog.size) return false
    // Old snapshots lack the export. Never repair them in place.
    if (await readSettingsFile(join(folder, settingsFileName)) !== settings) return false
    const files = join(folder, 'assets')
    if (!(await lstat(files)).isDirectory()) return false
    for (const [name, size] of assets) {
      signal.throwIfAborted()
      const file = await lstat(join(files, name), { bigint: true })
      if (!file.isFile() || file.size !== size) return false
    }
    return true
  } catch {
    signal.throwIfAborted()
    return false
  }
}

export class Backups {
  private plan: Plan | null = null
  private recent: Destination[] = []
  private error: string | null = null
  private timer?: ReturnType<typeof setTimeout>
  private startupCheck?: ReturnType<typeof setTimeout>
  private probe?: Promise<Destination>
  private destinationError: string | null = null
  private destinationDismissed = false
  private task?: Promise<void>
  private configuring = false
  private shutdown = new AbortController()

  constructor(
    private library: Library,
    private warn: (message: string) => void,
    private changed: (status: BackupStatus) => void = () => {},
    private savePlayback?: (signal: AbortSignal) => Promise<boolean>,
    private local?: { config: string; state: string },
  ) {}

  private get path() { return join(this.local?.config ?? this.library.root, settingsFile) }
  private get noticeRoot() { return this.local?.state ?? this.library.root }

  async open() {
    try {
      const saved = JSON.parse(await readFile(this.path, 'utf8'))
      if (saved === null) return
      if (saved.profile !== await realpath(this.library.root)) throw Error(t('Plano de backup inválido.'))
      const { recentFolders, ...plan } = saved
      if (plan.folder === null && Array.isArray(recentFolders)) {
        this.recent = recentDestinations(null, recentFolders)
        return
      }
      if (typeof plan.folder !== 'string' || !isAbsolute(plan.folder) || typeof plan.identity !== 'string' ||
        !(plan.lastBackup === null && plan.completedAt === null && plan.fingerprint === null ||
          typeof plan.lastBackup === 'string' && dirname(plan.lastBackup) === plan.folder &&
          typeof plan.completedAt === 'string' && Number.isFinite(Date.parse(plan.completedAt)) &&
          typeof plan.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(plan.fingerprint)))
        throw Error(t('Plano de backup inválido.'))
      this.plan = plan
      this.recent = recentDestinations(plan, recentFolders)
      // Allow removable drives to mount. A healthy folder keeps the original
      // daily deadline, including the grace period for recovering unsaved edits.
      this.scheduleStartupCheck()
      this.schedule(Math.max(10_000, remainingTime(plan)))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.error = t('O backup automático está desativado. Escolha novamente a pasta em Arquivo → Backup da biblioteca.')
    }
  }

  status(): BackupStatus {
    return {
      recentFolders: this.recent.map(item => item.folder),
      folder: this.plan?.folder ?? null, completedAt: this.plan?.completedAt ?? null,
      lastBackup: this.plan?.lastBackup ?? null, running: !!this.task, error: this.error,
      destinationError: this.destinationError, checkingDestination: !!this.probe,
      destinationDismissed: this.destinationDismissed,
    }
  }

  private publishStatus() {
    const status = this.status()
    this.changed(status)
    return status
  }

  dismissDestinationWarning() {
    if (!this.destinationError) return
    this.destinationDismissed = true
    this.publishStatus()
  }

  private scheduleStartupCheck(delay = mountDelay) {
    clearTimeout(this.startupCheck)
    this.startupCheck = setTimeout(() => void this.recheck(), delay)
  }

  private clearDestinationCheck() {
    clearTimeout(this.startupCheck)
    this.probe = undefined
    this.destinationError = null
    this.destinationDismissed = false
  }

  // The picker needs a fresh, read-only check even if a previous warning
  // is still visible. Rechecking the schedule here could start a backup.
  async restoreFolder() {
    const plan = this.plan
    if (!plan || this.shutdown.signal.aborted) return
    try {
      await withProbeTimeout(verifyDestination(plan.profile, plan)
        .then(({ folder }) => access(folder, constants.R_OK | constants.X_OK)))
      if (!this.shutdown.signal.aborted && !this.configuring &&
          this.plan?.folder === plan.folder && this.plan.identity === plan.identity) return plan.folder
    } catch { return }
  }

  async recheck(): Promise<BackupStatus> {
    const plan = this.plan
    if (!plan || this.probe || this.task || this.error || this.shutdown.signal.aborted) return this.status()
    clearTimeout(this.startupCheck)
    if (this.configuring) {
      this.scheduleStartupCheck()
      return this.status()
    }
    // Only inspect the configured directory. No library scan or writes here.
    const probe = verifyDestination(plan.profile, plan)
    this.probe = probe
    if (this.destinationError) this.publishStatus()
    let problem: string | null | undefined
    try {
      await withProbeTimeout(probe)
      problem = null
    } catch (cause) {
      if (cause instanceof DestinationMismatch) problem = cause.message
    }
    // A manual copy, a new destination or shutdown supersedes slow lookups.
    if (this.probe !== probe) return this.status()
    this.probe = undefined
    if (this.configuring) {
      this.scheduleStartupCheck()
      return this.publishStatus()
    }
    if (problem === undefined) {
      // An inconclusive read cannot establish that the folder moved. Retry
      // quietly, leaving the daily backup and its normal error handling intact.
      this.scheduleStartupCheck(hour)
    } else if (problem) {
      this.destinationError = problem
      const remaining = remainingTime(plan)
      this.schedule(remaining > 0 ? Math.min(hour, remaining) : hour)
    } else if (this.destinationError) {
      this.clearDestinationCheck()
      const remaining = remainingTime(plan)
      if (remaining <= 0) return this.start(false)
      this.schedule(remaining)
    }
    return this.publishStatus()
  }

  async notice() {
    if (this.error || this.destinationError) return null
    const plan = this.plan
    try {
      if (this.local) await mkdir(this.noticeRoot, { recursive: true, mode: 0o700 })
      const notice = await startupBackupNotice(this.library, plan && (async () => {
        await verifyDestination(plan.profile, plan)
        const relation = await compareBackupDrives(plan.profile, plan.folder)
        return this.plan === plan && !this.configuring ? relation : 'unknown'
      }), Date.now(), this.noticeRoot)
      return this.plan === plan && !this.error && !this.destinationError ? notice : null
    } catch {
      // An unavailable destination or reminder file must never block startup.
      return null
    }
  }

  assertConfigurable() {
    if (this.task || this.configuring) throw Error(t('Aguarde a conclusão do backup.'))
    this.shutdown.signal.throwIfAborted()
  }

  // Use the same exclusion as a folder change, including a daily timer
  // becoming due while the renderer is saving its tabs.
  pauseForLibrarySwitch() {
    this.assertConfigurable()
    this.configuring = true
    return () => { this.configuring = false }
  }

  async checkFolder(path: string, fromHistory = false) {
    this.assertConfigurable()
    // A renderer-supplied path can only refer to a known, inactive destination.
    const previous = fromHistory && this.recent.find(item => item.folder === path)
    if (fromHistory && (this.plan || !previous)) throw Error(t('Plano de backup inválido.'))
    const profile = await realpath(this.library.root)
    const target = previous ? await verifyDestination(profile, previous) : await destination(profile, path)
    return { target, relation: await compareBackupDrives(profile, target.folder) }
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    if (this.plan && !this.shutdown.signal.aborted)
      this.timer = setTimeout(() => {
        // A history edit may overlap the daily check. Don't lose that check.
        if (this.configuring) this.schedule(10_000)
        else if (this.destinationError) void this.recheck()
        else this.start(false)
      }, delay)
  }

  private async persist(plan: Plan | null, history = this.recent) {
    const recent = recentDestinations(plan, history)
    const saved = plan ? { ...plan, recentFolders: recent.slice(1) }
      : recent.length ? { profile: await realpath(this.library.root), folder: null, recentFolders: recent } : null
    // Recheck a newly published copy just before replacing the local record.
    // Editing suggestions alone must work with the drive disconnected.
    const completed = plan?.lastBackup
    const verify = plan && completed && completed !== this.plan?.lastBackup ? async () => {
      await verifyDestination(plan.profile, plan)
      if (!(await lstat(completed)).isDirectory() || !(await lstat(join(completed, 'library.sqlite'))).isFile() ||
          !(await lstat(join(completed, settingsFileName))).isFile())
        throw Error(t('A pasta de destino mudou. Verifique a unidade ou escolha a pasta novamente.'))
    } : undefined
    if (this.local) await mkdir(this.local.config, { recursive: true, mode: 0o700 })
    await atomicWrite(this.path, JSON.stringify(saved) + '\n', verify)
    this.plan = plan
    this.recent = recent
  }

  // Forget only local suggestions. Never open, modify or delete their contents.
  async forgetFolder(folder: string | null) {
    this.assertConfigurable()
    const keep = this.recent.filter(item => item.folder === this.plan?.folder || (folder !== null && item.folder !== folder))
    if (keep.length === this.recent.length) return this.status()
    this.configuring = true
    try { await this.persist(this.plan, keep) }
    finally { this.configuring = false }
    return this.publishStatus()
  }

  async configure(choice: string | Destination | null) {
    // The daily check can start while a native picker or warning is open.
    this.assertConfigurable()
    if (choice === null && !this.plan) return this.status()
    this.configuring = true
    clearTimeout(this.timer)
    try {
      if (choice === null) await this.persist(null)
      else {
        const profile = await realpath(this.library.root)
        const target = typeof choice === 'string' ? await destination(profile, choice) : await verifyDestination(profile, choice)
        await this.persist({ profile, ...target, completedAt: null, lastBackup: null, fingerprint: null })
      }
      this.error = null
      this.clearDestinationCheck()
      // Updating a reminder is optional even if the backup plan was saved.
      await this.resetNotice().catch(() => {})
    } catch (error) {
      this.schedule(hour)
      throw error
    } finally { this.configuring = false }
    return choice === null ? this.publishStatus() : this.start(true)
  }

  private async resetNotice() {
    if (this.local) await mkdir(this.noticeRoot, { recursive: true, mode: 0o700 })
    await saveBackupNoticeClock(this.noticeRoot, !!this.plan)
  }

  start(manual = true) {
    const plan = this.plan
    const signal = this.shutdown.signal
    if (!plan || this.task || this.configuring || signal.aborted) return this.status()
    this.clearDestinationCheck()
    clearTimeout(this.timer)
    this.error = null
    this.task = this.run(plan, manual, signal).catch(error => {
      if (signal.aborted) return
      this.error = t('Não foi possível concluir o backup da biblioteca. {0}', (error instanceof Error ? error.message : String(error)))
      this.warn(this.error)
    }).finally(() => {
      this.task = undefined
      this.schedule(this.error ? hour : day)
      if (!signal.aborted) this.publishStatus()
    })
    return this.publishStatus()
  }

  private async run(plan: Plan, manual: boolean, signal: AbortSignal) {
    // An unplugged disk must never turn into a newly created local directory.
    await verifyDestination(plan.profile, plan)
    signal.throwIfAborted()
    // Playback can be the only change since the last scheduled backup.
    // Flush before fingerprinting, outside the queue needed by position writes.
    if (this.savePlayback && !await this.savePlayback(signal))
      throw Error(t('Não foi possível guardar a posição de reprodução.'))
    signal.throwIfAborted()
    const { signature, assets } = await fingerprint(this.library, signal)
    if (!manual && plan.fingerprint === signature && plan.lastBackup &&
        await hasCompleteBackup(plan.lastBackup, assets, await this.library.portableSettings(), signal)) return
    signal.throwIfAborted()
    const capture = await this.library.captureBackup(signal)
    try {
      await verifyDestination(plan.profile, plan)
      const lastBackup = await copyBackup(capture.directory, plan.folder, signal, plan.lastBackup).catch(async error => {
        if (!signal.aborted) await verifyDestination(plan.profile, plan)
        throw error
      })
      await this.persist({ ...plan, lastBackup, completedAt: new Date().toISOString(), fingerprint: signature })
    } finally { await capture.dispose() }
  }

  async close() {
    clearTimeout(this.timer)
    this.clearDestinationCheck()
    this.shutdown.abort()
    if (!this.task) return
    // Allow partial files to be cleaned up, but a disconnected drive cannot
    // be allowed to hold up shutdown of the local library indefinitely.
    let timeout: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<void>(resolve => { timeout = setTimeout(resolve, 1500) })
    try { await Promise.race([this.task, limit]) } finally { clearTimeout(timeout) }
  }
}
