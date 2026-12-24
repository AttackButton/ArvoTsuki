import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { constants, watch, type BigIntStats, type FSWatcher } from 'node:fs'
import { access, lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { t } from '../src/i18n'
import type { DesktopAPI } from '../src/shared/api'
import { documentAssetPath } from '../src/shared/document-file'
import { externalProjectPath } from '../src/shared/project-file'
import { importBatch, storeAsset } from './asset-store'
import { backupManifest } from './backup-copy'
import { checkPreviewSize, decodeDocumentText } from './document-file'
import { externalPath } from './project-file'
import { hash, syncDirectory } from './recovery'
import { atomicWrite, onlyBackupLinks, type Library } from './storage'

const unavailable = () => Error(t('Arquivo indisponível'))
const conflict = () => Error(t('O arquivo Markdown mudou no disco. Abra-o novamente antes de salvar.'))
const invalidText = () => Error(t('Não foi possível preservar a codificação do arquivo Markdown.'))
const invalidDraft = () => Error(t('O rascunho de Markdown está incompleto ou foi alterado.'))
const normalize = (text: string) => text.replace(/\r\n?/g, '\n')

// A textarea exposes LF only. Keep all original separators for unchanged text,
// including mixed endings, and use the first style for newly inserted lines.
function restoreEndings(original: string, input: string) {
  const text = normalize(input)
  if (!original.includes('\r')) return text
  const previous = normalize(original)
  if (previous === text) return original
  const endings = original.match(/\r\n?|\n/g)!
  if (endings.every(e => e === endings[0])) return text.replaceAll('\n', endings[0])
  let suffix = 0
  for (let a = previous.length - 1, b = text.length - 1; a >= 0 && b >= 0 && previous[a] === text[b]; a--, b--) {
    if (text[b] === '\n') suffix++
  }
  const changed = (text.match(/\n/g)?.length ?? 0) - suffix
  let index = 0
  return text.replace(/\n/g, () => {
    const line = index++
    if (line >= changed) return endings[endings.length - suffix + line - changed]
    return line < endings.length - suffix ? endings[line] : endings[0]
  })
}

// Node has a Windows-1252 decoder but no corresponding Buffer encoder.
const windowsCharacters = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i))
function encode(original: Buffer, input: string) {
  const previous = decodeDocumentText(original)
  const text = restoreEndings(previous.text, input)
  let bytes: Buffer
  if (previous.encoding === 'windows-1252') {
    bytes = Buffer.alloc(text.length)
    for (let i = 0; i < text.length; i++) {
      const byte = windowsCharacters.indexOf(text[i])
      if (byte < 0) throw invalidText()
      bytes[i] = byte
    }
  } else if (previous.encoding === 'utf-8') {
    const bom = original[0] === 0xef && original[1] === 0xbb && original[2] === 0xbf
    bytes = Buffer.from(bom ? '\ufeff' + text : text)
  } else {
    bytes = Buffer.from('\ufeff' + text, 'utf16le')
    if (previous.encoding === 'utf-16be') bytes.swap16()
  }
  checkPreviewSize(bytes.length, 'md')
  if (decodeDocumentText(bytes).text !== text) throw invalidText()
  return bytes
}

async function checkExternal(root: string, path: string) {
  const rel = relative(root, path)
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) throw unavailable()
  // A project may have been registered before its folder became a library.
  // Check other libraries, archived pages and snapshots on every access.
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    for (const name of ['library.sqlite', backupManifest, '.restoring.sqlite']) {
      const entry = await lstat(join(dir, name)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
      if (entry) throw unavailable()
    }
    if (dir === dirname(dir)) break
  }
}

function stamp(entry: BigIntStats, asset?: string) {
  if (!entry.isFile() || (!asset && entry.nlink !== 1n)) throw unavailable()
  // Pinning a managed asset for backup changes ctime but not the document.
  return [entry.dev, entry.ino, entry.size, entry.mtimeNs, asset ? '' : entry.ctimeNs].join(':')
}

