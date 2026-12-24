import { avAssetPath, avFormat, avKind } from './av-media'
import { webImageFormatHint } from './animated-image'
import { assetPath } from './image-asset'
import { webAddress } from './web-links'
import { webMedia } from './web-media'

export interface MediaBookmark {
  id: string
  seconds: number
  title: string
  /** One-based GIF/WebP frame. Seconds remain the ordering key and fallback. */
  frame?: number
}

export type MediaBookmarkAction =
  | ({ type: 'add' } & Omit<MediaBookmark, 'id'>)
  | ({ type: 'edit' } & MediaBookmark)
  | { type: 'remove'; id: string }

// GIF and WebP may also contain a still image. The viewer checks the decoded
// track before offering time controls or choices for copying bookmarks.
export function localBookmarkKind(src: string) {
  if (avAssetPath.test(src)) return avKind(src)
  if (assetPath.test(src) && /\.(gif|webp)$/.test(src)) return 'animation'
}

/** Base identity across notes and starting times. Local copies have their own bookmark lists. */
export function mediaBookmarkSource(src: string): string | undefined {
  if (typeof src !== 'string') return
  if (src.startsWith('../assets/')) {
    const asset = src.replace(/#t=[^\s#]*$/i, '')
    if (localBookmarkKind(asset)) return asset
    return
  }
  const media = webMedia(src)
  if (media) return media.kind + ':' + media.id
  const url = webAddress(src)
  if (!url) return
  const format = webImageFormatHint(url)
  if (!avFormat(url.pathname) && format !== 'gif' && format !== 'webp') return
  url.hash = ''
  return url.href
}
