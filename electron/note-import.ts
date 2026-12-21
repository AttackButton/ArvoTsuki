import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, readdir, type FileHandle } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, posix, resolve } from 'node:path'
import { MAX_IMAGE_BYTES, type TreeItem } from '../src/shared/api'
import { avFormat } from '../src/shared/av-media'
import { documentFormat } from '../src/shared/document-file'
import { projectExtension } from '../src/shared/project-file'
import { escapeHTML } from '../src/shared/escape-html'
import type { ImportedEntry, TransferSummary } from '../src/shared/note-transfer'
import { MAX_NOTEBOOK_DEPTH } from '../src/shared/tree'
import { importBatch, storeAsset } from './asset-store'
import { checkMediaHeader } from './av-file'
import { checkHeader } from './document-file'
import { readImageSource } from './image-import'
import { htmlToMarkdown } from './import-html'
import { convertMarkdown, readMarkdownMetadata } from './import-markdown'
import { backupManifest } from './backup-copy'

const noteFile = /\.(?:md|markdown|txt|html?)$/i
const assetFile = /\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|mkv|webm|mp3|m4a|aseprite|ase|ldtk)$/i
const joplinId = /^[0-9a-f]{32}$/i
const resources = '_resources'
const ordering = new Intl.Collator('pt-BR', { numeric: true })
const limit = { files: 100_000, notes: 10_000, perNote: 16 * 1024 ** 2, total: 128 * 1024 ** 2 }

interface Source {
  root: string
  path: string // relative to root, with POSIX separators
}
interface Page extends Source {
  item: TreeItem
  text: string
  stamp: string
  date: string
}
interface Asset extends Source {
  kind: 'asset'
  src: string
  stamp?: string
  references: Set<string>
}
type Destination = { kind: 'page' | 'notebook'; id: string } | Asset

const diskPath = (file: Source) => join(file.root, file.path)
const stamp = (s: BigIntStats) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
const changed = (file: Source) => Error(t('A origem de “{0}” mudou. Confira os arquivos e abra uma nova prévia.', file.path))

function safeRelative(path: string) {
  return !posix.isAbsolute(path) && !/[\\:\0]/.test(path) && path.split('/').every(part => part && !part.startsWith('.'))
}

// Every path, even a filename taken from a note, stays under the chosen
// directory. Recheck every ancestor on commit, not just the final component.
async function checkParents(file: Source) {
  if (!safeRelative(file.path)) throw Error(t('Caminho fora da pasta selecionada.'))
  let dir = file.root
  if (!(await lstat(dir)).isDirectory()) throw changed(file)
  for (const segment of file.path.split('/').slice(0, -1)) {
    dir = join(dir, segment)
    if (!(await lstat(dir)).isDirectory()) throw changed(file)
  }
}

async function fileInfo(file: Source) {
  await checkParents(file)
  const stat = await lstat(diskPath(file), { bigint: true })
  if (!stat.isFile() || !Number.isSafeInteger(Number(stat.size))) throw changed(file)
  return stat
}

async function readChecked<T>(file: Source, read: (handle: FileHandle, info: BigIntStats) => Promise<T>) {
  const info = await fileInfo(file)
  const handle = await open(diskPath(file), constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    if (stamp(await handle.stat({ bigint: true })) !== stamp(info)) throw changed(file)
    const result = await read(handle, info)
    if (stamp(await fileInfo(file)) !== stamp(info)) throw changed(file)
    return result
  } finally { await handle.close() }
}

async function bytes(handle: FileHandle, size: number) {
  const buffer = Buffer.alloc(size)
  let start = 0
  while (start < size) {
    const { bytesRead } = await handle.read(buffer, start, size - start, start)
    if (!bytesRead) throw Error(t('O arquivo mudou durante a leitura.'))
    start += bytesRead
  }
  return buffer
}

// Check signatures in the preview too. Large PDFs and media are streamed
// into the existing deduplicating store only after confirmation.
function inspectAsset(file: Asset, library?: string) {
  return readChecked(file, async (handle, info) => {
    if (file.stamp && file.stamp !== stamp(info)) throw changed(file)
    const size = Number(info.size)
    const av = avFormat(file.path)
    const document = documentFormat(file.path)
    const project = projectExtension(file.path)
    if (project) {
      if (library) {
        const { mtimeMs } = await handle.stat()
        file.src = await storeAsset(library, project, { file: handle, size, mtimeMs }, false)
      }
    } else if (av || document) {
      const header = await bytes(handle, Math.min(size, 4096))
      if (document) checkHeader(header, size, document)
      else checkMediaHeader(header, size, av!)
      if (library) {
        const { mtimeMs } = await handle.stat()
        file.src = await storeAsset(library, av ?? document!, { file: handle, size, mtimeMs })
      }
    } else {
      if (size > MAX_IMAGE_BYTES) throw Error(t('A imagem ultrapassa 32 MB.'))
      const image = await readImageSource({ kind: 'bytes', name: basename(file.path), bytes: await bytes(handle, size) })
      if (library) file.src = await storeAsset(library, image.ext, image.bytes)
    }
    file.stamp = stamp(info)
    return size
  })
}

