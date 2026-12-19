import { avAssetPath } from './av-media'
import { documentAssetPath } from './document-file'
import { assetPath } from './image-asset'
import { webAddress } from './web-links'

export function canOpenDefaultMedia(src: unknown): src is string {
  if (typeof src !== 'string') return false
  if (documentAssetPath.test(src)) return true
  if (avAssetPath.test(src) || assetPath.test(src)) return !src.endsWith('.svg')
  const url = webAddress(src)
  // A standalone SVG in an external browser can run scripts. The editor
  // renders SVG attachments in its isolated image protocol instead.
  return !!url && !/\.svgz?$/i.test(url.pathname)
}
