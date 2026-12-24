import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { t } from '../src/i18n'
import { MAX_AV_CLIPBOARD_BYTES, type ImportedMedia } from '../src/shared/av-media'
import { assetPath } from '../src/shared/image-asset'
import { libraryDestination } from '../src/shared/note-link'
import { projectLinkPrefix } from '../src/shared/link-scheme'
import {
  canShowInFolder, externalProjectPath, projectExtension, projectSource,
  type ProjectInfo,
} from '../src/shared/project-file'
import type { ImportedImage, Preferences } from '../src/shared/api'
import type { AttachmentMode } from '../src/shared/attachment-formats'
import { managedFilename, type FileLocationInfo } from '../src/shared/file-location'
import { fileExtension } from '../src/shared/file-associations'
import { importAttachment } from './document-file'
import { importBatch, storeAsset } from './asset-store'
import type { MediaInput } from './av-file'
import type { Library } from './storage'
import { asepritePreview } from './project-preview'

function projectInput(input: MediaInput) {
  const source = typeof input === 'string' && /^file:/i.test(input) ? fileURLToPath(input) : input
  const name = typeof source === 'string' ? basename(source) : source?.name
  const ext = fileExtension(name)
  if (!ext || /[\x00-\x1f]/.test(name) || typeof source === 'string' && (!isAbsolute(source) || source.includes('\0')) ||
    typeof source !== 'string' && (!(source.bytes instanceof Uint8Array) || source.bytes.byteLength > MAX_AV_CLIPBOARD_BYTES))
    throw Error(t('Extensão de arquivo inválida ou bloqueada.'))
  return { source, name, ext }
}

async function regularFile(path: string) {
  const entry = await lstat(path).catch(() => undefined)
  if (!entry?.isFile()) throw Error(t('Arquivo indisponível'))
  return entry
}

async function readFileHandle(path: string) {
  const entry = await regularFile(path)
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const { size, mtimeMs, dev, ino } = await file.stat()
    if (entry.dev !== dev || entry.ino !== ino || !Number.isSafeInteger(size)) throw Error(t('Arquivo indisponível'))
    return { file, size, mtimeMs }
  } catch (error) {
    await file.close()
    throw error
  }
}

export type FileQuestion = { paths: string[]; extensions: string[]; unknown: string[]; canLink: boolean }
export type FileDecision = { mode: 'copy' | 'link'; remember: boolean }
export type FileChoice = (request: FileQuestion) => Promise<FileDecision | { byExtension: Record<string, FileDecision> } | null>
type NotifyRules = (rules: Preferences['fileAssociations']) => void

async function rememberRules(library: Library, changes: Record<string, 'copy' | 'link'>, notify?: NotifyRules) {
  if (!Object.keys(changes).length) return
  const rules = await library.rememberFileAssociations(changes)
  notify?.(rules)
}

async function copyFile(library: Library, { name, source, ext }: ReturnType<typeof projectInput>) {
  if (projectExtension(name)) {
    const data = typeof source === 'string' ? await readFileHandle(source) : Buffer.from(source.bytes)
    return { src: await storeAsset(library.root, ext, data, false), name }
  }
  if (/\.(?:png|jpe?g|gif|webp|svg)$/i.test(name))
    return library.importImage(typeof source === 'string' ? { kind: 'file', path: source } : { kind: 'bytes', ...source })
  return importAttachment(library.root, source)
}

// The live catalog and page files are owned by the library. Never turn
// them into launchable external references. A dragged page can be copied.
function sourceKind(root: string, source: MediaInput) {
  if (typeof source !== 'string') return 'bytes'
  const parts = relative(root, source).split(sep)
  if (parts.length === 1 && /^library\.sqlite(?:-(?:journal|wal|shm))?$/i.test(parts[0]))
    throw Error(t('Arquivo indisponível'))
  if (parts[0] === 'pages') return 'page'
  if (parts.length === 2 && parts[0] === 'assets' && canShowInFolder('../assets/' + parts[1])) return 'asset'
  return 'external'
}

async function linkFile(library: Library, source: string, ext: string) {
  const id = await library.registerProject(resolve(source))
  return { src: projectLinkPrefix + id + '.' + ext, name: basename(source) }
}

