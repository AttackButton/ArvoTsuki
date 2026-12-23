import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { t } from '../src/i18n'
import type { BackupPreview, LibraryEntry } from '../src/shared/api'
import { findNativeLibrary, inspectBackup, isBackupFolder, restoreBackup } from './backup-restore'
import type { LibraryCatalog } from './library-catalog'
import { readSettingsFile, settingsFileName } from './settings-file'

type Pending = { token: string; source: string; fingerprint: string; settings?: string }

// A native folder selection grants a single preview. The renderer can return
// its token and a library name, never a source path or an arbitrary target.
export class RestoreSession {
  private pending?: Pending
  private active?: { token: string; controller: AbortController; work: Promise<LibraryEntry> }
  private generation = 0

  constructor(private catalog: LibraryCatalog, private pauseBackups: () => () => void) {}

  async preview(path: string, opening = false): Promise<BackupPreview | undefined> {
    if (this.active) throw Error(t('Aguarde a troca de biblioteca.'))
    const generation = ++this.generation
    this.pending = undefined
    const source = await findNativeLibrary(path)
    if (opening && (!source || !await isBackupFolder(source))) return
    if (!source) throw Error(t('Escolha uma pasta de backup completa do {app}.'))
    const { fingerprint, ...summary } = await inspectBackup(source)
    const settings = summary.settings ? await readSettingsFile(join(source, settingsFileName)) : undefined
    if (generation !== this.generation) throw Error(t('A prévia expirou. Confira os arquivos novamente.'))
    const token = randomUUID()
    this.pending = { token, source, fingerprint, settings }
    return { token, source, ...summary, ...this.catalog.restoreDestination() }
  }

  private match(token: string) {
    if (!this.pending || token !== this.pending.token || this.active)
      throw Error(t('A prévia expirou. Confira os arquivos novamente.'))
    return this.pending
  }

  settings(token: string) {
    const text = this.match(token).settings
    if (!text) throw Error(t('Arquivo de configurações inválido ou incompatível.'))
    this.pending = undefined
    return text
  }

  async restore(token: string, name: string, trusted: boolean) {
    const { source, fingerprint } = this.match(token)
    if (trusted !== true) throw Error(t('Confie apenas em backups de origem conhecida.'))
    const resume = this.pauseBackups()
    const controller = new AbortController()
    const { signal } = controller
    const work = this.catalog.restore(name, signal, folder => restoreBackup(source, folder, fingerprint, signal))
    this.active = { token, controller, work }
    try {
      const entry = await work
      this.pending = undefined
      return entry
    } catch (error) {
      if (signal.aborted) return null
      throw error
    } finally {
      this.active = undefined
      resume()
    }
  }

  cancel(token: string) {
    if (this.pending?.token === token) this.pending = undefined
    if (this.active?.token === token) this.active.controller.abort()
  }

  async close() {
    ++this.generation
    this.pending = undefined
    this.active?.controller.abort()
    await this.active?.work.catch(() => {})
  }
}
