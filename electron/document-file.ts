import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAX_AV_CLIPBOARD_BYTES, type ImportedMedia } from '../src/shared/av-media'
import { documentAssetPath, documentExtension, documentFormat, documentSource, type DocumentFormat, type DocumentPreview } from '../src/shared/document-file'
import { isLibraryId } from '../src/shared/note-link'
import { webAddress } from '../src/shared/web-links'
import { importMediaFile, type MediaInput } from './av-file'
import { checkedDownload, fetchWithMediaRedirects } from './media-fetch'
import { storeAsset } from './asset-store'

export function decodeDocumentText(bytes: Buffer, partial = false) {
  let encoding = 'utf-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: partial })
  } catch {
    if (encoding !== 'utf-8' || bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])))
      throw Error(t('Codificação de texto inválida.'))
    encoding = 'windows-1252'
    text = new TextDecoder(encoding).decode(bytes)
  }
  if (/[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/.test(text))
    throw Error(t('O arquivo contém dados binários em vez de texto.'))
  return { text, encoding }
}

export function checkHeader(bytes: Buffer, size: number, format: DocumentFormat) {
  if (format === 'pdf') {
    if (!/^%PDF-\d\.\d/.test(bytes.toString('latin1', 0, 8)))
      throw Error(t('O conteúdo do arquivo não corresponde ao formato PDF.'))
  } else decodeDocumentText(bytes, size > bytes.length)
}

export function checkPreviewSize(size: number, format: DocumentFormat) {
  const limit = format === 'pdf' ? 128 : 2
  if (size > limit * 1024 * 1024)
    throw Error(t('A prévia de {0} aceita até {1} MB. Abra o documento no aplicativo padrão para ler o arquivo inteiro.', (format === 'pdf' ? 'PDF' : t('texto')), limit))
}

async function openDocument(path: string, format: DocumentFormat, managed: boolean) {
  // Windows may not implement O_NOFOLLOW. Check managed entries there as well.
  const entry = managed ? await lstat(path) : undefined
  if (entry && !entry.isFile()) throw Error(t('Anexo de documento inválido.'))
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (managed ? constants.O_NOFOLLOW : 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || !Number.isSafeInteger(info.size) || entry && (entry.dev !== info.dev || entry.ino !== info.ino))
      throw Error(t('Escolha um arquivo de documento válido.'))
    const { size, mtimeMs } = info
    const head = Buffer.alloc(Math.min(size, 4096))
    const { bytesRead } = await file.read(head, 0, head.length, 0)
    checkHeader(head.subarray(0, bytesRead), size, format)
    return { file, size, mtimeMs }
  } catch (error) {
    await file.close()
    throw error
  }
}

export function openDocumentAsset(root: string, src: string) {
  const asset = documentAssetPath.exec(src)?.[1]
  if (!asset) throw Error(t('Anexo de documento inválido.'))
  return openDocument(join(root, 'assets', asset), documentFormat(asset)!, true)
}

export async function importAttachment(root: string, input: MediaInput): Promise<ImportedMedia> {
  const path = typeof input === 'string' && /^file:/i.test(input) ? fileURLToPath(input) : input
  const name = typeof path === 'string' ? basename(path) : path?.name
  const extension = documentExtension(name)
  if (!extension) return importMediaFile(root, input)
  if (typeof path === 'string' && (!isAbsolute(path) || path.includes('\0'))) throw Error(t('Caminho de documento inválido.'))
  const format = documentFormat(name)!
  if (typeof path === 'string') return { src: await storeAsset(root, extension, await openDocument(path, format, false)), name }
  if (!(path.bytes instanceof Uint8Array) || path.bytes.byteLength > MAX_AV_CLIPBOARD_BYTES)
    throw Error(t('Para documentos com mais de 64 MB, selecione o arquivo em disco.'))
  const bytes = Buffer.from(path.bytes.buffer, path.bytes.byteOffset, path.bytes.byteLength)
  checkHeader(bytes.subarray(0, 4096), bytes.length, format)
  return { src: await storeAsset(root, extension, bytes), name }
}

export async function* webDocumentStream(url: URL, signal: AbortSignal, fetcher: typeof fetch, preview = false) {
  const format = documentFormat(url.href)
  if (!format) throw Error(t('Escolha um link direto de PDF, Markdown ou TXT.'))
  signal.throwIfAborted()
  const response = await fetchWithMediaRedirects(url, { signal }, fetcher)
  try {
    if (!response.ok || !response.body) throw Error(t('Não foi possível baixar o documento (HTTP {0}).', response.status))
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (mime === 'text/html' || mime === 'application/xhtml+xml')
      throw Error(t('O link retornou uma página da web no lugar do documento.'))
    yield* checkedDownload(response, signal, (head, size) => checkHeader(head, size, format),
      preview ? size => checkPreviewSize(size, format) : undefined)
  } finally { await response.body?.cancel().catch(() => {}) }
}

async function preview(root: string, src: string, signal: AbortSignal, fetcher: typeof fetch): Promise<DocumentPreview> {
  if (!documentSource(src)) throw Error(t('Escolha um documento PDF, Markdown ou TXT.'))
  signal.throwIfAborted()
  const format = documentFormat(src)!
  let bytes: Buffer<ArrayBuffer>
  const url = webAddress(src)
  if (url) {
    const chunks = []
    for await (const chunk of webDocumentStream(url, signal, fetcher, true)) chunks.push(chunk)
    bytes = Buffer.concat(chunks)
  } else {
    const { file, size } = await openDocumentAsset(root, src)
    try {
      checkPreviewSize(size, format)
      bytes = Buffer.alloc(size)
      let position = 0
      while (position < size) {
        signal.throwIfAborted()
        const { bytesRead } = await file.read(bytes, position, size - position, position)
        if (!bytesRead) throw Error(t('O arquivo foi alterado durante a leitura.'))
        position += bytesRead
      }
    } finally { await file.close() }
  }
  signal.throwIfAborted()
  return format === 'pdf' ? { format, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) } :
    { format, text: decodeDocumentText(bytes).text }
}

export class DocumentReads {
  private active = new Map<string, AbortController>()
  constructor(private root: string, private fetcher: typeof fetch = fetch) {}
  async read(src: string, id: string = randomUUID(), enabled: () => Promise<boolean> = async () => true) {
    if (!isLibraryId(id) || this.active.has(id)) throw Error(t('Identificador de leitura de documento inválido.'))
    const controller = new AbortController()
    this.active.set(id, controller)
    try {
      if (!await enabled()) throw Error(t('A leitura deste formato na nota está desativada nas preferências.'))
      return await preview(this.root, src, controller.signal, this.fetcher)
    } finally { this.active.delete(id) }
  }
  cancel(id: string) { this.active.get(id)?.abort() }
  clear() { for (const request of this.active.values()) request.abort() }
}