async function inspect(path: string, asset?: string) {
  const entry = await lstat(path, { bigint: true })
  if (asset && entry.nlink !== 1n && !await onlyBackupLinks(asset, entry)) throw unavailable()
  return entry
}

async function locate(library: Library, src: string) {
  if (typeof src !== 'string' || !/\.(?:md|markdown)$/.test(src)) throw unavailable()
  const asset = documentAssetPath.exec(src)?.[1]
  if (!asset && !externalProjectPath.test(src)) throw unavailable()
  const path = asset ? join(library.root, 'assets', asset) : await externalPath(library, src)
  if (resolve(path) !== path) throw unavailable()
  if (!asset) await checkExternal(library.root, path)
  return { path, asset }
}

async function checkedSource(library: Library, src: string) {
  const { path, asset } = await locate(library, src)
  if (relative(path, await realpath(path))) throw unavailable()
  const entry = await inspect(path, asset)
  checkPreviewSize(Number(entry.size), 'md')
  return { path, asset, entry }
}

async function read(library: Library, src: string) {
  const { path, asset, entry } = await checkedSource(library, src)
  const { version, bytes } = await readBytes(path, entry, asset)
  return { path, asset, bytes, mode: Number(entry.mode & 0o777n), version, digest: hash(bytes) }
}

async function readBytes(path: string, entry: BigIntStats, asset?: string) {
  const version = stamp(entry, asset)
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    if (stamp(await file.stat({ bigint: true }), asset) !== version) throw conflict()
    const bytes = Buffer.alloc(Number(entry.size))
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw conflict()
      offset += bytesRead
    }
    if (stamp(await file.stat({ bigint: true }), asset) !== version || relative(path, await realpath(path)) ||
        stamp(await inspect(path, asset), asset) !== version) throw conflict()
    return { version, bytes }
  } finally { await file.close() }
}

type Source = Awaited<ReturnType<typeof read>>

function fingerprint({ path, version, digest }: Source) {
  return hash(JSON.stringify([path, version, digest]))
}

function optionalEntry(path: string) {
  return lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
}

async function privateFile(profile: string, folder: string, name: string, create: boolean) {
  const directory = join(profile, folder)
  const path = join(directory, name)
  if (create && await mkdir(directory, { recursive: true, mode: 0o700 })) await syncDirectory(profile)
  const inspectFile = async () => {
    const entry = await optionalEntry(directory)
    if (!entry && !create) return
    if (!entry) throw unavailable()
    if (!entry.isDirectory() || relative(directory, await realpath(directory))) throw unavailable()
    const file = await optionalEntry(path)
    if (file && (!file.isFile() || file.nlink !== 1n)) throw unavailable()
    if (process.platform !== 'win32' && [entry, file].some(stat => stat &&
      (Number(stat.uid) !== process.getuid?.() || (stat.mode & 0o077n)))) throw unavailable()
    return file
  }
  const entry = await inspectFile()
  const check = async () => {
    const current = await inspectFile()
    if (entry ? !current || stamp(current) !== stamp(entry) : current) throw unavailable()
  }
  return { path, entry, check }
}

// Keep one previous version per path in the profile, outside the library
// snapshot and the user's work folder. Equal basenames must never collide.
async function savePrevious(profile: string, source: Source) {
  const name = Buffer.byteLength(basename(source.path)) <= 135 ? basename(source.path) : 'Markdown'
  const backup = await privateFile(profile, 'markdown-recovery', name + '.' + hash(source.path) + '.bak', true)
  await atomicWrite(backup.path, source.bytes, backup.check)
}

type Draft = NonNullable<Awaited<ReturnType<DesktopAPI['readMarkdownDraft']>>>
// Drafts can contain characters the source encoding cannot represent, or
// edits that have grown beyond the 2 MiB document limit. Keep them as JSON.
const maxDraftBytes = 24 * 1024 * 1024
function draftFields(value: Draft): Draft {
  if (!value || typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision) ||
      typeof value.original !== 'string' || value.original.length > 2 * 1024 * 1024 ||
      typeof value.text !== 'string' || value.text.length > 4 * 1024 * 1024) throw invalidDraft()
  return { revision: value.revision, original: value.original, text: value.text }
}

