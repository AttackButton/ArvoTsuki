import { avAssetPath } from './av-media'
import { documentAssetPath } from './document-file'
import { assetPath, assetURL } from './image-asset'
import { externalProjectPath, projectAssetPath } from './project-file'
import { webAddress } from './web-links'

export type FileLocation = 'library' | 'external' | 'web' | 'missing'
export interface FileLocationInfo {
  available: boolean
  /** Only registered external links have a path to show. */
  path?: string
}

export function managedFilename(src: string) {
  return (assetPath.exec(src) ?? assetURL.exec(src) ?? avAssetPath.exec(src) ??
    documentAssetPath.exec(src) ?? projectAssetPath.exec(src))?.[1]
}

// Classify the active reference, never the original URL kept on an offline
// copy. A missing file still has a location and can be found by either filter.
export function fileLocation(src: unknown): Exclude<FileLocation, 'missing'> | undefined {
  if (typeof src !== 'string') return
  if (externalProjectPath.test(src)) return 'external'
  if (managedFilename(src)) return 'library'
  if (webAddress(src)) return 'web'
}
