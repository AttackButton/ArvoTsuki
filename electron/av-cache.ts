import { t } from '../src/i18n'
import { unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { avFormat, type ImportedMedia } from '../src/shared/av-media'
import { documentExtension } from '../src/shared/document-file'
import { webDocumentStream } from './document-file'
import { webImageURL } from '../src/shared/animated-image'
import { isLibraryId } from '../src/shared/note-link'
import { webAddress } from '../src/shared/web-links'
import { attachmentFilename, checkMediaHeader } from './av-file'
import { remoteMedia } from './av-protocol'
import { readAnimationSource, type FetchImage } from './image-import'
import { checkedDownload } from './media-fetch'
import { atomicWrite } from './storage'
import { AssetBatch, storeAsset } from './asset-store'

export async function downloadWebMedia(directory: string, src: string, signal: AbortSignal, fetchMedia: typeof fetch,
  fetchImage: FetchImage, purpose: 'attachment' | 'external') {
  const url = webAddress(src)
  if (!url) throw Error(t('Informe um link de mídia HTTP ou HTTPS válido.'))
  let label = url.pathname.split('/').pop() || t('Mídia')
  try { label = decodeURIComponent(label) } catch { /* Keep a literal percent sign from the URL. */ }
  async function store(extension: string, content: Buffer | AsyncIterable<Uint8Array>) {
    const name = attachmentFilename(label, extension)
    // An external reader gets a private directory, so its title can use the
    // original filename. Library attachments have unique, immutable references.
    signal.throwIfAborted()
    if (purpose === 'attachment') {
      const src = await storeAsset(dirname(directory), extension, content)
      return { path: join(directory, basename(src)), name }
    }
    const path = join(directory, name)
    await atomicWrite(path, content, async () => signal.throwIfAborted())
    if (signal.aborted) {
      await unlink(path)
      signal.throwIfAborted()
    }
    return { path, name }
  }
  const documentExt = documentExtension(src)
  if (documentExt) return store(documentExt, webDocumentStream(url, signal, fetchMedia))
  const format = avFormat(src)
  if (webImageURL(src) || (!format && purpose === 'external')) {
    const image = await readAnimationSource(directory, src, fetchImage, signal)
    const extension = image.mime === 'image/jpeg' ? 'jpg' : image.mime.slice('image/'.length)
    return store(extension, image.bytes)
  }
  if (!format) throw Error(t('Informe um link direto para uma imagem, áudio, vídeo ou documento compatível.'))
  const response = await remoteMedia(url, format, new Request(url, { signal }), fetchMedia)
  try {
    signal.throwIfAborted()
    if (!response.ok || !response.body) throw Error(t('Não foi possível baixar a mídia (HTTP {0}).', response.status))
    return await store(format, checkedDownload(response, signal, (header, size) => checkMediaHeader(header, size, format)))
  } finally {
    await response.body?.cancel().catch(() => {})
  }
}

export class MediaCache {
  private jobs = new Map<string, { controller: AbortController; result: Promise<ImportedMedia> }>()
  private ready = new Map<string, AssetBatch>()
  constructor(private root: string, private fetchMedia: typeof fetch = fetch, private fetchImage: FetchImage = fetchMedia) {}

  async start(src: string, id: string) {
    if (!isLibraryId(id)) throw Error(t('Identificador de download inválido.'))
    const key = id.toLowerCase()
    if (this.jobs.has(key) || this.ready.has(key)) throw Error(t('Já existe um download com este identificador.'))
    const controller = new AbortController()
    const batch = new AssetBatch()
    const result = batch.run(async () => {
      try {
        const { path, name } = await downloadWebMedia(join(this.root, 'assets'), src, controller.signal,
          this.fetchMedia, this.fetchImage, 'attachment')
        controller.signal.throwIfAborted()
        // Keep ownership across the IPC round trip until the editor applies the
        // change. A deleted node or a closed window can still cancel this file.
        this.ready.set(key, batch)
        return { src: '../assets/' + basename(path), name }
      } catch (error) {
        await batch.cancel()
        throw error
      }
    }).finally(() => this.jobs.delete(key))
    this.jobs.set(key, { controller, result })
    return result
  }

  async finish(id: string) {
    if (!isLibraryId(id)) throw Error(t('Identificador de download inválido.'))
    const key = id.toLowerCase()
    const batch = this.ready.get(key)
    if (!batch) throw Error(t('O download de mídia já não está disponível.'))
    batch.finish()
    this.ready.delete(key)
  }

  async cancel(id: string) {
    if (!isLibraryId(id)) throw Error(t('Identificador de download inválido.'))
    const key = id.toLowerCase()
    const job = this.jobs.get(key)
    if (job) {
      job.controller.abort(Error(t('Download de mídia cancelado.')))
      await job.result.catch(() => {})
    }
    const batch = this.ready.get(key)
    if (batch) {
      this.ready.delete(key)
      await batch.cancel()
    }
  }

  async cancelActive() {
    await Promise.all([...this.jobs.keys()].map(id => this.cancel(id)))
  }

  async cancelAll() {
    await this.cancelActive()
    await Promise.all([...this.ready.keys()].map(id => this.cancel(id)))
  }
}