async function draftFile(library: Library, profile: string, src: string, create: boolean) {
  const { path, asset } = await locate(library, src)
  // Scope legacy and current spellings of the same UUID to a single draft.
  const key = hash(JSON.stringify([library.root, asset ?? externalProjectPath.exec(src)![1], path]))
  const draft = await privateFile(profile, 'markdown-drafts', key + '.json', create)
  // A missing or replaced original must not prevent recovery of a prior draft.
  // Only register a new asset draft for an actual managed Markdown file.
  if (!draft.entry && asset) {
    if (relative(path, await realpath(path))) throw unavailable()
    stamp(await inspect(path, asset), asset)
  }
  return { ...draft, key }
}

async function replaceExternal(profile: string, source: Source, bytes: Buffer, verify: () => Promise<Source>) {
  const { path, mode } = source
  const dir = dirname(path)
  await access(path, constants.W_OK)
  if (!(mode & 0o222)) throw unavailable()
  const temporary = join(dir, '.' + randomUUID() + '.tmp')
  const file = await open(temporary, 'wx', 0o600)
  let staged = true
  try {
    let written: string
    try {
      await file.writeFile(bytes)
      if (process.platform !== 'win32') await file.chmod(mode)
      await file.sync()
      written = stamp(await file.stat({ bigint: true }))
    } finally { await file.close() }
    await savePrevious(profile, source)
    // Recheck the registered destination and its contents after both writes.
    await verify()
    if (stamp(await lstat(temporary, { bigint: true })) !== written) throw conflict()
    await rename(temporary, path)
    staged = false
    await syncDirectory(dir)
  } finally {
    if (staged) await unlink(temporary)
  }
}

type Subscription = { path: string; notify(): void; timer?: NodeJS.Timeout }

// One instance per window. A renderer can only save the exact version it
// opened. Serializing saves also protects two splits editing the same file.
export class MarkdownFiles {
  private key = randomBytes(32)
  private pending = Promise.resolve()
  private subscriptions = new Map<string, Subscription>()
  private folders = new Map<string, FSWatcher>()
  constructor(private library: Library, private profile = library.root) {}

  private run<T>(work: () => Promise<T>) {
    const task = this.pending.then(work).catch(error => {
      if ((error as NodeJS.ErrnoException)?.code) throw unavailable()
      throw error
    })
    this.pending = task.then(() => {}, () => {})
    return task
  }

  idle() { return this.pending }

  clear() {
    return this.run(async () => {
      for (const slot of this.subscriptions.values()) clearTimeout(slot.timer)
      this.subscriptions.clear()
      for (const watcher of this.folders.values()) watcher.close()
      this.folders.clear()
      this.key = randomBytes(32)
    })
  }

  // Follow the directory entry, not the original inode. Editors commonly
  // save by renaming a temporary file over the registered Markdown file.
  private observe(folder: string, recovering = false) {
    if (this.folders.has(folder)) return
    const watcher = watch(folder, { persistent: false }, (_, name) => {
      const changed = name && join(folder, name)
      for (const slot of this.subscriptions.values()) {
        if (dirname(slot.path) !== folder || changed && relative(slot.path, changed)) continue
        recovering = false
        clearTimeout(slot.timer)
        slot.timer = setTimeout(slot.notify, 500)
      }
    })
    this.folders.set(folder, watcher)
    watcher.on('error', () => {
      if (this.folders.get(folder) !== watcher) return
      watcher.close()
      this.folders.delete(folder)
      // Some systems report failure asynchronously. If registration failed
      // again on a recovery read, wait for focus rather than rereading forever.
      if (recovering) return
      for (const slot of this.subscriptions.values()) {
        if (dirname(slot.path) !== folder) continue
        clearTimeout(slot.timer)
        slot.notify()
      }
    })
  }

