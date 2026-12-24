import type { Editor } from '@tiptap/core'

export type DocumentOccurrence = { readonly snippet?: string; show(jump: boolean): void }
export type DocumentSearch = {
  clearActive(): void
  closeLocal(): void
} & ({
  kind: 'markdown'
  search(term: string, signal: AbortSignal): DocumentOccurrence[]
} | {
  kind: 'pdf'
  search(term: string, signal: AbortSignal, partial: () => void): Promise<DocumentOccurrence[]>
})

// A result belongs to an open occurrence, not to its file. Two cards may
// refer to the same original but have different scroll positions or drafts.
const documents = new WeakMap<HTMLElement, DocumentSearch>()
let internal: HTMLElement | undefined
export const documentSearchEvent = 'document-search-changed'

function changed(root: HTMLElement) {
  root.dispatchEvent(new Event(documentSearchEvent, { bubbles: true }))
}

export function registerDocumentSearch(root: HTMLElement, target: DocumentSearch) {
  documents.set(root, target)
  changed(root)
  return {
    changed: () => changed(root),
    destroy() {
      if (documents.get(root) !== target) return
      if (internal === root) internal = undefined
      documents.delete(root)
      changed(root)
    },
  }
}

export function documentSearch(root: HTMLElement) { return documents.get(root) }

export function setInternalSearch(root: HTMLElement, open: boolean) {
  if (open) {
    if (internal === root) return
    if (internal) documents.get(internal)?.closeLocal()
    internal = root
  } else {
    if (internal !== root) return
    internal = undefined
  }
  changed(root)
}

export function hasInternalSearch(editor: Editor) {
  return !!internal && !editor.isDestroyed && editor.view.dom.contains(internal)
}

export function closeInternalSearch(editor: Editor) {
  if (internal && hasInternalSearch(editor)) documents.get(internal)?.closeLocal()
}
