import { fileExtension, safeExtensionPattern } from './file-associations'
import { avAssetPath } from './av-media'
import { documentAssetPath } from './document-file'
import { assetPath, assetURL } from './image-asset'
import { libraryDestination } from './note-link'
import { linkPrefixPattern } from './link-scheme'

export type ProjectImport = 'ask' | 'link' | 'copy'
export type ProjectInfo = {
  src?: string
  width?: number
  height?: number
  partial?: boolean
  levels?: number
  size?: number
  icon?: string
}

// Copied documents, images and AV keep their own codecs and readers. Links
// always use the opaque project ID, even for formats with a built-in reader.
const native = 'png|jpg|jpeg|webp|gif|svg|pdf|md|markdown|txt|mp4|webm|mkv|mp3|m4a'
const nativeExtension = new RegExp('^(?:' + native + ')$')
const prefix = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.'
export const projectAssetPath = new RegExp('^\\.\\./assets/(' + prefix + '(?!(?:' + native + ')$)' + safeExtensionPattern + ')$')
export const externalProjectPath = new RegExp('^' + linkPrefixPattern + 'project/(' + prefix + safeExtensionPattern + ')$')

export function projectSource(src: unknown): boolean {
  return typeof src === 'string' && (projectAssetPath.test(src) || externalProjectPath.test(src))
}

// Only local files can create project cards. An HTTPS URL remains a web link.
export function projectExtension(src: string) {
  if (typeof src !== 'string') return
  const linked = externalProjectPath.exec(src)?.[1]
  if (linked) return fileExtension(linked)
  const ext = fileExtension(src)
  if (ext && !nativeExtension.test(ext)) return ext
}

export function canShowInFolder(src: string): boolean {
  if (typeof src !== 'string') return false
  const destination = libraryDestination(src)
  if (destination) return destination.kind !== 'notebook'
  return assetPath.test(src) || assetURL.test(src) || avAssetPath.test(src) || documentAssetPath.test(src) || projectSource(src)
}
