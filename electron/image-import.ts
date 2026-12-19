import { t } from '../src/i18n'
import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { basename, isAbsolute, join, parse } from 'node:path'
import { fileURLToPath } from 'node:url'
import { imageSize } from 'image-size'
import { MAX_IMAGE_BYTES, type ImageImportSource } from '../src/shared/api'
import { isStaticImageURL, webImageFormatHint } from '../src/shared/animated-image'
import { assetPath } from '../src/shared/image-asset'
import { externalURL } from './links'
import { openJoplinImage } from './joplin-resource'
import { inspectSvgImage } from './svg-image'
import { fetchWithMediaRedirects, mediaBodySize } from './media-fetch'

export type FetchImage = (url: string, init: RequestInit) => Promise<Response>
const sizeError = () => t('Escolha uma imagem de até 32 MB.')

async function readImageFile(value: string) {
  const path = /^file:/i.test(value) ? fileURLToPath(value) : value
  if (!isAbsolute(path) || path.includes('\0')) throw Error(t('Caminho da imagem inválido.'))
  // Nonblocking open lets us reject pipes and other special files even when the path was pasted.
  return readImageHandle(await open(path, constants.O_RDONLY | constants.O_NONBLOCK), basename(path))
}

async function readImageHandle(file: FileHandle, name: string) {
  try {
    const info = await file.stat()
    if (!info.isFile()) throw Error(t('Escolha um arquivo de imagem.'))
    if (info.size > MAX_IMAGE_BYTES) throw Error(sizeError())
    const chunks: Buffer[] = []
    for await (const chunk of file.createReadStream({ autoClose: false, end: MAX_IMAGE_BYTES })) chunks.push(chunk)
    return { bytes: Buffer.concat(chunks), name }
  } finally {
    await file.close()
  }
}

async function downloadImage(value: string, fetchImage: FetchImage, signal?: AbortSignal) {
  const url = new URL(externalURL(value))
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw Error(t('Use um endereço HTTP ou HTTPS para a imagem.'))
  const controller = new AbortController()
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  const timer = setTimeout(() => controller.abort(), 20_000)
  const accept = webImageFormatHint(url)
    ? (isStaticImageURL(url) ? 'image/png, image/jpeg' : 'image/gif, image/webp')
    : 'image/png, image/jpeg, image/webp, image/gif, image/svg+xml'
  try {
    const response = await fetchImage(url.href, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: active,
      headers: { Accept: accept },
    })
    if (!response.ok || !response.body) throw Error(t('Não foi possível baixar a imagem (HTTP {0}).', response.status))
    const expected = mediaBodySize(response)
    if (expected !== undefined && expected > MAX_IMAGE_BYTES) throw Error(sizeError())
    const chunks: Uint8Array[] = []
    let size = 0
    const reader = response.body.getReader()
    const cancel = () => { void reader.cancel().catch(() => {}) }
    active.addEventListener('abort', cancel, { once: true })
    try {
      active.throwIfAborted()
      for (;;) {
        const { value, done } = await reader.read()
        active.throwIfAborted()
        if (done) break
        size += value.byteLength
        if (size > MAX_IMAGE_BYTES) throw Error(sizeError())
        chunks.push(value)
      }
    } finally {
      active.removeEventListener('abort', cancel)
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    if (expected !== undefined && size !== expected) throw Error(t('O download da imagem ficou incompleto.'))
    const encoded = url.pathname.split('/').pop() ?? ''
    let name = encoded
    try { name = decodeURIComponent(encoded) } catch { /* Some servers use literal percent signs. */ }
    return { bytes: Buffer.concat(chunks, size), name }
  } catch (error) {
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw Error(t('O download da imagem excedeu o tempo de espera.'))
    throw error
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

export async function readImageSource(source: ImageImportSource, fetchImage: FetchImage = fetch, signal?: AbortSignal) {
  let image: { bytes: Buffer; name: string }
  if (source?.kind === 'bytes' && source.bytes instanceof Uint8Array) {
    if (source.bytes.byteLength > MAX_IMAGE_BYTES) throw Error(sizeError())
    image = {
      bytes: Buffer.from(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength),
      name: typeof source.name === 'string' ? source.name : '',
    }
  } else if (source?.kind === 'file' && typeof source.path === 'string') {
    image = await readImageFile(source.path)
  } else if (source?.kind === 'joplin') {
    const { file, name } = await openJoplinImage(source.id, source.filename)
    image = await readImageHandle(file, name)
  } else if (source?.kind === 'url' && typeof source.url === 'string') {
    image = await downloadImage(source.url, fetchImage, signal)
  } else {
    throw Error(t('Origem da imagem inválida.'))
  }
  return checkedImage(image)
}

/** Read an editor image for export. Local references must belong to this library. */
export async function readNoteImage(dataRoot: string, src: string, fetchImage: FetchImage = fetch, signal?: AbortSignal) {
  if (typeof src !== 'string') throw Error(t('Origem da imagem inválida.'))
  if (/^https?:\/\//i.test(src)) return readImageSource({ kind: 'url', url: src }, fetchImage, signal)
  const name = assetPath.exec(src)?.[1]
  if (!name) throw Error(t('Anexo de imagem inválido.'))
  const file = await open(join(dataRoot, 'assets', name), constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
  return checkedImage(await readImageHandle(file, name))
}

const rasterMime = { gif: 'image/gif', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' } as const
export async function readAnimationSource(dataRoot: string, src: string, fetchImage: FetchImage = fetch, signal?: AbortSignal) {
  const { bytes, ext } = await readNoteImage(dataRoot, src, (address, init) =>
    fetchWithMediaRedirects(new URL(address), init, fetchImage), signal)
  if (!Object.hasOwn(rasterMime, ext)) throw Error(t('Use uma imagem GIF, WebP, PNG ou JPEG.'))
  // The GIF logical screen and the WebP canvas can exceed both the first frame
  // and the reduced poster used by the editor. Read the encoded canvas size.
  const { width, height } = imageSize(bytes)
  if (!(width > 0 && height > 0)) throw Error(t('A imagem não tem dimensões válidas.'))
  return { bytes, mime: rasterMime[ext as keyof typeof rasterMime], width, height }
}

function checkedImage({ bytes, name }: { bytes: Buffer; name: string }) {
  if (bytes.length > MAX_IMAGE_BYTES) throw Error(sizeError())
  const ext = rasterExtension(bytes)
  const alt = parse(name).name || t('Imagem')
  if (ext) return { bytes, ext, alt }
  const vector = inspectSvgImage(bytes)
  if (vector) return { bytes, ext: 'svg', alt, ...vector }
  throw Error(t('Use uma imagem PNG, JPEG, GIF, WebP ou SVG válido.'))
}

function rasterExtension(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png'
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg'
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'gif'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'webp'
  return null
}
