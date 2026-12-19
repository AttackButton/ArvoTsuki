import { t } from '../i18n'
import { EditorState } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { parseDocument, serializeMarkdown } from '../editor/codec'
import { applyOccurrences, findOccurrences } from '../editor/find-apply'
import { largeRemoval } from '../editor/large-removal'
import type { DesktopAPI } from '../shared/api'
import type { ListFormat } from '../shared/list-format'
import {
  FIND_LIMITS, normalizeFindQuery, validateFindQuery, type FindApplyQuery, type FindApplyRequest,
  type FindOccurrence, type FindPreview, type FindPreviewPage,
} from '../shared/find-apply'
import type { FormatResult } from './format-pages'
import type { PageSession } from './PageSession'

interface Context {
  api: Pick<DesktopAPI, 'readPageForSearch' | 'listSearchCandidates' | 'savePage'>
  sessions: Map<string, PageSession>
  format: ListFormat
  listMarkersByLevel: boolean
  progress(message: string): void
}
interface PreviewPage extends FindPreviewPage {
  revision: string
  draftHash?: string
  liveDoc?: WeakRef<PMNode>
}
export interface SearchBatch extends FindPreview {
  request: FindApplyRequest
  format: ListFormat
  listMarkersByLevel: boolean
  pages: PreviewPage[]
}
const encoder = new TextEncoder()
const bytes = (value: string) => encoder.encode(value).byteLength
const detail = (err: unknown) => err instanceof Error ? err.message : String(err)
const stale = () => Error(t('A nota mudou desde a prévia. Gere uma nova prévia.'))
const budgetError = () => Error(t('O lote excede 32 MiB de alterações e dados de desfazer. Reduza o alcance.'))
const breathe = () => new Promise<void>(resolve => setTimeout(resolve, 0))
async function fingerprint(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Preview uses drafts without forcing a save. The disk revision and optional
// draft fingerprint allow natural autosave or reopening the same draft later.
async function source({ api, sessions }: Context, id: string) {
  const before = sessions.get(id)?.writer.baseRevision
  let disk = await api.readPageForSearch(id)
  let session = sessions.get(id)
  // A queued autosave may finish while the read is returning to the renderer.
  if (session && before !== session.writer.baseRevision && disk.revision !== session.writer.baseRevision) {
    disk = await api.readPageForSearch(id)
    session = sessions.get(id)
  }
  if (session && session.writer.baseRevision !== disk.revision) throw stale()
  const state = session?.editor.state ?? EditorState.create({ doc: parseDocument(disk.markdown) })
  const dirty = !!session && session.writer.savedRevision === null
  if (dirty && state.doc.content.size > FIND_LIMITS.pageBytes) throw Error(t('O rascunho excede 4 MiB.'))
  const markdown = dirty ? serializeMarkdown(state.doc) : disk.markdown
  if (dirty && bytes(markdown) > FIND_LIMITS.pageBytes) throw Error(t('O rascunho excede 4 MiB.'))
  return { session, state, dirty, markdown, revision: disk.revision }
}

function prepare(page: Awaited<ReturnType<typeof source>>, query: FindApplyQuery, hits: FindOccurrence[], budget: number) {
  const applicable = hits.filter(hit => !hit.manual)
  if (!applicable.length) return
  const originalBytes = bytes(page.markdown)
  if (query.action.kind === 'replace') {
    const sizes = query.terms.map(term => bytes(term.replace))
    const added = applicable.reduce((sum, hit) => sum + sizes[hit.termIndex] - bytes(hit.before), 0)
    if (originalBytes + added > FIND_LIMITS.batchBytes) throw budgetError()
  }
  const tr = applyOccurrences(page.state, query, applicable)
  if (!tr.docChanged || tr.doc.eq(page.state.doc)) return
  const markdown = serializeMarkdown(tr.doc)
  const cost = originalBytes + bytes(markdown)
  if (cost > budget) throw budgetError()
  return { tr, markdown, cost }
}

export async function previewFindApply(context: Context, input: FindApplyRequest, signal: AbortSignal): Promise<SearchBatch> {
  signal.throwIfAborted()
  const query = normalizeFindQuery(input.query)
  const invalid = validateFindQuery(query)
  if (invalid) throw Error(invalid)
  const request = { ...input, query }
  const batch: SearchBatch = { request, format: context.format, listMarkersByLevel: context.listMarkersByLevel,
    pages: [], total: 0, incomplete: false, issues: [] }
  let remaining: number = FIND_LIMITS.batchBytes
  let previewBytes = 0
  const candidates = await context.api.listSearchCandidates(request.scope, request.period)
  function problem(message: string) {
    batch.incomplete = true
    if (batch.issues.length < 100) batch.issues.push(message)
    else if (batch.issues.length === 100) batch.issues.push(t('Outros avisos foram omitidos. Reduza o alcance.'))
  }
  for (const [i, item] of candidates.entries()) {
    signal.throwIfAborted()
    context.progress(t('Pesquisando') + ' ' + (i + 1) + ' de ' + candidates.length + ' — ' + item.name)
    try {
      const page = await source(context, item.id)
      signal.throwIfAborted()
      const left = FIND_LIMITS.batchHits - batch.total
      const limit = Math.min(FIND_LIMITS.pageHits, Math.max(1, left))
      const { hits, truncated } = findOccurrences(page.state.doc, query, batch.format, limit, batch.listMarkersByLevel)
      if (left === 0 && hits.length) {
        problem(t('O lote excede 10.000 ocorrências. Reduza o alcance.'))
        break
      }
      if (truncated) problem(item.path + (limit < FIND_LIMITS.pageHits
        ? ' ' + t('— O lote excede 10.000 ocorrências.') : ' ' + t('— A nota excede 1.000 ocorrências.')))
      if (hits.length || request.scope.kind === 'tabs') {
        previewBytes += hits.reduce((size, hit) => size + 128 + 2 * (hit.before.length +
          (hit.prefix?.length ?? 0) + (hit.suffix?.length ?? 0)), 0)
        if (previewBytes > FIND_LIMITS.batchBytes) { problem(t('A prévia excede 32 MiB. Reduza o alcance.')); break }
        // A JS substring can keep the entire source passage alive. Retain
        // only the measured preview text when we advance to another note.
        batch.pages.push({ id: item.id, name: item.name, path: item.path, hits: structuredClone(hits), revision: page.revision,
          draftHash: page.dirty ? await fingerprint(page.markdown) : undefined,
          liveDoc: page.session ? new WeakRef(page.state.doc) : undefined })
        batch.total += hits.length
      }
      if (hits.length && !batch.incomplete) {
        const change = prepare(page, query, hits, remaining)
        remaining -= change?.cost ?? 0
      }
    } catch (err) {
      signal.throwIfAborted()
      problem(item.path + ' — ' + detail(err))
    }
    // Native IPC already yields while reading. Also give rendering and
    // cancellation a turn after CPU work on each page.
    await breathe()
  }
  signal.throwIfAborted()
  return batch
}

export async function canShowFindHits(page: PreviewPage, session: PageSession) {
  if (page.id !== session.id || session.editor.isDestroyed) return false
  const doc = session.editor.state.doc
  if (page.liveDoc?.deref() === doc) return true
  if (!page.draftHash) return session.writer.savedRevision === page.revision
  if (doc.content.size > FIND_LIMITS.pageBytes) return false
  return await fingerprint(serializeMarkdown(doc)) === page.draftHash
}

async function verify(context: Context, planned: PreviewPage) {
  const page = await source(context, planned.id)
  if (planned.draftHash ? await fingerprint(page.markdown) !== planned.draftHash :
    (page.dirty || page.revision !== planned.revision)) throw stale()
  return page
}

export type OccurrenceTarget = { pageId: string; index: number }

export function markerFilterChanged(batch: SearchBatch, format: ListFormat, byLevel: boolean) {
  const { filter } = batch.request.query
  if ((filter.kind !== 'bullet' && filter.kind !== 'number') || !filter.style) return false
  if (byLevel !== batch.listMarkersByLevel) return true
  const key = filter.kind === 'bullet' ? 'bullets' : 'numbers'
  const before = batch.format[key], after = format[key]
  return byLevel
    ? before.length !== after.length || before.some((style, i) => style !== after[i])
    : before[0] !== after[0]
}

export async function applyFindBatch(context: Context, batch: SearchBatch, target: OccurrenceTarget | undefined,
  signal: AbortSignal): Promise<FormatResult> {
  if (!target && batch.incomplete) throw Error(t('A prévia está incompleta. Reduza o alcance antes de aplicar a todas.'))
  if (markerFilterChanged(batch, context.format, context.listMarkersByLevel))
    throw Error(t('Os estilos de lista mudaram. Gere uma nova prévia.'))
  const result: FormatResult = { changed: 0, errors: [], undo: [] }
  const { scope, period } = batch.request
  const currentIds = scope.tagFilter || scope.kind === 'folder' || scope.kind === 'notebook' || scope.kind === 'custom'
    ? new Set((await context.api.listSearchCandidates(scope, period)).map(item => item.id)) : null
  const pages = target ? batch.pages.filter(page => page.id === target.pageId) : batch.pages
  let remaining: number = FIND_LIMITS.batchBytes
  for (const [i, planned] of pages.entries()) {
    if (signal.aborted) break
    const hits = target ? planned.hits.slice(target.index, target.index + 1) : planned.hits
    if (!hits.some(hit => !hit.manual)) continue
    if (currentIds && !currentIds.has(planned.id)) {
      result.errors.push(planned.path + ' ' + t('— A nota saiu dos locais escolhidos desde a prévia.'))
      continue
    }
    context.progress(t('Aplicando') + ' ' + (i + 1) + ' de ' + pages.length + ' — ' + planned.name)
    try {
      let page = await verify(context, planned)
      if (signal.aborted) break
      if (page.session) {
        await page.session.flushMedia()
        await page.session.writer.flush()
        page = await verify(context, planned)
      }
      const change = prepare(page, batch.request.query, hits, remaining)
      if (!change || signal.aborted) continue
      // Applying a replacement to all matches can affect unopened notes too.
      // Back up each verified original inside the same serialized save.
      const protect = batch.request.query.action.kind === 'replace' && (!target || largeRemoval(change.tr, false))
      const revision = page.session
        ? await page.session.writeTransaction(change.tr, change.markdown, page.revision, protect)
        : await context.api.savePage(planned.id, change.markdown, page.revision, protect)
      remaining -= change.cost
      result.changed++
      result.undo.push({ item: { id: planned.id, name: planned.name }, markdown: page.markdown, revision,
        bookmark: page.session && !page.session.editor.isDestroyed ? page.state.selection.getBookmark() : undefined })
    } catch (err) { result.errors.push(planned.path + ' — ' + detail(err)) }
    await breathe()
  }
  if (signal.aborted) result.errors.push(t('Operação cancelada. As notas já gravadas podem ser desfeitas.'))
  return result
}
