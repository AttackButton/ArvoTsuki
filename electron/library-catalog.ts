import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { getLanguage, t } from '../src/i18n'
import type { LibraryCatalogState, LibraryEntry } from '../src/shared/api'
import { isLibraryId } from '../src/shared/note-link'
import { hash, syncDirectory, writeExclusive } from './recovery'
import { backupManifest } from './backup-copy'
import { atomicWrite, Library } from './storage'

// This file belongs to the local profile. It is deliberately absent from a
// library's preferences, backup, and export. The original never moves.
const catalogFile = 'library-catalog.json'
const original = 'original'
type Folder = Omit<LibraryEntry, 'original'> & { identity: string }
type Catalog = { version: 1; currentId: string; originalName?: string; folders: Folder[] }

function backupPath(path: string) {
  return path.split(sep).some(name =>
    /^\.backup-[a-f0-9-]{36}$/i.test(name) || /^\..+-partial-/i.test(name) ||
    /\.partial$/i.test(name) || /-\d{4}(?:-\d{2}){5}-[a-f0-9-]{36}$/i.test(name))
}

function validName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= 80 && name === name.trim() &&
    !/[\x00-\x1f\\/:*?"<>|]|\.$/u.test(name) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) &&
    !backupPath(name)
}

function nameKey(name: string) { return name.normalize().toLowerCase() }

function uniqueName(label: string, entries: { name: string }[]) {
  const taken = new Set(entries.map(item => nameKey(item.name)))
  let name = label
  for (let number = 2; taken.has(nameKey(name)); number++) {
    const suffix = ' (' + number + ')'
    name = label.slice(0, 80 - suffix.length) + suffix
  }
  return name
}

function contains(root: string, path: string) {
  const child = relative(root, path)
  return !isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep)
}

function invalidFolder() {
  return Error(t('Escolha uma pasta com uma biblioteca válida do {app}.'))
}
function changedFolder() {
  return Error(t('A pasta da biblioteca mudou. Confira o local e abra a pasta novamente.'))
}
function unsafeLocation() {
  return Error(t('Escolha uma pasta fora de outras bibliotecas e de cópias de segurança.'))
}

async function directory(path: string) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw invalidFolder()
  const canonical = await realpath(path).catch(() => { throw invalidFolder() })
  const info = await lstat(canonical, { bigint: true })
  if (!info.isDirectory()) throw invalidFolder()
  return { path: canonical, identity: info.ino + '-' + info.birthtimeNs }
}

async function optionalStat(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
}

async function libraryFiles(path: string, initializing = false) {
  const file = join(path, 'library.sqlite')
  const dbFile = await optionalStat(file)
  if (!initializing && !dbFile?.size) throw invalidFolder()
  if (dbFile && (!dbFile.isFile() || dbFile.nlink !== 1)) throw invalidFolder()
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const sidecar = await optionalStat(file + suffix)
    if (sidecar && (!dbFile || !sidecar.isFile() || sidecar.nlink !== 1)) throw invalidFolder()
  }
  for (const name of ['pages', 'assets', 'trash']) {
    const folder = await optionalStat(join(path, name))
    if (folder ? !folder.isDirectory() : !initializing) throw invalidFolder()
  }
  const recovery = await optionalStat(join(path, 'pages', '.recovery'))
  if (recovery && !recovery.isDirectory()) throw invalidFolder()
  return file
}

async function existingLibrary(path: string) {
  // Opening a database read-only can still create WAL and SHM files.
  // For identification inspect just the checkpointed schema, without
  // touching a foreign database or running the app's migrations.
  const file = await libraryFiles(path)
  const url = pathToFileURL(file)
  url.searchParams.set('immutable', '1')
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(url.href, { readOnly: true })
    db.exec('PRAGMA trusted_schema = OFF')
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('items','initialization','trash_items')").all()
    if (tables.length !== 3) throw invalidFolder()
    db.prepare('SELECT id, parentId, name, kind, position FROM items LIMIT 0')
    const version = db.prepare('SELECT version FROM initialization LIMIT 1').get()?.version
    if (version !== 1 && version !== 2) throw invalidFolder()
  } catch {
    throw invalidFolder()
  } finally { db?.close() }
}

