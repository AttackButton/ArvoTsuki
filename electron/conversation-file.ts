import { t } from '../src/i18n'
import { isUtf8 } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, relative } from 'node:path'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'
import { MAX_IMAGE_BYTES, type DesktopAPI } from '../src/shared/api'

const maxHTMLBytes = 32 * 1024 * 1024
const maxResourceBytes = 256 * 1024 * 1024
const lease = 30 * 60_000
const invalidFile = () => t('Escolha um arquivo HTML salvo pelo navegador.')
const invalidResource = () => t('Essa imagem não está na pasta de recursos do HTML escolhido.')

function decodeHTML(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder().decode(bytes)
  function encoding(node: DefaultTreeAdapterTypes.Node): string | undefined {
    if ('tagName' in node && node.tagName === 'meta') {
      const attrs = Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value]))
      return attrs.charset || (attrs['http-equiv']?.toLowerCase() === 'content-type'
        ? /charset\s*=\s*["']?([\w.-]+)/i.exec(attrs.content)?.[1] : undefined)
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) {
        const label = encoding(child)
        if (label) return label
      }
    }
  }
  const label = encoding(parseFragment(bytes.toString('latin1', 0, 1024)))
  if (label) {
    try { return new TextDecoder(label).decode(bytes) } catch { /* Unknown charset. */ }
  }
  return new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'windows-1252').decode(bytes)
}

async function readFileWithinLimit(path: string, limit: number, error: string, reserve?: (size: number) => void) {
  // Opening in nonblocking mode also lets us reject special files without
  // waiting. Verify the same regular file before reading through its handle.
  const before = await lstat(path)
  if (!before.isFile() || relative(path, await realpath(path))) throw Error(error)
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino ||
        relative(path, await realpath(path)) || (reserve && info.nlink > 1)) throw Error(error)
    if (info.size > limit) throw Error(t('Escolha um arquivo de até {0} MB.', (limit / (1024 * 1024))))
    reserve?.(info.size)
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw Error(error)
      offset += bytesRead
    }
    return bytes
  } finally { await file.close() }
}

function resourcePath(name: string, reference: string) {
  if (typeof reference !== 'string' || reference.length > 8192) throw Error(invalidResource())
  const path = reference.trim().split(/[?#]/, 1)[0].replace(/^(?:\.\/)+/, '')
  let parts
  try { parts = path.split('/').map(decodeURIComponent) } catch { throw Error(invalidResource()) }
  if (parts.length < 2 || parts.some(part => !part || part === '.' || part === '..' ||
    /[\\/:*?"<>|\u0000-\u001f\u007f]/.test(part) || /[ .]$/.test(part) ||
    (process.platform === 'win32' && /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))) throw Error(invalidResource())
  const folder = parts[0].normalize('NFC').toLowerCase()
  const stem = name.normalize('NFC').toLowerCase()
  // Chromium and Firefox localize the suffix of their page-specific folder.
  if (!folder.startsWith(stem) ||
    !/^[_. -](?:files|arquivos|ficheiros|fichiers|archivos|fitxers|dateien|bestand(?:en)?|filer|filerna|pliki|soubory|tiedostot|dosyalar|file|risorse|resources|файлы|ファイル|文件|檔案)$/u.test(folder.slice(stem.length)))
    throw Error(invalidResource())
  return join(...parts)
}

type ImportImage = DesktopAPI['importImage']
interface Selection {
  name: string
  directory: string
  timer: ReturnType<typeof setTimeout>
  totalBytes: number
  images: Map<string, ReturnType<ImportImage>>
}

/** Grants the renderer access to images accompanying one user-picked HTML file. */
export class ConversationFiles {
  private selections = new Map<string, Selection>()
  constructor(private saveImage: ImportImage) {}

  async open(path: string) {
    if (!/^\.html?$/i.test(extname(path))) throw Error(invalidFile())
    let directory: string, bytes: Buffer
    try {
      directory = await realpath(dirname(path))
      bytes = await readFileWithinLimit(join(directory, basename(path)), maxHTMLBytes, invalidFile())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code) throw Error(invalidFile())
      throw error
    }
    const html = decodeHTML(bytes)
    const name = parse(path).name
    const token = randomUUID()
    const timer = setTimeout(() => this.finish(token), lease).unref()
    this.selections.set(token, { name, directory, totalBytes: 0, images: new Map(), timer })
    return { name, html, token }
  }

  async image(token: string, reference: string) {
    const selection = this.selections.get(token)
    if (!selection) throw Error(t('A importação do HTML foi encerrada.'))
    selection.timer.refresh()
    const path = resourcePath(selection.name, reference)
    const existing = selection.images.get(path)
    if (existing) return existing
    const load = async () => {
      const bytes = await readFileWithinLimit(join(selection.directory, path), MAX_IMAGE_BYTES, invalidResource(), size => {
        if (selection.totalBytes + size > maxResourceBytes) throw Error(t('As imagens locais do HTML excedem 256 MB.'))
        selection.totalBytes += size
      })
      if (this.selections.get(token) !== selection) throw Error(t('A importação do HTML foi encerrada.'))
      // Library.importImage validates the actual bytes and SVG structure.
      return this.saveImage({ kind: 'bytes', bytes, name: basename(path) })
    }
    const result = load().catch(error => {
      // Native fs errors include an absolute path. The document only needs
      // the reference it supplied and the result of the image import.
      if ((error as NodeJS.ErrnoException).code) throw Error(invalidResource())
      throw error
    })
    selection.images.set(path, result)
    return result
  }

  finish(token: string) {
    const entry = this.selections.get(token)
    if (entry) clearTimeout(entry.timer)
    this.selections.delete(token)
  }

  close() {
    for (const token of this.selections.keys()) this.finish(token)
  }
}
