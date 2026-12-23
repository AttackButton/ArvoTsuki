import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { lstat, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { t } from '../src/i18n'
import { isLibraryId } from '../src/shared/note-link'
import { isItemName, MAX_NOTEBOOK_DEPTH } from '../src/shared/tree'
import { backupFormat, backupManifest, checkDestination, copySnapshot, desktopMetadata, planRestore } from './backup-copy'
import { librarySchema } from './library-schema'
import { syncDirectory } from './recovery'
import { readSettingsFile, settingsFileName } from './settings-file'
import { isSettingFile } from './storage'

const database = 'library.sqlite'
const stagedDatabase = '.restoring.sqlite'
const recovery = join('pages', '.recovery')
const directories = ['pages', 'trash', 'assets', recovery]
const dated = /-\d{4}(?:-\d{2}){5}-[a-f0-9-]{36}$/i
const partial = /^(?:\.backup-[a-f0-9-]{36}$|\..+-partial-)|\.partial$/i
const invalid = () => Error(t('Escolha uma pasta de backup completa do {app}.'))
const damaged = () => Error(t('Este backup está incompleto ou danificado. Escolha outra cópia.'))
const changed = () => Error(t('O backup mudou. Confira a pasta e tente novamente.'))
const unsafe = () => Error(t('Escolha uma pasta vazia fora do backup.'))

async function exists(path: string) {
  return lstat(path).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    return false
  })
}

// A hint for the picker, never proof that a folder is safe to open.
export async function isBackupFolder(root: string) {
  return dated.test(basename(root)) || partial.test(basename(root)) ||
    await exists(join(root, backupManifest)) || await exists(join(root, stagedDatabase)) ||
    await exists(join(root, settingsFileName)) && !await exists(join(root, 'library-session.sqlite'))
}

// Check the selected directory first. An ordinary Markdown collection named
// "pages" or "trash" must still be importable when there is no native catalog.
export async function findNativeLibrary(path: string): Promise<string | undefined> {
  const info = await lstat(path)
  if (info.isSymbolicLink()) throw invalid()
  const folder = info.isDirectory() ? path : dirname(path)
  const candidates = [folder]
  const inner = basename(folder) === '.recovery' ? dirname(folder) : folder
  if (directories.includes(basename(inner))) candidates.push(dirname(inner))
  for (const root of candidates) {
    if (await exists(join(root, backupManifest)) || await exists(join(root, stagedDatabase))) return root
    const catalog = await exists(join(root, database))
    if (catalog && (await exists(join(root, 'pages')) || await exists(join(root, 'trash')) || await exists(join(root, 'assets')))) return root
    if ((catalog || await exists(join(root, 'pages'))) && await isBackupFolder(root)) return root
  }
}

function include(path: string, entry: BigIntStats) {
  if (entry.isDirectory()) {
    if (!directories.includes(path)) throw invalid()
    return true
  }
  if (!entry.isFile() || entry.nlink !== 1n) throw damaged()
  const name = basename(path)
  if (desktopMetadata(name)) return false
  if (path === backupManifest) return false
  if (path === database || path === settingsFileName || path === name && isSettingFile(name)) return true
  const parent = dirname(path)
  if (parent === 'assets' || (parent === 'pages' || parent === 'trash') && name.endsWith('.md') ||
      parent === recovery && /\.(pending|kept|cleared|changed)$/.test(name)) return true
  // A profile, a live WAL or a capture workspace is not a completed snapshot.
  throw invalid()
}

async function snapshot(root: string, signal: AbortSignal, destination?: string) {
  signal.throwIfAborted()
  if (!isAbsolute(root) || root.split(sep).some(name => partial.test(name)) || !(await lstat(root)).isDirectory())
    throw invalid()
  const source = await realpath(root)
  if (source.split(sep).some(name => partial.test(name))) throw invalid()
  const plan = await planRestore(source, signal, include, destination)
  const entries = new Map(plan.entries.map(({ path, entry }) => [path, entry]))
  const catalog = entries.get(database)
  if (!catalog?.isFile() || !catalog.size || !['pages', 'assets', 'trash'].every(name => entries.get(name)?.isDirectory()))
    throw invalid()

  let date = Number(catalog.mtimeMs)
  let expected: string | undefined
  const file = join(source, backupManifest)
  if (await exists(file)) {
    const info = await lstat(file)
    if (!info.isFile() || info.nlink !== 1 || info.size > 4096) throw damaged()
    let data: Record<string, unknown>
    try { data = JSON.parse(await readSettingsFile(file)) }
    catch { throw damaged() }
    if (data?.format !== backupFormat || data.version !== 1 || typeof data.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(data.createdAt)) || typeof data.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.sha256))
      throw damaged()
    date = Date.parse(data.createdAt)
    expected = data.sha256
  }

  // The preview is a capability for just this snapshot. Never silently take a
  // replacement folder or changed notes when the user confirms a minute later.
  const hash = createHash('sha256').update(JSON.stringify([source, date, expected]))
  for (const path of [...entries.keys()].sort()) {
    const info = entries.get(path)!
    hash.update(JSON.stringify(path) + ':' + [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(':') + '\n')
  }
  return { source, plan, entries, expected, date, fingerprint: hash.digest('hex') }
}

