import { useEffect, useState } from 'react'
import { onReadingChange } from '../editor/attachment-reading'
import { documentReferences } from '../editor/link-occurrences'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { readingKey } from '../shared/link-occurrences'
import { pdfDestination, type PdfDestination } from '../shared/pdf-link'
import type { PageSession } from './PageSession'
import { queryAttachmentCards, type CardSnapshot, type CountOptions } from './attachment-cards'
import { pdfLocations } from './pdf-locations'
import { useLinkIndex } from './use-link-index'

export function useAttachmentAvailability(api: DesktopAPI, items: TreeItem[], sessions: Map<string, PageSession>,
  visible: PageSession[], counts: CountOptions, headerRevision?: number) {
  const [{ citations, pdfCards, mediaCards }, setReferences] = useState({
    citations: new Map<string, PdfDestination>(), pdfCards: false, mediaCards: false,
  })
  const [cards, setCards] = useState<CardSnapshot>()
  const [unavailable, setUnavailable] = useState(new Map<string, string>())
  useEffect(() => {
    let previous: string | undefined
    function changed() {
      const links = new Map<string, PdfDestination>()
      const pdfs = [], media = []
      for (const { editor, id } of visible) {
        if (editor.isDestroyed) continue
        const refs = documentReferences(editor.state.doc)
        // A change of position or heading alone doesn't require a library query.
        if (refs.pdfCards.length) pdfs.push([id, refs.pdfCards.map(readingKey)])
        const local = refs.mediaCards.filter(card => counts[card.kind])
        if (local.length) media.push([id, local.map(readingKey)])
        for (const { href } of refs.links) {
          const dest = pdfDestination(href)
          if (dest) links.set(href, dest)
        }
      }
      const pdfCards = !!links.size || counts.pdf && !!pdfs.length
      const signature = JSON.stringify([[...links.keys()], pdfCards && pdfs, media])
      if (signature === previous) return
      previous = signature
      setReferences({ citations: links, pdfCards, mediaCards: !!media.length })
    }
    changed()
    for (const { editor } of visible) editor.on('update', changed)
    return () => { for (const { editor } of visible) editor.off('update', changed) }
  }, [visible, counts])
  const { generation } = useLinkIndex(api, items, pdfCards || mediaCards, false)
  useEffect(() => {
    if (!generation || !pdfCards && !mediaCards) { setCards(undefined); return }
    let timer: number, request = 0
    function schedule() {
      const job = ++request
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        const snapshot = queryAttachmentCards(api, sessions, { pdfCards, mediaCards })
        try {
          const result = await snapshot
          if (job !== request) return
          setCards(result)
        } catch {
          if (job === request) setCards(undefined)
          return
        }
        if (!citations.size) return
        const errors = new Map<string, string>()
        try {
          const locate = await pdfLocations(api, sessions, snapshot)
          if (job !== request) return
          await Promise.all([...citations].map(async ([href, dest]) => {
            try { await locate(dest) }
            catch (e) { errors.set(href, e instanceof Error ? e.message : String(e)) }
          }))
        } catch { return }
        if (job === request) setUnavailable(errors)
      }, 80)
    }
    schedule()
    const readings = new Set([...citations.values()].map(dest => dest.reading))
    const stop = [...readings].map(id => onReadingChange(id, schedule))
    return () => {
      request++
      window.clearTimeout(timer)
      stop.forEach(dispose => dispose())
    }
  }, [api, sessions, items, citations, generation, headerRevision, pdfCards, mediaCards])
  return { unavailable, cards }
}