async function ensureDirectory(path: string) {
  await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })
  if (!(await lstat(path)).isDirectory() || relative(path, await realpath(path))) throw unsafeLocation()
}

// The session lock needs an existing folder, but only Library.open may
// initialize the database or recover an interrupted first launch.
async function prepareOriginal(profile: string) {
  if (profile === dirname(profile) || backupPath(profile)) throw unsafeLocation()
  // A missing database must not hide a legacy library or its recovery files.
  for (const marker of ['pages', 'assets', 'trash', 'preferences.json'])
    if (await optionalStat(join(profile, marker))) throw unsafeLocation()
  for (let parent = profile; parent !== dirname(parent); parent = dirname(parent)) {
    if (await optionalStat(join(parent, 'library.sqlite')) || await optionalStat(join(parent, backupManifest)))
      throw unsafeLocation()
  }
  const managed = join(profile, 'libraries')
  await ensureDirectory(managed)
  if (await optionalStat(join(managed, 'library.sqlite')) || await optionalStat(join(managed, backupManifest))) throw unsafeLocation()
  const path = join(managed, original)
  await ensureDirectory(path)
  if (await optionalStat(join(path, backupManifest))) throw unsafeLocation()
  await libraryFiles(path, true)
  const folder = await directory(path)
  if (relative(path, folder.path)) throw changedFolder()
  return folder
}

function parseCatalog(bytes: Buffer): Catalog {
  const data: Catalog = JSON.parse(bytes.toString())
  if (data?.version !== 1 || !Array.isArray(data.folders) ||
      data.originalName !== undefined && !validName(data.originalName)) throw invalidFolder()
  const ids = new Set([original]), paths = new Set<string>()
  for (const folder of data.folders) {
    if (!isLibraryId(folder.id) || ids.has(folder.id) || !validName(folder.name) ||
        typeof folder.identity !== 'string' || !folder.identity ||
        typeof folder.path !== 'string' || !isAbsolute(folder.path) || normalize(folder.path) !== folder.path ||
        folder.path.includes('\0') || paths.has(folder.path)) throw invalidFolder()
    ids.add(folder.id)
    paths.add(folder.path)
  }
  if (!ids.has(data.currentId)) throw invalidFolder()
  return data
}

async function contents(path: string) {
  const file = await optionalStat(path)
  if (!file) return null
  if (!file.isFile() || file.size > 4 * 1024 * 1024) throw invalidFolder()
  return readFile(path)
}

export class LibraryCatalog {
  private data: Catalog = { version: 1, currentId: original, folders: [] }
  private source: Buffer | null = null
  private corrupt = false
  private warning?: () => string
  private constructor(private profile: string, private separateOriginal?: Pick<Folder, 'path' | 'identity'>) {}

  static async open(profile: string, { separateOriginal = false }: { separateOriginal?: boolean } = {}) {
    await mkdir(profile, { recursive: true, mode: 0o700 })
    if (separateOriginal && !(await lstat(profile)).isDirectory()) throw unsafeLocation()
    const root = await realpath(profile)
    const list = new LibraryCatalog(root, separateOriginal ? await prepareOriginal(root) : undefined)
    try {
      list.source = await contents(list.file)
      if (list.source) list.data = parseCatalog(list.source)
    } catch {
      list.corrupt = true
      list.warning = () => t('Não foi possível ler a lista de bibliotecas. O {app} abriu a biblioteca original e preservou a lista anterior.')
    }
    // Only probe the requested library. Other volumes can be disconnected.
    if (list.data.currentId !== original) {
      try { await list.resolve(list.data.currentId) }
      catch { list.fallbackToOriginal() }
    }
    return list
  }

  // Startup can fail after validation, e.g. when another profile holds the
  // session lock. Leave the last selection intact for the next launch.
  fallbackToOriginal(): LibraryEntry {
    if (this.data.currentId !== original) {
      const { name } = this.current
      this.data.currentId = original
      this.warning = () => t('Não foi possível abrir “{0}”. O {app} abriu a biblioteca original. Verifique se a pasta está disponível.', name)
    }
    return this.current
  }