type Item = { id: string; parentId: string | null; kind: 'page' | 'notebook'; name: string; position: number; groupId: string | null }

function validateItems(db: DatabaseSync, files: Map<string, BigIntStats>, tables: Set<string>) {
  const items = new Map<string, Item>()
  const ids = new Set<string>()
  const pending = new Set<string>()
  let notes = 0, notebooks = 0, trash = 0, trashGroups = 0
  const grouped = db.prepare("SELECT 1 FROM pragma_table_info('trash_items') WHERE name='entryId'").get()
  const rows = db.prepare(
    'SELECT id,parentId,kind,name,position,NULL AS groupId FROM items UNION ALL ' +
    'SELECT id,parentId,kind,name,position,' + (grouped ? "coalesce(entryId,'')" : 'id') + ' FROM trash_items')
  for (const record of rows.iterate()) {
    const row = record as unknown as Item
    const { id, parentId, kind, name, position, groupId } = row
    if (!isLibraryId(id) || ids.has(id.toLowerCase()) || parentId !== null && !isLibraryId(parentId) ||
        groupId !== null && !isLibraryId(groupId) || !isItemName(name) || !Number.isSafeInteger(position) ||
        position < 0 || kind !== 'page' && kind !== 'notebook') throw damaged()
    items.set(id, row)
    ids.add(id.toLowerCase())
    if (groupId) {
      trash++
      // Match Library.listTrash. Older catalogs restore each row as its own group.
      if (id === groupId) trashGroups++
    } else if (kind === 'page') notes++
    else notebooks++
  }
  // Library.open completes interrupted file transfers. Reject any journal
  // that would move or delete a surviving page from the wrong collection.
  for (const table of ['pending_restore', 'pending_trash']) {
    if (!tables.has(table)) continue
    for (const { id } of db.prepare('SELECT id FROM ' + table).iterate()) {
      if (!isLibraryId(id) || !items.get(id)?.groupId || items.get(id)?.kind !== 'page' || pending.has(id)) throw damaged()
      pending.add(id)
    }
  }
  if (tables.has('pending_purge')) {
    for (const { id, location } of db.prepare('SELECT id,location FROM pending_purge').iterate()) {
      if (!isLibraryId(id) || ids.has(id.toLowerCase()) || location !== 'pages' && location !== 'trash') throw damaged()
    }
  }
  for (const row of items.values()) {
    const { id, groupId, kind } = row
    let item = row, depth = kind === 'notebook' ? 1 : 0
    // Trash roots can retain a parent that was removed independently.
    while (item.id !== groupId && item.parentId !== null) {
      const parent = items.get(item.parentId)
      if (!parent || parent.kind !== 'notebook' || parent.groupId !== groupId || ++depth > MAX_NOTEBOOK_DEPTH) throw damaged()
      item = parent
    }
    if (groupId && item.id !== groupId) throw damaged()
    if (kind !== 'page') continue
    const archived = files.has(join('trash', id + '.md'))
    const active = files.has(join('pages', id + '.md'))
    if (!active && !archived) throw damaged()
    if (!pending.has(id) && (groupId ? active : archived)) throw damaged()
  }
  return { notes, notebooks, trash, trashGroups }
}

