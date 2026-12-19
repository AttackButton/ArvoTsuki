import { t } from '../i18n'
import { MAX_IMAGE_BYTES, type ImageImportSource } from '../shared/api'
import { joplinResourceId } from '../shared/joplin-resource'
import { webImageURL, animatedImageURL, isTumblrGifv } from '../shared/animated-image'
import { webAddress } from '../shared/web-links'
import { youtubeThumbnailId } from './schema'
export { webAddress } from '../shared/web-links'

export type Image = { file?: File; source: string; alt?: string }
export const dataImage = /^data:image\/(?:svg\+xml(?:;charset=[\w-]+|;utf8)?(?:;base64)?|[\w.+-]+;base64),/i
export const animationData = /^data:image\/(?:gif|webp);base64,/i

/** Browsers can supply a flattened PNG alongside the original image URL. */
export function linkedImage(source: string, file?: File, includeStatic = true) {
  if (file && (/^image\/(?:gif|webp)$/i.test(file.type) || /\.(?:gif|webp)$/i.test(file.name))) return
  const url = includeStatic ? webImageURL(source) : animatedImageURL(source)
  if (!url || youtubeThumbnailId(source)) return
  let name = url.pathname.split('/').pop() || 'Imagem'
  try { name = decodeURIComponent(name) } catch { /* Keep the name as provided. */ }
  return { src: source, alt: name }
}

function decodeDataImage(source: string) {
  const comma = source.indexOf(',')
  const encoded = source.slice(comma + 1)
  const tooLarge = t('Escolha uma imagem de até 32 MB.')
  if (/;base64$/i.test(source.slice(0, comma))) {
    if (encoded.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw Error(tooLarge)
    return Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
  }
  // Percent escapes denote bytes. Raw Unicode, plus signs and literal
  // percentages in SVG attributes can coexist in the same data URL.
  if (encoded.length > MAX_IMAGE_BYTES * 3) throw Error(tooLarge)
  const bytes = new TextEncoder().encode(encoded)
  let size = 0
  for (let i = 0; i < bytes.length; i++) {
    if (size === MAX_IMAGE_BYTES) throw Error(tooLarge)
    let value = bytes[i]
    if (value === 0x25 && i + 2 < bytes.length) {
      const pair = String.fromCharCode(bytes[i + 1], bytes[i + 2])
      if (/^[a-f\d]{2}$/i.test(pair)) {
        value = parseInt(pair, 16)
        i += 2
      }
    }
    bytes[size++] = value
  }
  return bytes.subarray(0, size)
}

export function joplinImageSource(reference: string) {
  const id = joplinResourceId(reference)
  if (!id) return
  const filename = /^(?:\.\/)?([a-f\d]{32}\.(?:png|jpe?g|gif|webp|svg))$/i.exec(reference.trim())?.[1]
  return { kind: 'joplin' as const, id, ...(filename && { filename }) }
}

export async function imageSource(image: Image): Promise<ImageImportSource> {
  if (image.file) {
    if (image.file.size > MAX_IMAGE_BYTES) throw Error(t('Escolha uma imagem de até 32 MB.'))
    return { kind: 'bytes', bytes: new Uint8Array(await image.file.arrayBuffer()), name: image.file.name }
  }
  if (dataImage.test(image.source)) return { kind: 'bytes', bytes: decodeDataImage(image.source) }
  if (webAddress(image.source)) return { kind: 'url', url: image.source }
  const id = image.source.startsWith(':/') && joplinResourceId(image.source)
  if (id) return { kind: 'joplin', id }
  return { kind: 'file', path: image.source }
}

export const imageExtension = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|tiff?)$/i
export function isImageAddress(url: URL) {
  return imageExtension.test(url.pathname) || isTumblrGifv(url) ||
    /^(?:png|jpe?g|gif|webp|avif|svg)$/i.test(url.searchParams.get('format') ?? '')
}