  private get file() { return join(this.profile, catalogFile) }
  private get managed() { return join(this.profile, 'libraries') }
  private get entries(): LibraryEntry[] {
    // A user alias may happen to match the default in a new interface language.
    const originalName = this.data.originalName ?? uniqueName(t('Minha biblioteca'), this.data.folders)
    return [
      { id: original, name: originalName, path: this.separateOriginal?.path ?? this.profile, original: true },
      ...this.data.folders.map(({ id, name, path }) => ({ id, name, path, original: false })),
    ]
  }
  get current(): LibraryEntry { return this.entry(this.data.currentId) }

  // Local backup plans must survive renaming a library in the list, but
  // must never be inherited by a new directory reusing the same path.
  get localBackupKey() {
    if (!this.separateOriginal) return
    const folder = this.current.original ? this.separateOriginal : this.data.folders.find(row => row.id === this.data.currentId)
    if (folder && dirname(folder.path) === this.managed) return hash(JSON.stringify([folder.path, folder.identity]))
  }
  state(): LibraryCatalogState {
    return { currentId: this.data.currentId, entries: this.entries, warning: this.warning?.() }
  }
  private entry(id: string) {
    const found = this.entries.find(row => row.id === id)
    if (!found) throw Error(t('A biblioteca não está mais na lista.'))
    return found
  }

  private async verifySource() {
    const previous = await contents(this.file)
    if (this.source ? !previous?.equals(this.source) : previous !== null)
      throw Error(t('A lista de bibliotecas mudou. Reinicie o {app} antes de continuar.'))
    return previous
  }

  private async save(data: Catalog) {
    const next = Buffer.from(JSON.stringify(data, null, 2) + '\n')
    await atomicWrite(this.file, next, async () => {
      const previous = await this.verifySource()
      // Delay recovery until an explicit user action. Merely opening a profile
      // with a broken catalog must not replace or rename anything.
      if (this.corrupt && previous) await writeExclusive(this.file + '.' + randomUUID() + '.invalid', previous)
    })
    this.source = next
    this.data = data
    this.corrupt = false
    this.warning = undefined
  }