function validateAssets(db: DatabaseSync, files: Map<string, BigIntStats>, tables: Set<string>) {
  const assets = new Set<string>()
  for (const file of files.keys()) if (dirname(file) === 'assets') assets.add('../assets/' + basename(file))
  const references = [
    ['attachment_documents', 'SELECT src FROM attachment_documents'],
    ['media_bookmarks', "SELECT source AS src FROM media_bookmarks WHERE source LIKE '../assets/%'"],
    ['page_headers', "SELECT json_extract(f.value,'$.value') AS src FROM page_headers h,json_each(h.layout,'$.fields') f WHERE json_extract(f.value,'$.kind')='file'"],
    ['header_templates', "SELECT json_extract(f.value,'$.value') AS src FROM header_templates h,json_each(h.fields) f WHERE json_extract(f.value,'$.kind')='file'"],
    ['note_templates', "SELECT json_extract(f.value,'$.value') AS src FROM note_templates n,json_each(n.header,'$.fields') f WHERE json_extract(f.value,'$.kind')='file'"],
  ]
  for (const [table, sql] of references) {
    if (!tables.has(table)) continue
    for (const { src } of db.prepare(sql).iterate()) {
      if (typeof src === 'string' && src.startsWith('../assets/') && !assets.has(src)) throw damaged()
    }
  }
  return assets.size
}

function triggers(db: DatabaseSync) {
  return db.prepare("SELECT sql FROM sqlite_schema WHERE type='trigger'").all()
    .map(({ sql }) => String(sql).replace(/\s+/g, ' ').trim())
}
let knownTriggers: Set<string> | undefined

// Compare complete trigger bodies, not just their names. Library.open
// retains existing triggers and they could run on the first normal edit.
function validateSchema(db: DatabaseSync) {
  if (!knownTriggers) {
    const reference = new DatabaseSync(':memory:')
    try {
      reference.exec(librarySchema)
      knownTriggers = new Set(triggers(reference))
    } finally { reference.close() }
  }
  for (const sql of triggers(db)) if (!knownTriggers.has(sql)) throw damaged()
  const tables = new Set<string>()
  for (const { name, type } of db.prepare('PRAGMA table_list').iterate()) {
    if (type !== 'table' || typeof name !== 'string') throw damaged()
    tables.add(name)
  }
  return tables
}

function catalog(path: string, files: Map<string, BigIntStats>, verify: boolean) {
  // Even SQLite's read-only mode can create sidecars. A captured database is
  // self-contained, so inspect it as immutable and never run migrations here.
  const url = pathToFileURL(path)
  url.searchParams.set('immutable', '1')
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(url.href, { readOnly: true })
    db.exec('PRAGMA trusted_schema=OFF')
    const tables = validateSchema(db)
    if (verify && (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get())) throw damaged()
    const version = db.prepare('SELECT version FROM initialization').all()
    if (version.length !== 1 || version[0].version !== 1 && version[0].version !== 2) throw damaged()
    const counts = validateItems(db, files, tables)
    return { ...counts, attachments: validateAssets(db, files, tables) }
  } catch {
    throw damaged()
  } finally { db?.close() }
}

export async function inspectBackup(root: string, signal = new AbortController().signal) {
  const { entries, source, date, fingerprint } = await snapshot(root, signal)
  const counts = catalog(join(source, database), entries, false)
  return { date, ...counts, settings: entries.has(settingsFileName), fingerprint }
}

export async function restoreBackup(root: string, destination: string, fingerprint: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const target = await lstat(destination, { bigint: true })
  if (!target.isDirectory() || (await readdir(destination)).length) throw unsafe()
  const folder = await realpath(destination)
  const { source, entries, plan, expected, fingerprint: current } = await snapshot(root, signal, folder)
  if (current !== fingerprint) throw changed()
  const nested = relative(source, folder)
  if (!isAbsolute(nested) && nested !== '..' && !nested.startsWith('..' + sep)) throw unsafe()
  const staged = join(folder, stagedDatabase)
  const digest = await copySnapshot(source, folder, target, signal, plan, stagedDatabase)
  if (expected && digest !== expected) throw damaged()
  if ((await snapshot(source, signal)).fingerprint !== fingerprint) throw changed()
  await checkDestination(folder, target)
  catalog(staged, entries, true)
  if (entries.has(settingsFileName)) await unlink(join(folder, settingsFileName))
  await checkDestination(folder, target)
  if (await exists(join(folder, database))) throw unsafe()
  // Only the final rename makes this a recognizable library. Interrupted or
  // failed restorations never leave an openable half-copied catalog.
  signal.throwIfAborted()
  await rename(staged, join(folder, database))
  await syncDirectory(folder)
}