  // Queue validation before the following open, so no change can slip
  // between the first snapshot and installation of the directory watcher.
  watch(src: string, notify: () => void) {
    return this.run(async () => {
      if (typeof src !== 'string' || !externalProjectPath.test(src)) throw unavailable()
      if (this.subscriptions.has(src)) return
      await this.checkPreference()
      const { path, entry } = await checkedSource(this.library, src)
      stamp(entry)
      this.subscriptions.set(src, { path, notify })
      this.observe(dirname(path))
    })
  }

  unwatch(src: string) {
    return this.run(async () => {
      const slot = this.subscriptions.get(src)
      if (!slot) return
      clearTimeout(slot.timer)
      this.subscriptions.delete(src)
      const folder = dirname(slot.path)
      for (const other of this.subscriptions.values()) if (dirname(other.path) === folder) return
      this.folders.get(folder)?.close()
      this.folders.delete(folder)
    })
  }

  // Bind the revision to this window, reference, file identity and bytes.
  // The watch registry never authorizes writes or substitutes for a fresh read.
  private revision(src: string, { path, version, digest }: Source) {
    return createHmac('sha256', this.key).update(JSON.stringify([src, path, version, digest])).digest()
  }

  readDraft(src: string) {
    return this.run(async () => {
      const { path, entry, key } = await draftFile(this.library, this.profile, src, false)
      if (!entry) return null
      if (entry.size > maxDraftBytes) throw invalidDraft()
      const { bytes } = await readBytes(path, entry)
      try {
        const record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        const draft = draftFields(record.draft)
        if (record.version !== 1 || record.digest !== hash(JSON.stringify([key, draft]))) throw invalidDraft()
        return draft
      } catch { throw invalidDraft() }
    })
  }

  writeDraft(src: string, value: Draft | null) {
    return this.run(async () => {
      const draft = value === null ? null : draftFields(value)
      const { path, entry, key, check } = await draftFile(this.library, this.profile, src, draft !== null)
      if (!draft) {
        if (entry) {
          await check()
          await unlink(path)
          await syncDirectory(dirname(path))
        }
        return
      }
      const digest = hash(JSON.stringify([key, draft]))
      const content = JSON.stringify({ version: 1, digest, draft })
      if (Buffer.byteLength(content) > maxDraftBytes) throw invalidDraft()
      await atomicWrite(path, content, check)
    })
  }

  private async checkPreference() {
    if (!(await this.library.preferences()).previewMarkdown)
      throw Error(t('A leitura deste formato na nota está desativada nas preferências.'))
  }

  open(src: string) {
    return this.run(async () => {
      await this.checkPreference()
      const source = await read(this.library, src)
      if (this.subscriptions.get(src)?.path === source.path) {
        // Recover a failed watch when the file is next opened (e.g. on focus).
        // A watch error must never block reading or cause a notification loop.
        try { this.observe(dirname(source.path), true) } catch { /* Focus also rechecks the original. */ }
      }
      const text = normalize(decodeDocumentText(source.bytes).text)
      return { text, revision: this.revision(src, source).toString('hex'), fingerprint: fingerprint(source) }
    })
  }

  save(src: string, revision: string, text: string) {
    return this.run(async () => {
      if (typeof revision !== 'string' || !/^[0-9a-f]{64}$/.test(revision)) throw conflict()
      if (typeof text !== 'string') throw invalidText()
      checkPreviewSize(text.length, 'md')
      const verify = async () => {
        const current = await read(this.library, src)
        if (!timingSafeEqual(this.revision(src, current), Buffer.from(revision, 'hex'))) throw conflict()
        return current
      }
      const original = await verify()
      const bytes = encode(original.bytes, text)
      return importBatch(async () => {
        let next = src
        if (original.asset) {
          // Other cards can share the original bytes. Never edit them in place.
          next = await storeAsset(this.library.root, original.asset.split('.')[1], bytes, false)
          await verify()
        } else if (!original.bytes.equals(bytes)) await replaceExternal(this.profile, original, bytes, verify)
        const saved = await read(this.library, next)
        if (!saved.bytes.equals(bytes)) throw conflict()
        return { src: next, revision: this.revision(next, saved).toString('hex'), fingerprint: fingerprint(saved) }
      })
    })
  }
}