  private checkName(value: string, except?: string) {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!validName(name)) throw Error(t('Use de 1 a 80 caracteres e um nome válido para uma pasta.'))
    if (this.entries.some(row => row.id !== except && nameKey(row.name) === nameKey(name)))
      throw Error(t('Já existe uma biblioteca com esse nome.'))
    return name
  }

  private async checkLocation(path: string, except?: string) {
    if (backupPath(path)) throw unsafeLocation()
    const managed = !relative(this.managed, dirname(path))
    // In the split layout the original is a sibling of managed libraries.
    // The rest of the profile still belongs exclusively to the application.
    if (!managed && (contains(this.profile, path) || contains(path, this.profile))) throw unsafeLocation()
    for (const entry of this.entries) {
      if (entry.id === except || managed && entry.original && !this.separateOriginal) continue
      if (contains(entry.path, path) || contains(path, entry.path)) throw unsafeLocation()
    }
    if (managed) {
      if (await optionalStat(join(this.managed, 'library.sqlite'))) throw unsafeLocation()
      if (this.separateOriginal && (!validName(basename(path)) || await optionalStat(join(this.profile, 'library.sqlite'))))
        throw unsafeLocation()
      return
    }
    // Reject subdirectories of libraries outside this profile too.
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) {
      const db = await optionalStat(join(parent, 'library.sqlite'))
      if (db && !(basename(dirname(path)) === 'libraries' && dirname(dirname(path)) === parent)) throw unsafeLocation()
    }
  }

  private async add(name: string, folder: Pick<Folder, 'path' | 'identity'>) {
    const row = { id: randomUUID(), name, ...folder }
    await this.save({ ...this.data, folders: [...this.data.folders, row] })
    return this.entry(row.id)
  }

  restoreDestination() {
    return { parent: this.managed, name: uniqueName(t('Biblioteca restaurada'), this.entries) }
  }

  private async selectedDirectory(path: string) {
    const folder = await directory(path)
    if (this.separateOriginal && contains(this.profile, path) && relative(path, folder.path)) throw unsafeLocation()
    return folder
  }

  private async newFolder(name: string, parent?: string) {
    await this.verifySource()
    if (parent === undefined) await ensureDirectory(this.managed)
    const base = await this.selectedDirectory(parent ?? this.managed)
    const path = join(base.path, name)
    await this.checkLocation(path)
    try { await mkdir(path, { mode: 0o700 }) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw Error(t('Esse caminho já existe. Escolha outro nome.'))
      throw error
    }
    const created = await directory(path)
    if (relative(path, created.path)) throw changedFolder()
    return created
  }

  async create(value: string, parent?: string): Promise<LibraryEntry> {
    const name = this.checkName(value)
    const created = await this.newFolder(name, parent)
    const library = await Library.open(created.path, getLanguage(), { examples: false })
    await library.close()
    return this.add(name, created)
  }

  async restore(value: string, signal: AbortSignal, populate: (folder: string) => Promise<void>) {
    const name = this.checkName(value)
    signal.throwIfAborted()
    const created = await this.newFolder(name)
    const unchanged = async () => {
      const folder = await directory(created.path).catch(() => undefined)
      return folder?.identity === created.identity && folder.path === created.path
    }
    try {
      signal.throwIfAborted()
      await populate(created.path)
      if (!await unchanged()) throw changedFolder()
      await existingLibrary(created.path)
      await syncDirectory(this.managed)
      signal.throwIfAborted()
      return await this.add(name, created)
    } catch (error) {
      // Only the directory created by this attempt can be rolled back.
      if (await unchanged()) await rm(created.path, { recursive: true, force: true, maxRetries: 2 })
      throw error
    }
  }

  async register(path: string): Promise<LibraryEntry>
  async register(path: string, confirm: (folder: string) => Promise<boolean>): Promise<LibraryEntry | null>
  async register(path: string, confirm?: (folder: string) => Promise<boolean>) {
    const folder = await this.selectedDirectory(path)
    const known = this.entries.find(entry => !relative(entry.path, folder.path))
    if (known) return this.resolve(known.id)
    await this.checkLocation(folder.path)
    if (await optionalStat(join(folder.path, backupManifest))) throw unsafeLocation()
    await existingLibrary(folder.path)
    if (confirm && !await confirm(folder.path)) return null
    const base = basename(folder.path)
    const label = validName(base) ? base : t('Minha biblioteca')
    return this.add(uniqueName(label, this.entries), folder)
  }

  async resolve(id: string) {
    const entry = this.entry(id)
    if (entry.original && this.data.currentId === original && !this.separateOriginal) return entry
    const folder = await directory(entry.path)
    if (relative(folder.path, entry.path)) throw changedFolder()
    if (entry.original && this.separateOriginal) {
      if (folder.identity !== this.separateOriginal.identity) throw changedFolder()
      await this.checkLocation(entry.path, entry.id)
      if (this.data.currentId === original) {
        await libraryFiles(entry.path, true)
        return entry
      }
    } else if (!entry.original) {
      if (folder.identity !== this.data.folders.find(item => item.id === id)?.identity) throw changedFolder()
      await this.checkLocation(entry.path, id)
    }
    await existingLibrary(entry.path)
    return entry
  }

  async activate(id: string) {
    await this.resolve(id)
    if (id !== this.data.currentId) await this.save({ ...this.data, currentId: id })
  }

  async rename(id: string, value: string) {
    const entry = this.entry(id)
    const name = this.checkName(value, id)
    if (name === entry.name) return
    await this.save(entry.original ? { ...this.data, originalName: name } :
      { ...this.data, folders: this.data.folders.map(item => item.id === id ? { ...item, name } : item) })
  }

  async forget(id: string) {
    if (this.entry(id).original || id === this.data.currentId)
      throw Error(t('A biblioteca atual e a original devem permanecer na lista.'))
    await this.save({ ...this.data, folders: this.data.folders.filter(item => item.id !== id) })
  }
}
