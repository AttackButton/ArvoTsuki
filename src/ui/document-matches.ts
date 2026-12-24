import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { useLayoutEffect, useMemo, useReducer, useState } from 'react'
import { documentSearch, documentSearchEvent, hasInternalSearch,
  type DocumentOccurrence, type DocumentSearch } from '../editor/document-search'
import type { SearchMatch } from '../editor/search'
import type { FileLocation } from '../shared/file-location'
import { locationCandidate, type SearchKind } from '../shared/search-content'

interface Card { from: number; to: number; root: HTMLElement; target: DocumentSearch }
export type LocalMatch = SearchMatch & { inner?: { card: Card; occurrence: DocumentOccurrence } }

function openCards(editor: Editor, doc: PMNode, kinds: SearchKind[], location?: FileLocation) {
  const cards: Card[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'documentFile' || !locationCandidate(node.attrs.src, location)) return
    const figure = editor.view.nodeDOM(pos)
    const root = figure instanceof Element && figure.querySelector<HTMLElement>('.document-preview')
    if (!root || root.hidden) return
    const target = documentSearch(root)
    if (!target || kinds.length && !kinds.includes('file') && !kinds.includes(target.kind === 'pdf' ? 'pdf' : 'text')) return
    cards.push({ from: pos, to: pos + node.nodeSize, root, target })
  })
  return cards
}

// Keep the note's selection and decorations in its own coordinate space.
// Each nested editor owns its own highlights and maps navigation to its view.
export function useDocumentMatches(editor: Editor | null, doc: PMNode | null, local: boolean, text: string,
  kinds: SearchKind[], location: FileLocation | undefined, retry: number) {
  const [revision, changed] = useReducer(n => n + 1, 0)
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed || !local) return
    const root = editor.view.dom
    root.addEventListener(documentSearchEvent, changed)
    return () => root.removeEventListener(documentSearchEvent, changed)
  }, [editor, local])
  const paused = !!(local && editor && hasInternalSearch(editor))
  const request = useMemo(() => {
    if (!local || paused || !text || !doc || !editor || editor.isDestroyed) return
    const cards = openCards(editor, doc, kinds, location)
    if (cards.length) return { cards, text }
  }, [editor, doc, local, paused, text, kinds, location, revision, retry])
  const [results, setResults] = useState<{
    request: NonNullable<typeof request>; hits: LocalMatch[]; pending: boolean; partial: boolean
  }>()
  useLayoutEffect(() => {
    if (!request) { setResults(undefined); return }
    const controller = new AbortController()
    const { signal } = controller
    const hits: LocalMatch[] = []
    const pdfs = request.cards.filter(card => card.target.kind === 'pdf')
    const markdown = request.cards.filter(card => card.target.kind === 'markdown')
    let partial = false
    const incomplete = () => { partial = true }
    function add(card: Card, occurrences: DocumentOccurrence[]) {
      for (const occurrence of occurrences) hits.push({
        from: card.from, to: card.to, card: true, inner: { card, occurrence },
        get snippet() { return occurrence.snippet },
      })
    }
    // Avoid creating thousands of decorations for the first keystroke.
    // The note itself still responds immediately.
    const decorate = markdown.length ? window.setTimeout(() => {
      for (const card of markdown) {
        if (card.target.kind === 'markdown') add(card, card.target.search(request.text, signal))
      }
      setResults({ request, hits: hits.slice(), pending: !!pdfs.length, partial })
    }, 100) : undefined
    if (!markdown.length) setResults({ request, hits: [], pending: true, partial })
    // Wait out typing before reading pages. One scan at a time bounds OCR
    // work even if the note has many open PDFs.
    const timer = pdfs.length ? window.setTimeout(async () => {
      for (const card of pdfs) {
        try {
          const matches = await card.target.search(request.text, signal, incomplete)
          if (signal.aborted) return
          add(card, matches)
        } catch { incomplete() }
        if (signal.aborted) return
        setResults({ request, hits: hits.slice(), pending: card !== pdfs.at(-1), partial })
      }
    }, 180) : undefined
    return () => {
      window.clearTimeout(decorate)
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [request])
  return { paused, waiting: !!request && request !== results?.request,
    results: results?.request === request ? results : undefined }
}
