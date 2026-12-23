import { useEffect, useState } from 'react'
import type { DesktopAPI, TreeItem } from '../shared/api'
import type { ChangedLinkPage, LinkIndexUpdate } from '../shared/link-occurrences'
import { parseDocument } from '../editor/codec'
import { documentReferences } from '../editor/link-occurrences'
import { documentAnchors } from '../editor/heading-anchors'

type IndexAPI = Pick<DesktopAPI, 'changedLinkPages' | 'indexLinkPages' | 'readPage'>

export async function indexPage(api: Pick<DesktopAPI, 'readPage'>, change: ChangedLinkPage): Promise<LinkIndexUpdate> {
  try {
    const snapshot = await api.readPage(change.id)
    const doc = parseDocument(snapshot.markdown)
    return { ...change, page: { id: change.id, revision: snapshot.revision,
      ...documentReferences(doc), anchors: documentAnchors(doc) } }
  } catch {
    return { ...change, page: null }
  }
}

/** The Main process owns the index. Use the same rich-text parser as an open note
 * for changed files so unsupported blocks, tables and literal links agree exactly. */
export async function refreshLinkIndex(api: IndexAPI, ids?: string[], canceled = () => false) {
  const changes = await api.changedLinkPages(ids)
  for (let start = 0; start < changes.length && !canceled(); start += 4) {
    const batch = await Promise.all(changes.slice(start, start + 4).map(change => indexPage(api, change)))
    if (!canceled()) await api.indexLinkPages(batch)
  }
}

export function useLinkIndex(api: IndexAPI & Pick<DesktopAPI, 'onLinkFilesChanged'>, items: TreeItem[], enabled: boolean, panelOpen: boolean) {
  const [generation, setGeneration] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!enabled) return
    let disposed = false, running = false, all = true
    const ids = new Set<string>()
    let timer: number
    async function refresh() {
      if (running || disposed) return
      running = true
      const requested = all ? undefined : [...ids]
      all = false
      ids.clear()
      try {
        await refreshLinkIndex(api, requested, () => disposed)
        if (!disposed) {
          setError('')
          setGeneration(value => value + 1)
        }
      } catch (e) {
        if (!disposed) setError(e instanceof Error ? e.message : String(e))
      } finally {
        running = false
        if (!disposed && (all || ids.size)) schedule()
      }
    }
    function schedule() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { void refresh() }, 100)
    }
    function full() { all = true; schedule() }
    const stop = api.onLinkFilesChanged(changed => {
      if (changed) for (const id of changed) ids.add(id)
      else all = true
      schedule()
    })
    window.addEventListener('focus', full)
    void refresh()
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', full)
      stop()
    }
  }, [api, items, enabled, panelOpen])
  return { generation, error }
}
