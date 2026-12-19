import { webAddress } from './web-links'
import { hasProjectPrefix } from './link-scheme'

export const avMime = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
} as const
export type AVFormat = keyof typeof avMime
export const avFormats = Object.keys(avMime) as AVFormat[]
export interface ImportedMedia {
  src: string
  name: string
}

// File-backed items travel by path. Only clipboard items created in memory cross IPC as bytes.
export const MAX_AV_CLIPBOARD_BYTES = 64 * 1024 * 1024
export const avAssetPath = /^\.\.\/assets\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:mp4|mkv|webm|mp3|m4a))$/

export function avFormat(src: string): AVFormat | undefined {
  if (typeof src !== 'string' || hasProjectPrefix(src)) return
  const path = /^https?:/i.test(src) ? webAddress(src)?.pathname : src
  const ext = path?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  if (ext && Object.hasOwn(avMime, ext)) return ext as AVFormat
}

export function avKind(src: string) {
  const format = avFormat(src)
  if (format) return avMime[format].startsWith('video/') ? 'video' : 'audio'
}

export function avSource(src: string): boolean {
  return typeof src === 'string' && (avAssetPath.test(src) || !!(webAddress(src) && avFormat(src)))
}

export function avPlaybackURL(src: string): string | undefined {
  if (!avSource(src)) return
  const local = avAssetPath.exec(src)
  if (local) return 'folio-media://local/' + local[1]
  return 'folio-media://web/play?' + new URLSearchParams({ src })
}
