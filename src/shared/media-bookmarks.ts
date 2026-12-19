import { avAssetPath, avFormat } from './av-media'
import { webImageFormatHint } from './animated-image'
import { assetPath } from './image-asset'
import { webAddress } from './web-links'
import { webMedia } from './web-media'

export interface MediaBookmark {
  id: string
  seconds: number
  title: string
}

export type MediaBookmarkAction =
  | { type: 'add'; seconds: number; title: string }
  | { type: 'edit'; id: string; seconds: number; title: string }
  | { type: 'remove'; id: string }

/** Bookmarks and speeds belong to the media, across notes and starting times. */
export function mediaBookmarkSource(src: string): string | undefined {
  if (typeof src !== 'string') return
  if (src.startsWith('../assets/')) {
    const asset = src.replace(/#t=[^\s#]*$/i, '')
    if (avAssetPath.test(asset) || (assetPath.test(asset) && /\.(gif|webp)$/.test(asset))) return asset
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
