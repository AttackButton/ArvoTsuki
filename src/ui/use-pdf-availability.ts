import { useEffect, useState } from 'react'
import { onReadingChange } from '../editor/attachment-reading'
import { documentReferences } from '../editor/link-occurrences'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { pdfDestination, type PdfDestination } from '../shared/pdf-link'
import type { PageSession } from './PageSession'
import { pdfLocations } from './pdf-locations'
import { useLinkIndex } from './use-link-index'

// Status is only a decoration. Click and preview resolve again, even when an
// older snapshot still shows a broken link after undo or paste.
export function usePdfAvailability(api: DesktopAPI, items: TreeItem[], sessions: Map<string, PageSession>,
  visible: PageSession[], headerRevision?: number) {
  const [citations, setCitations] = useState(new Map<string, PdfDestination>())
  const [unavailable, setUnavailable] = useState(new Map<string, string>())
  useEffect(() => {
    let previous: string | undefined
    function changed() {
      const links = new Map<string, PdfDestination>()
      const cards = []
      for (const { editor, id } of visible) {
        if (editor.isDestroyed) continue
        const refs = documentReferences(editor.state.doc)
        if (refs.pdfCards.length) cards.push([id, refs.pdfCards])
        for (const { href } of refs.links) {
          const dest = pdfDestination(href)
          if (dest) links.set(href, dest)
        }
      }
      const signature = links.size ? JSON.stringify([[...links.keys()], cards]) : ''
      if (signature === previous) return
      previous = signature
      setCitations(links)
    }
    changed()
    for (const { editor } of visible) editor.on('update', changed)
    return () => { for (const { editor } of visible) editor.off('update', changed) }
  }, [visible])
  const { generation } = useLinkIndex(api, items, !!citations.size, false)
  useEffect(() => {
    if (!generation || !citations.size) return
    let timer: number, request = 0
    function schedule() {
      const job = ++request
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        const errors = new Map<string, string>()
        try {
          const locate = await pdfLocations(api, sessions)
          if (job !== request) return
          await Promise.all([...citations].map(async ([href, dest]) => {
            try { await locate(dest) }
            catch (e) { errors.set(href, e instanceof Error ? e.message : String(e)) }
          }))
        } catch { return } // A failed index query says nothing about a particular citation.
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
  }, [api, sessions, items, citations, generation, headerRevision])
  return unavailable
}
