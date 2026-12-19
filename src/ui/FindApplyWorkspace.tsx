import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { clearSearchMatches, showSearchMatches } from '../editor/search'
import { DEFAULT_TEXT_COLOR, hexColor } from '../editor/schema'
import type { DesktopAPI, Preferences, SearchPeriod, SearchScope, TreeItem } from '../shared/api'
import type { FindApplyRequest } from '../shared/find-apply'
import { FindApplyPanel } from './FindApplyPanel'
import { applyFindBatch, canShowFindHits, markerFilterChanged, previewFindApply, type OccurrenceTarget, type SearchBatch } from './find-apply-pages'
import type { FormatResult } from './format-pages'
import type { PageSession } from './PageSession'
import type { Tag } from '../shared/tags'

export interface FindApplyInitial { term: string; scope: SearchScope; period: SearchPeriod }
interface Props {
  api: DesktopAPI
  items: TreeItem[]
  tags?: Tag[]
  prefs: Preferences
  session: PageSession | null
  sessions: Map<string, PageSession>
  folderId: string | null
  initial: FindApplyInitial
  navigateTo(id: string, arrived: () => void): void
  exclusive(task: () => Promise<void>): Promise<void>
  result(value: FormatResult): void
  close(): void
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function FindApplyWorkspace({ api, items, tags, prefs, session, sessions, folderId, initial,
  navigateTo, exclusive, result, close }: Props) {
  const [batch, setBatch] = useState<(SearchBatch & { tagsAtScan?: Tag[] }) | null>(null)
  const [shown, setShown] = useState<OccurrenceTarget | null>(null)
  const lastReveal = useRef<OccurrenceTarget | null>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => { current.current?.abort(); current.current = null }, [])

  useEffect(() => {
    if (batch?.request.scope.tagFilter && batch.tagsAtScan !== tags) {
      setBatch(null)
      setShown(null)
      setError(t('As tags mudaram. Gere uma nova prévia.'))
      return
    }
    if (batch && markerFilterChanged(batch, prefs.listFormat, prefs.listMarkersByLevel)) {
      setBatch(null)
      setShown(null)
      setError(t('Os estilos de lista mudaram. Gere uma nova prévia.'))
      return
    }
    const page = batch?.pages.find(page => page.id === session?.id)
    if (!session || !page?.hits.length) return
    const { editor } = session
    const doc = editor.state.doc
    let active = true
    const clear = () => clearSearchMatches(editor)
    const reveal = shown?.pageId === page.id
    void canShowFindHits(page, session).then(valid => {
      if (!active || editor.isDestroyed || doc !== editor.state.doc) return
      if (valid) {
        const select = reveal && lastReveal.current !== shown
        if (select) { editor.view.focus(); lastReveal.current = shown }
        showSearchMatches(editor, page.hits, reveal ? shown.index : -1, select, 'find-apply-hit')
      } else if (reveal) setError(t('A nota mudou desde a prévia. Gere uma nova prévia para mostrar o trecho.'))
    }).catch(err => { if (active) setError(message(err)) })
    editor.on('update', clear)
    return () => { active = false; editor.off('update', clear); clear() }
  }, [session, batch, shown, prefs.listFormat, prefs.listMarkersByLevel, tags])

  function invalidate() {
    current.current?.abort()
    current.current = null
    setBatch(null)
    setShown(null)
    setBusy(false)
    setProgress('')
    setError('')
  }
  function start() {
    const controller = new AbortController()
    current.current?.abort()
    current.current = controller
    setError('')
    setBusy(true)
    setProgress(t('Preparando…'))
    return { controller, context: {
      api, sessions, format: prefs.listFormat, listMarkersByLevel: prefs.listMarkersByLevel,
      progress: (value: string) => { if (current.current === controller) setProgress(value) },
    } }
  }
  function finish(controller: AbortController) {
    if (controller !== current.current) return
    current.current = null
    setBusy(false)
    setProgress('')
  }
  async function scan(request: FindApplyRequest) {
    setBatch(null)
    setShown(null)
    const { controller, context } = start()
    try {
      const preview = await previewFindApply(context, request, controller.signal)
      if (current.current === controller) setBatch(request.scope.tagFilter ? { ...preview, tagsAtScan: tags } : preview)
    } catch (err) {
      if (current.current === controller) setError(controller.signal.aborted ? t('Busca cancelada.') : message(err))
    } finally { finish(controller) }
  }
  function apply(target?: OccurrenceTarget) {
    if (!batch || busy) return
    const scope = batch.request.scope
    if (scope.kind === 'tabs') {
      const open = new Set(prefs.openPageIds)
      if (scope.ids.length !== open.size || scope.ids.some(id => !open.has(id))) {
        invalidate()
        setError(t('As abas abertas mudaram. Gere uma nova prévia.'))
        return
      }
    }
    void exclusive(async () => {
      const { controller, context } = start()
      try {
        const changes = await applyFindBatch(context, batch, target, controller.signal)
        result(changes)
        setBatch(null)
        setShown(null)
      } catch (err) { setError(message(err)) }
      finally { finish(controller) }
    })
  }
  return <FindApplyPanel items={items} tags={tags} shortcuts={prefs.shortcuts} pageId={session?.id ?? null} folderId={folderId}
    openPageIds={prefs.openPageIds ?? []} initial={initial} preview={batch} lastHighlight={prefs.lastHighlight}
    lastTextColor={hexColor(session?.editor.getAttributes('textStyle').color ?? '') || DEFAULT_TEXT_COLOR}
    busy={busy} progress={progress} error={error} scan={scan} invalidate={invalidate}
    cancel={() => current.current?.abort()} close={close} apply={apply}
    reveal={(pageId, index) => navigateTo(pageId, () => setShown({ pageId, index }))} />
}
