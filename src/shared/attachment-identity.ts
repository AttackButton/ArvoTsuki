import { avAssetPath } from './av-media'
import { documentAssetPath } from './document-file'
import { assetPath } from './image-asset'
import { isLibraryId } from './note-link'

// An original implicitly uses its existing filename UUID. Only an independent
// copy needs an explicit identity distinct from the bytes it references.
export function attachmentId(src: string, documentId?: string | null): string | undefined {
  if (typeof src !== 'string') return
  const filename = (assetPath.exec(src) ?? documentAssetPath.exec(src) ?? avAssetPath.exec(src))?.[1]
  if (!filename) return
  if (documentId == null) return filename.slice(0, 36)
  if (isLibraryId(documentId)) return documentId.toLowerCase()
}