// Decide the whole batch before allocating a link or copying any bytes.
// A clipboard blob without a backing path can only be copied.
export async function importLocalFiles(library: Library, files: MediaInput[], choose: FileChoice,
  notify?: NotifyRules, allowed?: ReadonlySet<string>, mode: AttachmentMode = 'rules'): Promise<(ImportedImage | ImportedMedia)[]> {
  if (!Array.isArray(files) || !files.length) return []
  // A choice in the file picker applies to this batch only. Other entry
  // points (paste, drop, image and media pickers) keep the extension rules.
  const fileAssociations = mode === 'rules' ? (await library.projectPreferences()).fileAssociations : {}
  const entries = files.map(projectInput).map(entry => ({ ...entry, kind: sourceKind(library.root, entry.source) }))
  const pending: typeof entries = []
  for (const entry of entries) {
    const { source, ext, name } = entry
    if (allowed && !allowed.has(ext)) throw Error(t('O formato de “{0}” está fora dos formatos selecionados.', name))
    if (typeof source === 'string') await regularFile(source)
    if (entry.kind === 'asset') continue
    if (mode === 'link' && entry.kind !== 'external')
      throw Error(t('Não é possível vincular “{0}”. Escolha copiar para a biblioteca.', name))
    if (mode !== 'rules' || entry.kind === 'page') continue
    const rule = fileAssociations[ext]
    if (!rule || rule === 'ask' && typeof source === 'string') pending.push(entry)
  }
  const extensions = [...new Set(pending.map(item => item.ext))]
  const answer = pending.length ? await choose({
    paths: pending.map(item => typeof item.source === 'string' ? item.source : item.name),
    extensions, unknown: extensions.filter(ext => !fileAssociations[ext]),
    canLink: pending.every(item => typeof item.source === 'string'),
  }) : null
  if (pending.length && !answer) return []
  const changes: Record<string, 'copy' | 'link'> = {}
  const choices = new Map<string, 'copy' | 'link'>()
  for (const { ext, source } of pending) {
    const decision = answer && ('byExtension' in answer ? answer.byExtension[ext] : answer)
    if (!decision || decision.mode === 'link' && typeof source !== 'string') throw Error(t('Arquivo indisponível'))
    choices.set(ext, decision.mode)
    if (decision.remember) changes[ext] = decision.mode
  }
  return importBatch(async () => {
    const inserted = new Array<ImportedImage | ImportedMedia>(entries.length)
    const links: { path: string; index: number }[] = []
    for (const [index, item] of entries.entries()) {
      const { source, name, ext } = item
      const storage = mode === 'rules' ? choices.get(ext) ?? fileAssociations[ext] : mode
      if (item.kind === 'asset') {
        const src = '../assets/' + name
        inserted[index] = assetPath.test(src) ? { src, alt: name } : { src, name }
      } else if (item.kind === 'external' && typeof source === 'string' && storage === 'link') {
        links.push({ path: resolve(source), index })
      } else {
        const copy = await copyFile(library, item)
        if (allowed && 'alt' in copy && !allowed.has(fileExtension(copy.src)!))
          throw Error(t('O conteúdo de “{0}” está fora dos formatos selecionados.', name))
        inserted[index] = copy
      }
    }
    // Do not persist any original path until all copies have succeeded.
    const remember = Object.keys(changes).length > 0
    if (links.length || remember) {
      const saved = await library.commitFileImport(links.map(link => link.path), changes)
      links.forEach(({ index }, i) => {
        const { ext, name } = entries[index]
        inserted[index] = { src: projectLinkPrefix + saved.ids[i] + '.' + ext, name }
      })
      if (remember) notify?.(saved.fileAssociations)
    }
    return inserted
  })
}

export async function externalPath(library: Library, src: string) {
  if (typeof src !== 'string') throw Error(t('Arquivo indisponível'))
  const external = externalProjectPath.exec(src)?.[1]
  const original = external && await library.linkedProject(external.slice(0, 36))
  if (!original || !isAbsolute(original) || fileExtension(original) !== projectExtension(src))
    throw Error(t('Arquivo indisponível'))
  return original
}

