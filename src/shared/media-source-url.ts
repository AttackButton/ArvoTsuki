import { avAssetPath } from './av-media'
import { documentAssetPath } from './document-file'
import { assetPath, assetURL } from './image-asset'
import { webAddress } from './web-links'

/** Original web address retained alongside a managed local attachment. */
export function attachmentSourceURL(src: unknown, value: unknown): string | null {
  return typeof src === 'string' && (assetPath.test(src) || assetURL.test(src) || avAssetPath.test(src) || documentAssetPath.test(src)) &&
    typeof value === 'string' && webAddress(value) ? value : null
}
