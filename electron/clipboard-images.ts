import { t } from '../src/i18n'
import { clipboard, ClipboardItem } from 'electron'
import { importBatch } from './asset-store'
import { MAX_IMAGE_BYTES, type ImageImportSource, type ImportedImage } from '../src/shared/api'
import type { ImportedMedia } from '../src/shared/av-media'
import { fileExtension } from '../src/shared/file-associations'

const fileLists = new Set([
  'text/uri-list', 'x-special/gnome-copied-files', 'public.file-url', 'nsfilenamespboardtype',
  'cf_hdrop', 'filenamew', 'filename',
])

export async function canPasteInNote() {
  const items = await clipboard.read()
  let hasText = false
  for (const item of items) {
    for (const type of item.types) {
      const mime = type.toLowerCase().replace(/^electron application\/osclipboard;\s*format="([^"]+)"$/, '$1')
      if (fileLists.has(mime) || /^(?:image|audio|video)\//.test(mime) ||
          /^(?:text\/(?:html|markdown|x-markdown|x-moz-url)|application\/pdf)(?:;|$)/.test(mime)) return true
      if (/^text\/plain(?:;|$)/.test(mime)) hasText = true
    }
  }
  return hasText && (await clipboard.readText()).length > 0
}

export async function writeImageClipboard(png: Uint8Array, html: string, text: string, token?: string) {
  if (!(png instanceof Uint8Array) || png.byteLength < 8 || !Buffer.from(png.buffer, png.byteOffset, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      typeof html !== 'string' || typeof text !== 'string') throw Error(t('Imagem inválida para cópia.'))
  if (token !== undefined) {
    if (typeof token !== 'string' || !/^[a-f\d-]{36}$/i.test(token)) throw Error(t('Identificador de cópia inválido.'))
    // A slow decode must not replace a more recent copy from this or another app.
    const item = (await clipboard.read()).find(item => item.types.includes('text/html'))
    if (!item || !(await (await item.getType('text/html')).text()).includes('data-notarium-copy="' + token + '"')) return
  }
  await clipboard.write([new ClipboardItem({
    'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
    'text/html': new Blob([html], { type: 'text/html' }),
    'text/plain': text,
  })])
}

// Some Linux file managers expose their selection only in the native clipboard.
// Prefer the file list to the rendered bitmap to retain names and original encodings.
type ImportImage = (source: ImageImportSource) => Promise<ImportedImage>
type ImportFiles = (paths: string[]) => Promise<(ImportedImage | ImportedMedia)[]>
export function importClipboardImages(root: string, importImage: ImportImage): Promise<ImportedImage[]>
export function importClipboardImages(root: string, importImage: ImportImage, importFiles: ImportFiles): Promise<(ImportedImage | ImportedMedia)[] | null>
export async function importClipboardImages(_root: string, importImage: ImportImage, importFiles?: ImportFiles) {
  return importBatch(async () => {
    const result: (ImportedImage | ImportedMedia)[] = []
    const status = await readClipboard(result, importImage, importFiles)
    return status === null ? null : result
  })
}

async function readClipboard(result: (ImportedImage | ImportedMedia)[], importImage: ImportImage, importFiles?: ImportFiles) {
  for (const item of await clipboard.read()) {
    const listing = item.types.find(type => /^(?:text\/uri-list|x-special\/gnome-copied-files)$/i.test(type) ||
      /^electron application\/osclipboard;\s*format="(?:text\/uri-list|x-special\/gnome-copied-files)"$/i.test(type))
    if (listing) {
      const data = await item.getType(listing)
      if (data instanceof Blob) {
        const files = (await data.text()).split(/\r?\n/).filter(line => /^file:\/\//i.test(line) &&
          (importFiles ? fileExtension(line) : /\.(?:png|jpe?g|gif|webp|svg)$/i.test(line)))
        if (files.length && importFiles) {
          const inserted = await importFiles(files)
          if (!inserted.length) return null
          result.push(...inserted)
          return
        }
        for (const path of files) result.push(await importImage({ kind: 'file', path }))
        if (files.length) continue
      }
    }
    const vectorFormat = /^(?:image\/(?:svg\+xml|x-inkscape-svg)|electron application\/osclipboard;\s*format="image\/(?:svg\+xml|x-inkscape-svg)")$/i
    const animatedFormat = /^(?:image\/(?:gif|webp)|electron application\/osclipboard;\s*format="image\/(?:gif|webp)")$/i
    const formats = [...item.types.filter(type => vectorFormat.test(type)), ...item.types.filter(type => animatedFormat.test(type)),
      ...item.types.filter(type => /^image\/(?:png|jpeg)$/i.test(type))]
    for (const mime of formats) {
      const blob = await item.getType(mime)
      if (!(blob instanceof Blob) || !blob.size) continue
      if (blob.size > MAX_IMAGE_BYTES) throw Error(t('Escolha uma imagem de até 32 MB.'))
      result.push(await importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) }))
      break
    }
  }
}