export async function changeAttachmentFile(library: Library, src: string, action: 'embed' | 'associate' | 'relink',
  pick: (ext: string) => Promise<string | undefined>, notify?: NotifyRules): Promise<ImportedMedia | null> {
  const original = await externalPath(library, src)
  const ext = fileExtension(original)!
  if (action === 'relink') {
    // The old file may have moved. Validate the registered reference but
    // only require the replacement to exist. Other occurrences keep their ID.
    const path = await pick(ext)
    if (!path) return null
    if (projectInput(path).ext !== ext) throw Error(t('Escolha um arquivo com a extensão .{0}.', ext))
    await regularFile(path)
    const kind = sourceKind(library.root, path)
    if (kind === 'asset') return { src: '../assets/' + basename(path), name: basename(path) }
    if (kind !== 'external') throw Error(t('Arquivo indisponível'))
    return linkFile(library, path, ext)
  }
  if (action !== 'embed' && action !== 'associate') throw Error(t('Arquivo indisponível'))
  await regularFile(original)
  return importBatch(async () => {
    const copy = await copyFile(library, projectInput(original))
    if (action === 'associate') await rememberRules(library, { [ext]: 'copy' }, notify)
    return { src: copy.src, name: basename(original) }
  })
}

// Resolve only known references. A missing external file retains its registered
// path for repair, but an unknown ID or mismatched suffix never reveals one.
export async function attachmentLocations(library: Library, sources: string[]): Promise<Record<string, FileLocationInfo>> {
  const result: Record<string, FileLocationInfo> = {}
  if (!Array.isArray(sources)) return result
  const assets = join(library.root, 'assets')
  let directory: Promise<boolean> | undefined
  const present = (path: string) => lstat(path).then(entry => entry.isFile(), () => false)
  const check = async (src: string) => {
    if (typeof src !== 'string') return
    const name = managedFilename(src)
    if (name) {
      directory ??= lstat(assets).then(entry => entry.isDirectory(), () => false)
      result[src] = { available: await directory && await present(join(assets, name)) }
    } else if (externalProjectPath.test(src)) {
      const path = await externalPath(library, src).catch(() => undefined)
      result[src] = path ? { path, available: await present(path) } : { available: false }
    }
  }
  // Search can span an entire library. Avoid unbounded filesystem and DB queues.
  const unique = [...new Set(sources)]
  for (let i = 0; i < unique.length; i += 16) await Promise.all(unique.slice(i, i + 16).map(check))
  return result
}

// The renderer supplies a typed reference, never an arbitrary OS path. A
// pasted Markdown file alone cannot grant access to an external project.
export async function localFilePath(library: Library, src: string) {
  if (!canShowInFolder(src)) throw Error(t('Arquivo indisponível'))
  const external = externalProjectPath.exec(src)?.[1]
  let path: string
  if (external) {
    path = await externalPath(library, src)
  } else {
    const note = libraryDestination(src)
    if (note) {
      await library.pageName(note.id)
      path = join(library.root, 'pages', note.id + '.md')
    } else {
      const name = managedFilename(src)
      if (!name) throw Error(t('Arquivo indisponível'))
      path = join(library.root, 'assets', name)
    }
    if (!(await lstat(dirname(path))).isDirectory()) throw Error(t('Arquivo indisponível'))
  }
  await regularFile(path)
  return path
}

function ldtkInfo(bytes: Buffer): ProjectInfo {
  // Count levels in the project index only. Never follow a tileset path or
  // an external level file supplied by the JSON.
  try {
    const data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    const count = (world: { levels?: unknown }) => Array.isArray(world?.levels) ? world.levels.length : 0
    if (Array.isArray(data?.worlds) && data.worlds.length)
      return { levels: data.worlds.reduce((sum: number, world: object) => sum + count(world), 0) }
    if (Array.isArray(data?.levels)) return { levels: count(data) }
  } catch { /* A project being saved can be temporarily incomplete. */ }
  return {}
}

export async function projectInfo(library: Library, src: string, icon?: (path: string) => Promise<string | undefined>): Promise<ProjectInfo> {
  if (!projectSource(src)) throw Error(t('Extensão de arquivo inválida ou bloqueada.'))
  const ext = projectExtension(src)
  const ldtk = ext === 'ldtk'
  if (!ldtk && ext !== 'ase' && ext !== 'aseprite') {
    const path = await localFilePath(library, src)
    return { size: (await regularFile(path)).size, icon: await icon?.(path) }
  }
  if (!ldtk && !(await library.projectPreferences()).previewAseprite) return {}
  const { file, size } = await readFileHandle(await localFilePath(library, src))
  try {
    if (!size || size > (ldtk ? 8 : 32) * 1024 * 1024) return {}
    const bytes = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await file.read(bytes, offset, size - offset, offset)
      if (!bytesRead) return {}
      offset += bytesRead
    }
    return ldtk ? ldtkInfo(bytes) : asepritePreview(bytes)
  } finally { await file.close() }
}