function decode(data: Buffer, warn: (message: string) => void) {
  const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' :
    data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8'
  let text: string
  try { text = new TextDecoder(encoding, { fatal: true }).decode(data) }
  catch {
    if (encoding !== 'utf-8') throw Error(t('Codificação UTF-16 inválida.'))
    text = new TextDecoder('windows-1252').decode(data)
    warn(t('O arquivo foi lido como Windows-1252. Confira os acentos.'))
  }
  if (/[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/.test(text))
    throw Error(t('O arquivo contém dados binários em vez de texto.'))
  return text
}

function itemName(name: string) {
  return name.replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200).replace(/[\ud800-\udbff]$/, '').trim() || t('Sem título')
}

function asText(text: string) {
  // The editor accepts these simple paragraphs. Markdown punctuation, tags
  // and links in a plain text file must stay literal, including at line start.
  return '<p>' + escapeHTML(text).replace(/&#13;&#10;|&#13;|&#10;/g, '</p>\n\n<p>') + '</p>'
}

function index() {
  const local = new Map<string, Set<Destination>>()
  const wiki = new Map<string, Set<Destination>>()
  const joplin = new Map<string, Set<Destination>>()
  const key = (root: string, path: string) => root + '\0' + path.normalize().toLowerCase()
  function add(map: typeof local, k: string, value: Destination) {
    let set = map.get(k)
    if (!set) map.set(k, set = new Set())
    set.add(value)
  }
  function register(file: Source, target: Destination, title?: string, id?: string) {
    const { root, path } = file
    const paths = [path]
    if (target.kind === 'page') paths.push(path.replace(noteFile, ''))
    for (const name of paths) {
      add(local, key(root, name), target)
      if (target.kind === 'notebook') continue
      const parts = name.split('/')
      for (let i = 0; i < parts.length; i++) add(wiki, key(root, parts.slice(i).join('/')), target)
    }
    if (title) add(wiki, key(root, title), target)
    if (id && joplinId.test(id)) add(joplin, key(root, id), target)
    const stem = posix.parse(path).name
    if (joplinId.test(stem)) add(joplin, key(root, stem), target)
  }
  function registerAsset(file: Source) {
    const ext = extname(file.path).toLowerCase().replace('.jpeg', '.jpg')
    const asset: Asset = { ...file, kind: 'asset', src: '../assets/' + randomUUID() + ext, references: new Set() }
    register(file, asset)
    return asset
  }
  function lookup(page: Page, url: string, isWiki: boolean) {
    if (!url) return { kind: 'page' as const, id: page.item.id }
    const { root } = page
    let path = url
    try { path = decodeURIComponent(url) } catch { /* A literal percent is also a valid filename. */ }
    path = path.replaceAll('\\', '/')
    let targets: Set<Destination> | undefined
    if (path.startsWith(':/') && joplinId.test(path.slice(2))) targets = joplin.get(key(root, path.slice(2)))
    else {
      if (posix.isAbsolute(path) || /[:\0]/.test(path)) throw Error(t('Referência fora da pasta'))
      const relative = posix.join(posix.dirname(page.path), path)
      const notebook = path.endsWith('/')
      const normalized = notebook ? relative.replace(/\/$/, '') : relative
      if (normalized !== '.' && !safeRelative(normalized)) throw Error(t('Referência fora da pasta ou oculta'))
      targets = local.get(key(root, normalized))
      if (isWiki && !notebook && !path.startsWith('.')) {
        // In a vault a short wiki name can refer to several files. Never
        // silently choose whichever directory happened to be scanned first.
        targets = wiki.get(key(root, path)) ?? targets
      } else if (!targets && !notebook && !isWiki && safeRelative(path)) {
        // Vault-relative Markdown links from nested notes are also common.
        // Use only an indexed destination, never read a second path on disk.
        targets = local.get(key(root, path))
      }
      if (notebook && targets) targets = new Set([...targets].filter(t => t.kind === 'notebook'))
      if (!targets && (assetFile.test(normalized) ||
          (normalized.startsWith(resources + '/') && (documentFormat(normalized) || projectExtension(normalized))))) {
        // File selection and shallow scans still allow directly referenced
        // attachments below the source, without listing unrelated folders.
        return registerAsset({ root, path: normalized })
      }
    }
    if (!targets?.size) throw Error(t('Destino ausente ou não selecionado'))
    if (targets.size > 1) throw Error(t('Destino ambíguo'))
    return [...targets][0]
  }
  return { register, registerAsset, lookup }
}

export async function planNoteImport(paths: string[], includeSubfolders: boolean, allowed = (_path: string) => true) {
  if (!paths.length || paths.some(path => !isAbsolute(path) || path.includes('\0')))
    throw Error(t('Selecione uma pasta ou arquivos de notas.'))
  const files = [...new Set(paths.map(path => resolve(path)))]
  const folder = files.length === 1 && (await lstat(files[0])).isDirectory()
  const root = folder ? files[0] : dirname(files[0])
  const name = itemName(folder ? basename(root) : files.length === 1 ? basename(files[0]).replace(noteFile, '') : t('Notas importadas'))
  const summary: TransferSummary = { name, notes: 0, notebooks: 1, assets: 0, bytes: 0, links: 0, warnings: [] }
  const warn = (path: string, message: string) => summary.warnings.push({ path, message })
  const titles = index()
  const book: TreeItem = { id: randomUUID(), parentId: null, name, position: 0, kind: 'notebook' }
  const entries: ImportedEntry[] = [{ item: book }]
  const pages = new Map<string, Page>()
  const folders = new Map<string, TreeItem>([['.', book]])
  const positions = new Map<string, number>()
  const assets = new Set<Asset>()
  let total = 0, count = 0
  function add(parent: TreeItem, name: string, kind: TreeItem['kind']) {
    const position = positions.get(parent.id) ?? 0
    positions.set(parent.id, position + 1)
    const item = { id: randomUUID(), parentId: parent.id, name: itemName(name), kind, position }
    entries.push({ item })
    return item
  }
  function notebook(path: string): TreeItem {
    const existing = folders.get(path)
    if (existing) return existing
    // Never turn directories containing only assets into extra notebooks.
    const item = add(notebook(posix.dirname(path)), posix.basename(path), 'notebook')
    folders.set(path, item)
    titles.register({ root, path }, { kind: 'notebook', id: item.id })
    summary.notebooks++
    return item
  }
  async function note(file: Source) {
    const { path } = file
    if (pages.size >= limit.notes) throw Error(t('Importe no máximo 10.000 notas por vez.'))
    const result = await readChecked(file, async (handle, info) => {
      const size = Number(info.size)
      if (size > limit.perNote) throw Error(t('“{0}” ultrapassa o limite de 16 MB por nota.', path))
      total += size
      if (total > limit.total) throw Error(t('O texto das notas ultrapassa 128 MB. Importe em partes.'))
      let text = decode(await bytes(handle, size), message => warn(path, message))
      if (/\.html?$/i.test(path)) {
        text = htmlToMarkdown(text)
        warn(path, t('HTML convertido em Markdown simples. A formatação pode mudar e scripts e estilos foram removidos.'))
      }
      const date = new Date(Number(info.mtimeMs)).toISOString()
      return { stamp: stamp(info), date, text }
    })
    const metadata = /\.txt$/i.test(path) ? {} : readMarkdownMetadata(result.text)
    const item = add(notebook(posix.dirname(path)), metadata.title || posix.parse(path).name, 'page')
    pages.set(item.id, { ...file, ...result, item })
    titles.register(file, { kind: 'page', id: item.id }, metadata.title, metadata.id)
  }
  async function walk(base: string, dir = '', attachmentsOnly = false) {
    if (!allowed(join(base, dir))) return
    if (dir) {
      await checkParents({ root: base, path: dir })
      if (!(await lstat(join(base, dir))).isDirectory()) throw Error(t('A pasta de origem mudou.'))
    } else if (!(await lstat(base)).isDirectory()) throw Error(t('Selecione uma pasta disponível.'))
    const children = await readdir(join(base, dir), { withFileTypes: true })
    // A selected parent may contain several dated backups. Importing pages/
    // or trash/ recursively would turn internal files into unrelated notes.
    if (children.some(child => child.name === backupManifest || child.name === '.restoring.sqlite') ||
        children.some(child => child.name === 'library.sqlite') &&
        children.some(child => child.name === 'pages' || child.name === 'trash'))
      throw Error(t('Esta pasta contém uma biblioteca. Escolha um único backup ou uma pasta de notas comuns.'))
    count += children.length
    if (count > limit.files) throw Error(t('A pasta tem mais de 100.000 itens. Importe em partes.'))
    // Preserve intentionally empty exported notebooks and links to them.
    if (dir && !attachmentsOnly && !children.length) notebook(dir)
    children.sort((a, b) => ordering.compare(a.name, b.name))
    for (const child of children) {
      const path = dir ? dir + '/' + child.name : child.name
      if (!safeRelative(path)) continue
      if (child.isSymbolicLink()) {
        warn(path, t('Link simbólico ignorado.'))
        continue
      }
      if (child.isDirectory()) {
        const assetsOnly = attachmentsOnly || (!dir && child.name.toLowerCase() === resources)
        if (!includeSubfolders && !assetsOnly) continue
        if (path.split('/').length >= MAX_NOTEBOOK_DEPTH) {
          warn(path, t('Pasta ignorada por ultrapassar o limite de {0} níveis.', MAX_NOTEBOOK_DEPTH))
          continue
        }
        await walk(base, path, assetsOnly)
      } else if (child.isFile()) {
        if (!attachmentsOnly && noteFile.test(path)) await note({ root: base, path })
        else if (assetFile.test(path) || documentFormat(path) || attachmentsOnly && projectExtension(path)) titles.registerAsset({ root: base, path })
      }
    }
  }

  if (folder) await walk(root)
  else {
    for (const path of files) {
      if (!noteFile.test(path)) throw Error(t('Selecione arquivos Markdown, HTML ou TXT.'))
      await note({ root: dirname(path), path: basename(path) })
    }
    // Joplin can refer to a sibling resource by ID alone. Do not crawl
    // unrelated folders when a user selected individual notes.
    const joplinRoots = new Set([...pages.values()].filter(page => /:\/[a-f\d]{32}/i.test(page.text)).map(page => page.root))
    for (const base of joplinRoots) {
      const dir = await lstat(join(base, resources)).catch(() => undefined)
      if (dir?.isDirectory()) await walk(base, resources, true)
    }
  }
  if (!pages.size) throw Error(t('Nenhuma nota encontrada. Escolha uma pasta ou arquivos Markdown, HTML ou TXT.'))
  summary.notes = pages.size
  summary.examples = [...pages.values()].slice(0, 3).map(page => page.path)
  titles.register({ root, path: '.' }, { kind: 'notebook', id: book.id })

  // Discovery and final rendering use identical targets, even when names
  // collide or several notes refer to one asset. IDs exist before parsing.
  const references = new Map<string, Map<string, Destination | undefined>>()
  function convert(page: Page, preview: boolean) {
    if (/\.txt$/i.test(page.path)) return { markdown: asText(page.text), links: 0 }
    const targets = references.get(page.item.id)!
    return convertMarkdown(page.text, (url, wiki) => {
      const key = (wiki ? 'wiki:' : 'path:') + url
      if (preview && !targets.has(key)) {
        let target: Destination | undefined
        try { target = titles.lookup(page, url, wiki) }
        catch (error) {
          warn(page.path, (error as Error).message + ' · ' + url.slice(0, 240))
        }
        if (target?.kind === 'asset') {
          target.references.add(page.path)
          assets.add(target)
        }
        targets.set(key, target)
      }
      const target = targets.get(key)
      if (!preview && target?.kind === 'asset' && !target.stamp) return
      return target
    }, message => { if (preview) warn(page.path, message) })
  }
  for (const page of pages.values()) {
    references.set(page.item.id, new Map())
    summary.links += convert(page, true).links
  }
  for (const file of assets) {
    try {
      if (!allowed(diskPath(file))) throw Error(t('Anexo na biblioteca em uso.'))
      summary.bytes += await inspectAsset(file)
      summary.assets++
    } catch {
      file.stamp = undefined
      for (const path of file.references) warn(path, t('Anexo ausente, incompatível ou sem acesso · {0}', file.path))
    }
  }
  return {
    summary,
    commit<T>(library: string, save: (entries: ImportedEntry[]) => Promise<T>) {
      return importBatch(async () => {
        for (const file of assets) {
          if (!file.stamp) continue
          await inspectAsset(file, library)
        }
        const batch: ImportedEntry[] = []
        for (const entry of entries) {
          const page = pages.get(entry.item.id)
          if (!page) { batch.push(entry); continue }
          const info = await fileInfo(page).catch(() => undefined)
          if (!info || stamp(info) !== page.stamp) throw changed(page)
          const body = convert(page, false)
          batch.push({
            item: page.item, markdown: body.markdown, createdAt: body.createdAt ?? page.date,
            tags: body.tags, properties: body.properties,
          })
        }
        return save(batch)
      })
    },
  }
}
