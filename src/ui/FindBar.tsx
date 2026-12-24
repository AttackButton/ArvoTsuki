import { getLanguage, t } from '../i18n'
import { surfaceRef } from './motion'
import { focusPaneSelection } from '../editor/selection-focus'
import { onOcrCleared, onOcrRescan } from '../editor/ocr-events'
import { resultOcrFiles, type ClearScope } from './ocr-management'
import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import type { Editor } from '@tiptap/core'
import { ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Folder, Replace, ScanText, Search, X } from 'lucide-react'
import type { DesktopAPI, PageSearchQuery, PageSearchResponse, SearchScope, TreeItem } from '../shared/api'
import { clearSearchMatches, editorMatches, editorSearchEntries, editorSearchText, showSearchMatches, type SearchMatch } from '../editor/search'
import { isOCRImage } from '../shared/image-asset'
import { isLocalPdf } from '../shared/document-file'
import { PdfSearchCache, searchPdfAttachments, type PdfSearchApi } from './search-pdf'
import { searchMatches } from '../shared/search-text'
import { headerOptions, matchingHeaders, type HeaderIndex, type HeaderSearch } from '../shared/header-index'
import { objectKinds, type SearchKind } from '../shared/search-content'
import type { FileLocation } from '../shared/file-location'
import { FiltersButton, SearchTypes, SearchTypeIcon, typeLabels } from './SearchTypes'
import { includeProperties, missingProperties, propertiesAtLocation, propertyMatches, type SearchResult } from './search-properties'
import { Tool } from './Controls'
import { LibraryLocations } from './LibraryLocations'
import { TagFilters, noTagFilter } from './TagFilters'
import { tagPath, type Tag } from '../shared/tags'
import { trail } from './Library'
import { positionSearchResult } from './reading-position'
import { revealHeadingPosition } from '../editor/heading-fold'
import { useDocumentMatches, type LocalMatch } from './document-matches'
import './find-bar.css'

type Scope = PageSearchQuery['scope']['kind']
type Period = PageSearchQuery['period']
type SearchField = Exclude<PageSearchQuery['field'], 'images' | 'pdfs'> | 'header'
export interface SearchTarget { term: string; imageSrc?: string; pdfSrc?: string; pdfPage?: number; kinds?: SearchKind[]; occurrence?: number; property?: string }
export interface FindBarHandle { collapsed: boolean; paused: boolean; expand(): void }
interface Props {
  ref?: Ref<FindBarHandle>
  editor: Editor | null
  items: TreeItem[]
  pageId: string | null
  openPageIds: string[]
  folderId?: string | null
  dirtyPage: boolean
  request: { scope: 'page' | 'library'; serial: number; tagId?: string; header?: HeaderSearch }
  tags?: Tag[]
  headers?: HeaderIndex
  searchPages: DesktopAPI['searchPages']
  attachmentLocations?: DesktopAPI['attachmentLocations']
  listCandidates?: DesktopAPI['listSearchCandidates']
  rememberScope?(scope: 'library' | 'page'): void
  enableImageOCR?: boolean
  ocrLanguages?: string
  pdfOcr?: PdfSearchApi
  cancelPageSearch?: DesktopAPI['cancelPageSearch']
  clearOcr?(scope: ClearScope): void
  openResult: (id: string, text: string, imageSrc?: string, target?: Partial<SearchTarget>) => void
  openFindApply: (term: string, scope: SearchScope, period: Period) => void
  close: () => void
}

function Highlight({ text, term }: { text: string; term: string }) {
  if (!term) return text
  const parts: React.ReactNode[] = []
  let last = 0
  for (const { from, to } of searchMatches(text, term)) {
    parts.push(text.slice(last, from), <mark key={from}>{text.slice(from, to)}</mark>)
    last = to
  }
  return <>{parts}{text.slice(last)}</>
}

function periodValue(kind: Period['kind'], date: string, end: string): Period | null {
  if (kind === 'all') return { kind }
  if (!date) return null
  if (kind === 'between') return end && end >= date ? { kind, from: date, to: end } : null
  return { kind, date }
}

const dateFormat = new Intl.DateTimeFormat(getLanguage())
const resultBatch = 50

type ResultTarget = Pick<SearchResult, 'id' | 'property' | 'pdfSrc' | 'pdfPage' | 'imageSrc' | 'occurrence'>

function resultKey(hit: ResultTarget) {
  if (hit.property) return hit.id + ':property:' + hit.property.key
  if (hit.pdfSrc) return hit.id + ':pdf:' + hit.pdfSrc + ':' + hit.pdfPage
  if (hit.imageSrc) return hit.id + ':image:' + hit.imageSrc
  return hit.id + ':' + (hit.occurrence ?? '')
}

// Scope, period and kinds are memoized independently of the search text.
// Never reuse a list from another notebook, filter or cleared search.
function sameFilters(a: PageSearchQuery, b: PageSearchQuery) {
  return a.scope === b.scope && a.period === b.period && a.field === b.field &&
    a.kinds === b.kinds && a.fileLocation === b.fileLocation
}

function initialTerm(editor: Editor | null) {
  if (!editor) return ''
  const { from, to, empty, $from, $to } = editor.state.selection
  return !empty && to - from <= 256 && $from.sameParent($to)
    ? editor.state.doc.textBetween(from, to, '\n', ' ').trim() : ''
}

export function FindBar({ ref, editor, pageId, openPageIds, folderId, dirtyPage, items, tags, headers, searchPages,
  attachmentLocations, listCandidates, rememberScope, enableImageOCR, pdfOcr, ocrLanguages, cancelPageSearch, clearOcr, request, openResult, openFindApply, close }: Props) {
  const [pdfRevision, setPdfRevision] = useState(0)
  const pdfCache = useMemo(() => new PdfSearchCache(), [pdfOcr, ocrLanguages, pdfRevision])
  const input = useRef<HTMLInputElement>(null)
  const resultList = useRef<HTMLUListElement>(null)
  const panelId = useId()
  const [collapsed, setCollapsed] = useState(false)
  const [term, setTerm] = useState(() => request.header ? request.header.value ?? '' : request.tagId ? '' : initialTerm(editor))
  const [tagFilter, setTagFilter] = useState(() => request.tagId ? { ...noTagFilter, ids: [request.tagId] } : noTagFilter)
  const [scope, setScope] = useState<Scope>(editor ? request.scope : 'library')
  const [advanced, setAdvanced] = useState(!!(request.tagId || request.header))
  const [typeFilters, setKinds] = useState<SearchKind[]>([])
  const [storage, setStorage] = useState<FileLocation>()
  const kinds = objectKinds(typeFilters, storage)
  const [selectedField, setField] = useState<SearchField>(request.header ? 'header' : 'both')
  const field = !headers && selectedField === 'header' ? 'both' : selectedField
  const [headerKey, setHeaderKey] = useState(request.header?.key ?? '')
  const [material, setMaterial] = useState(request.header?.material)
  const [headerExact, setHeaderExact] = useState(request.header?.value !== undefined)
  const [headerValue, setHeaderValue] = useState('')
  const [period, setPeriod] = useState<Period['kind']>('all')
  const [date, setDate] = useState('')
  const [end, setEnd] = useState('')
  const [locations, setLocations] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [lastOpened, setLastOpened] = useState<string>()
  const [limit, setLimit] = useState(resultBatch)
  const [retry, setRetry] = useState(0)

  useEffect(() => onOcrRescan(pdf => {
    if (pdf && pdfOcr) setPdfRevision(n => n + 1)
    if (!pdf && enableImageOCR) setRetry(n => n + 1)
  }), [pdfOcr, enableImageOCR])
  // A running query must not immediately refill a cache the user just cleared.
  useEffect(() => onOcrCleared(() => { if (pdfOcr || enableImageOCR) close() }), [pdfOcr, enableImageOCR, close])

  // The user may have moved or restored the file in another application.
  useEffect(() => {
    if (storage !== 'missing') return
    const refresh = () => setRetry(n => n + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [storage])

  const subscribe = useCallback((notify: () => void) => {
    editor?.on('update', notify)
    return () => { editor?.off('update', notify) }
  }, [editor])
  const doc = useSyncExternalStore(subscribe, () => editor?.state.doc ?? null)
  const text = term.trim()
  const headerOnly = field === 'header'
  const byType = kinds.length > 0
  const local = storage !== 'missing' && scope === 'page' && !!editor && !headerOnly && field !== 'name' &&
    !headerKey && !tagFilter.ids.length && period === 'all'
  const { paused, waiting: waitingForCards, results: documents } = useDocumentMatches(editor, doc, local, text, kinds, storage, retry)
  const wasPaused = useRef(false)
  useEffect(() => {
    if (wasPaused.current && !paused) input.current?.focus({ preventScroll: true })
    wasPaused.current = paused
  }, [paused])
  const textHits = useMemo(() => local && doc && (text || byType) ? editorMatches(doc, text, kinds, undefined, storage) : [],
    [local, doc, text, kinds, byType, storage])
  const allowOCR = enableImageOCR && (!storage || storage === 'library')
  const imageDoc = allowOCR && (local || dirtyPage) ? doc : null
  const images = useMemo(() => {
    const list: { from: number; to: number; imageSrc: string }[] = []
    imageDoc?.descendants((node, pos) => {
      if (node.type.name === 'image' && isOCRImage(node.attrs.src))
        list.push({ from: pos, to: pos + node.nodeSize, imageSrc: node.attrs.src })
    })
    return list
  }, [imageDoc])
  const availablePage = !!editor
  useEffect(() => {
    setCollapsed(false)
    setScope(!request.header && request.scope === 'page' && availablePage ? 'page' : 'library')
    if (request.header || request.tagId) {
      setAdvanced(true)
      setKinds([])
      setStorage(undefined)
      setTerm(request.header?.value ?? '')
      setPeriod('all')
      setDate('')
      setEnd('')
      setLocations([])
      setHeaderKey(request.header?.key ?? '')
      setMaterial(request.header?.material)
      setHeaderExact(request.header?.value !== undefined)
      setHeaderValue('')
      setTagFilter(!request.header && request.tagId ? { ...noTagFilter, ids: [request.tagId] } : noTagFilter)
      setField(request.header ? 'header' : 'both')
    }
    setIndex(0)
    input.current?.focus()
    input.current?.select()
  }, [request.serial, request.scope]) // A result can open a different page while this search stays active.
  useEffect(() => {
    if (!availablePage && scope === 'page') setScope('library')
  }, [availablePage, scope])
  useEffect(() => {
    if (local && !paused && editor) return () => { if (!editor.isDestroyed) clearSearchMatches(editor) }
  }, [local, paused, editor])

  const folder = useMemo(() => trail(items, folderId ?? null), [items, folderId])
  const folderPath = '/' + folder.map(node => node.name).join('/')
  const selected = useMemo(() => {
    const existing = new Set(items.map(item => item.id))
    return locations.filter(id => existing.has(id))
  }, [locations, items])
  const periodFilter = useMemo(() => periodValue(period, date, end), [period, date, end])
  const applyPeriod = local ? { kind: 'all' } as const : periodFilter
  const exact = headerOnly && !!headerKey && headerExact
  const headerTerm = exact ? term : headerOnly ? text : headerKey ? headerValue.trim() : ''
  const options = useMemo(() => headers && advanced ? headerOptions(headers) : [], [headers, advanced])
  const headerHits = useMemo(() => headers && (headerKey || headerTerm || material || (headerOnly && byType))
    ? propertiesAtLocation(matchingHeaders(headers, headerKey, headerTerm, exact, material, headerOnly ? kinds : undefined),
      headerOnly ? storage : undefined) : undefined,
  [headers, headerKey, headerTerm, exact, material, headerOnly, kinds, byType, storage])
  // Opening a result must not restart a library query or reset its scroll position.
  const scopedPage = scope === 'page' ? pageId ?? undefined : undefined
  const scopedTabs = scope === 'tabs' ? openPageIds : undefined
  // Opening a note can refresh the results. Only a new search or a change
  // to its criteria should clear the last destination.
  useEffect(() => {
    setLastOpened(undefined)
  }, [request.serial, text, scope, scopedPage, locations, field, headerKey, headerTerm, exact,
    material, periodFilter, typeFilters, storage, tagFilter])
  const properties = useMemo(() => headers && field === 'both' && (text || byType)
    ? propertiesAtLocation(propertyMatches(headers, text, kinds, scopedPage), storage) : undefined,
  [headers, field, text, kinds, byType, scopedPage, storage])
  const liveDoc = (local || ((dirtyPage || scopedPage && storage) && (field !== 'name' || byType) && !headerOnly)) && (text || byType) ? doc : null
  const liveId = liveDoc ? pageId : null
  const location = useMemo<SearchScope | null>(() => {
    if (scope === 'page') return scopedPage ? { kind: scope, id: scopedPage } : null
    if (scope === 'folder' || scope === 'notebook') {
      const node = scope === 'folder' ? folder.at(-1) : folder[0]
      return node ? { kind: scope, id: node.id } : null
    }
    if (scope === 'custom') return { kind: scope, ids: selected }
    if (scopedTabs) return { kind: 'tabs', ids: scopedTabs }
    return { kind: 'library' }
  }, [scope, scopedPage, folder, selected, scopedTabs])
  const where = useMemo(() => {
    if (!location || local) return location
    const scope = tagFilter.ids.length ? { ...location, tagFilter } : location
    return headerHits ? { ...scope, headerPageIds: [...headerHits.keys()] } : scope
  }, [location, local, tagFilter, tags, headerHits])
  const query = useMemo<PageSearchQuery | null>(() => {
    if (local && where) return text && images.length && (!byType || kinds.includes('image'))
      ? { text, field: 'images', scope: where, period: { kind: 'all' } } : null
    if (!where || !periodFilter || (!byType && !text && periodFilter.kind === 'all' && !where.tagFilter && !where.headerPageIds) ||
      (where.kind === 'custom' && !where.ids.length)) return null
    if (field === 'header') return { text: '', field: 'name', scope: where, period: periodFilter }
    return { text, field, scope: where, period: periodFilter, ...(byType && { kinds }), ...(storage && { fileLocation: storage }) }
  }, [text, field, where, periodFilter, images.length, local, kinds, byType, storage])
  const [response, setResponse] = useState<{ query: PageSearchQuery; data?: PageSearchResponse; images?: PageSearchResponse;
    pdfs?: PageSearchResponse['results']; searchingPdfs?: boolean; partialPdfs?: boolean
    error?: string; searchingImages?: boolean } | null>(null)
  useEffect(() => {
    setResponse(null)
    setLimit(resultBatch)
    if (!query) return
    let cancelled = false
    const abort = new AbortController()
    let pending = false
    const timer = window.setTimeout(async () => {
      let data: PageSearchResponse | undefined
      pending = true
      try {
        const withImages = !!(allowOCR && query.text && query.field !== 'name' && (!query.kinds || query.kinds.includes('image')))
        const withPdfs = !local && pdfOcr && query.text && query.field !== 'name' &&
          (!query.fileLocation || query.fileLocation === 'library') &&
          (!query.kinds || query.kinds.includes('pdf') || query.kinds.includes('file'))
        if (query.field !== 'images') {
          const activePage = liveId && liveDoc ? { id: liveId, text: editorSearchText(liveDoc),
            entries: query.kinds ? editorSearchEntries(liveDoc) : undefined } : undefined
          data = await searchPages(activePage ? { ...query, activePage } : query)
          if (cancelled) return
          if (headerOnly && byType && headerHits) {
            data = { ...data, results: includeProperties([], data.results, headerHits, true) }
          } else if (properties?.size && listCandidates) {
            const matching = new Set([...properties.keys(), ...data.results.map(hit => hit.id)])
            const ids = query.scope.headerPageIds?.filter(id => matching.has(id)) ?? [...matching]
            const pages = await listCandidates({ ...query.scope, headerPageIds: ids }, query.period)
            if (cancelled) return
            data = { ...data, results: includeProperties(data.results, pages, properties, !!query.kinds) }
          }
          if (storage === 'missing' && attachmentLocations) {
            data = { ...data, results: await missingProperties(data.results, attachmentLocations) }
            if (cancelled) return
          }
          setResponse({ query, data, searchingImages: withImages, searchingPdfs: !!withPdfs })
        }
        if (withImages) {
          const activePage = liveId ? { id: liveId, text: '', images: [...new Set(images.map(image => image.imageSrc))] } : undefined
          const imageData = await searchPages({ ...query, kinds: undefined, field: 'images', activePage })
          if (cancelled) return
          setResponse({ query, data, images: imageData, searchingPdfs: !!withPdfs })
        }
        if (withPdfs && pdfOcr) {
          const pdfs: string[] = []
          liveDoc?.descendants(node => {
            if (node.type.name === 'documentFile' && isLocalPdf(node.attrs.src)) pdfs.push(node.attrs.src)
          })
          const activePage = liveId ? { id: liveId, text: '', pdfs } : undefined
          const candidates = await searchPages({ ...query, field: 'pdfs', activePage })
          if (cancelled) return
          const partialPdfs = await searchPdfAttachments(pdfOcr, candidates, query.text, abort.signal, pdfCache, matches => {
            if (!cancelled) setResponse(current => current && { ...current, pdfs: matches })
          })
          if (!cancelled) setResponse(current => current && { ...current, searchingPdfs: false, partialPdfs })
        }
      } catch (error) {
        if (!cancelled) setResponse({ query, data, error: error instanceof Error ? error.message : t('Falha ao pesquisar.') })
      } finally { pending = false }
    }, 180)
    return () => {
      cancelled = true
      abort.abort()
      window.clearTimeout(timer)
      if (pending) void cancelPageSearch?.().catch(() => {})
    }
  }, [query, liveDoc, liveId, searchPages, retry, images, allowOCR, cancelPageSearch, properties, listCandidates, headerOnly, byType, headerHits, storage, attachmentLocations, pdfOcr, pdfCache, local])
  const completed = query && query === response?.query ? response : null
  const data = completed?.data
  const imageData = completed?.images
  const pdfResults = completed?.pdfs
  const results = useMemo<SearchResult[]>(() => [...(data?.results ?? []), ...(imageData?.results ?? []), ...(pdfResults ?? [])], [data, imageData, pdfResults])
  const localProperties = local && pageId ? properties?.get(pageId) : undefined
  const hasPanel = !local || advanced || !!localProperties?.length
  useImperativeHandle(ref, () => ({
    collapsed, paused,
    expand() {
      setCollapsed(false)
      input.current?.focus()
      input.current?.select()
    },
  }), [collapsed, paused])
  useEffect(() => {
    const bar = input.current?.closest('.note-search')
    if (!bar || !hasPanel || collapsed) return
    // Wait for the click so the editor can position the caret before the panel shrinks.
    const outside = (event: MouseEvent) => {
      if (!event.composedPath().includes(bar)) setCollapsed(true)
    }
    document.addEventListener('click', outside, true)
    return () => document.removeEventListener('click', outside, true)
  }, [hasPanel, collapsed])
  const outerHits = useMemo<SearchMatch[]>(() => {
    if (!local || !imageData?.results.length) return textHits
    const excerpts = new Map(imageData.results.map(item => [item.imageSrc, item.snippet]))
    const positions = new Set(textHits.map(hit => hit.from))
    return [...textHits, ...images.filter(img => !positions.has(img.from) && excerpts.has(img.imageSrc))
      .map(img => ({ ...img, snippet: excerpts.get(img.imageSrc) }))].sort((a, b) => a.from - b.from)
  }, [textHits, imageData, images, local])
  const hits = useMemo<LocalMatch[]>(() => documents?.hits.length
    ? [...outerHits, ...documents.hits].sort((a, b) => a.from - b.from) : outerHits, [outerHits, documents])
  const current = Math.min(index, Math.max(0, hits.length - 1))
  const stopAlignment = useRef<(() => void) | undefined>(undefined)
  function showLocalMatch(index: number, select: boolean) {
    if (!editor || editor.isDestroyed || paused) return
    stopAlignment.current?.()
    const hit = hits[index]
    const inner = hit?.inner
    showSearchMatches(editor, outerHits, outerHits === hits ? index : outerHits.indexOf(hit), select)
    if (inner) {
      if (select) revealHeadingPosition(editor.view, hit.from)
      inner.occurrence.show(select)
    }
    if (select && hit) stopAlignment.current = positionSearchResult(editor.view, inner?.card.root)
  }
  useEffect(() => {
    if (!local || !editor || paused) return
    const target = hits[current]?.inner?.card.target
    showLocalMatch(current, !editor.isFocused && !editor.view.dom.contains(document.activeElement))
    return () => {
      stopAlignment.current?.()
      target?.clearActive()
    }
  }, [editor, local, paused, hits, current])
  const validation = scope === 'custom' && !selected.length ? t('Selecione os locais onde deseja buscar.')
    : period !== 'all' && !periodFilter ? (period === 'between' && date && end && date > end
      ? t('A data final deve ser igual ou posterior à inicial.') : t('Preencha o período da busca.')) : ''
  function move(step: number) {
    if (!hits.length || !editor) return
    const next = (current + step + hits.length) % hits.length
    setIndex(next)
    if (next === current || editor.isFocused) showLocalMatch(next, true)
  }
  function dismiss() {
    close()
    if (editor && !editor.isDestroyed) focusPaneSelection(editor.view)
  }
  function open(hit: ResultTarget) {
    setLastOpened(resultKey(hit))
    const term = field === 'name' || headerOnly ? '' : text
    if (hit.property) openResult(hit.id, '', undefined, { property: hit.property.key })
    else if (hit.pdfSrc) openResult(hit.id, term, undefined, { pdfSrc: hit.pdfSrc, pdfPage: hit.pdfPage })
    else if (hit.occurrence !== undefined) openResult(hit.id, term, undefined, { kinds, occurrence: hit.occurrence })
    else openResult(hit.id, term, hit.imageSrc)
  }
  function headerExcerpt({ id, property }: SearchResult, resultTerm: string) {
    const hit = property ?? headerHits?.get(id)?.[0]
    if (!hit) return null
    const needle = property ? resultTerm : headerTerm
    return <span className="search-result-header">
      <strong><Highlight text={hit.label} term={headerKey ? '' : needle} /></strong>
      {' · '}<Highlight text={hit.value || t('Sem valor')} term={needle} />
    </span>
  }
  function resultButtons() {
    return Array.from(resultList.current?.querySelectorAll('button') ?? [])
  }
  const searchingImages = completed?.searchingImages || (query?.field === 'images' && !completed)
  const notes = new Set(results.map(hit => hit.id)).size
  const ocrFiles = useMemo(() => resultOcrFiles(results), [results])
  const searchingPdfs = documents?.pending || completed?.searchingPdfs
  const empty = searchingImages ? t('Pesquisando nas imagens…') : searchingPdfs ? t('Pesquisando nos PDFs…')
    : waitingForCards ? t('Pesquisando…') : t('Sem resultados')
  const noteCount = notes === 1 ? t('1 nota') : t('{0} notas', notes)
  const count = local ? (text || byType ? (hits.length ? t('{0} de {1}', current + 1, hits.length) : localProperties?.length ? t('Cabeçalho') : empty) : '') :
    data ? (notes === 0 ? empty : byType && results.length > notes ? t('{0} resultados · {1}', results.length, noteCount) : noteCount) :
      query && !completed ? t('Pesquisando…') : ''
  // Keep the last list mounted during the debounce and the first read, even
  // when the only hits are in attachments. Actions always use live results.
  const [previous, setPrevious] = useState<{
    query: PageSearchQuery; rows: SearchResult[]; count: string; limit: number
  } | null>(null)
  const waiting = !completed || searchingImages || completed.searchingPdfs
  const preview = !local && query?.text && waiting && !results.length && previous &&
    sameFilters(previous.query, query) ? previous : null
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (preview) {
      const timer = window.setTimeout(() => setSlow(true), 400)
      return () => window.clearTimeout(timer)
    }
    setSlow(false)
  }, [preview])
  useEffect(() => {
    if (!preview) setPrevious(!local && query?.text && results.length
      ? { query, rows: results, count, limit } : null)
  }, [preview, local, query, results, count, limit])
  const rows = preview?.rows ?? results
  const resultTerm = preview?.query.text ?? text
  const displayedLimit = preview?.limit ?? limit
  const labels = typeLabels()
  const locationLabels = {
    library: t('Na biblioteca'), external: t('Vínculos externos'), web: t('Internet'), missing: t('Arquivos indisponíveis'),
  }
  const summary = typeFilters.map(kind => labels[kind])
  if (storage) summary.push(locationLabels[storage])
  if (field !== 'both') summary.push(field === 'name' ? t('Nome') : headerOnly ? t('Cabeçalho') : t('Conteúdo'))
  if (material) summary.push(t('Mesmo material'))
  if (headerKey) summary.push((options.find(o => o.key === headerKey)?.label ?? headerHits?.values().next().value?.[0]?.label ?? t('Campo do cabeçalho')) +
    (headerValue && !headerOnly ? ' · ' + headerValue : ''))
  if (period !== 'all') summary.push([period === 'between' ? t('Entre datas') : period === 'before' ? t('Antes de') : t('Depois de'),
    date, period === 'between' && end].filter(Boolean).join(' · '))
  if (tags) for (const id of tagFilter.ids) summary.push('#' + tagPath(tags, id))
  function clearFilters() {
    setField('both')
    setHeaderKey('')
    setHeaderExact(false)
    setMaterial(undefined)
    setHeaderValue('')
    setPeriod('all')
    setDate('')
    setEnd('')
    setKinds([])
    setStorage(undefined)
    setTagFilter(noTagFilter)
    setIndex(0)
    input.current?.focus()
  }
  return <section ref={surfaceRef} hidden={paused} className="note-search" role="search" aria-label={t('Busca')} data-collapsed={collapsed || undefined}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); dismiss() }
    }}>
    <div className="search-bar" onClick={collapsed ? () => setCollapsed(false) : undefined}>
      <div className="search-input">
        <Search aria-hidden="true" />
        <input data-find-input="" ref={input} aria-label={t('Pesquisar')} value={term}
          placeholder={exact ? t('Somente valores vazios') : headerOnly ? headerKey ? t('Qualquer valor') : t('Nome ou valor do campo') :
            byType ? t('Filtrar resultados') : scope === 'page' ? t('Pesquisar na nota') : t('Pesquisar')}
          onFocus={() => setCollapsed(false)}
          onChange={event => { setCollapsed(false); setIndex(0); setTerm(event.target.value); setMaterial(undefined) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              if (local) move(event.shiftKey ? -1 : 1)
              else if (results[0]) open(results[0])
            } else if (event.key === 'ArrowDown' && !local && results.length) {
              event.preventDefault()
              resultButtons()[0]?.focus()
            }
          }} />
        {term && <button type="button" aria-label={t('Limpar pesquisa')} title={t('Limpar pesquisa')}
          onClick={() => { setTerm(''); setIndex(0); setMaterial(undefined); input.current?.focus() }}><X aria-hidden="true" /></button>}
      </div>
      <select aria-label={t('Onde buscar')} value={scope} onChange={event => {
        const choice = event.target.value as Scope
        setCollapsed(false)
        setScope(choice)
        if (choice === 'page' || choice === 'library') rememberScope?.(choice)
        setIndex(0)
      }}>
        <option value="page" disabled={!editor}>{t('Nota atual')}</option>
        <option value="library">{t('Biblioteca inteira')}</option>
        <option value="tabs" disabled={!openPageIds.length}>{t('Abas abertas')}</option>
        <option value="folder" disabled={!folder.length}>{t('Pasta atual')}</option>
        <option value="notebook" disabled={!folder.length}>{t('Caderno atual')}</option>
        <option value="custom">{t('Selecionar onde buscar')}</option>
      </select>
      <FiltersButton open={advanced && !collapsed} summary={summary} toggle={() => setAdvanced(collapsed || !advanced)} clear={clearFilters} />
      <span className="search-count" role="status">{preview && !slow ? preview.count : count}</span>
      {local && <>
        <Tool label={t('Resultado anterior')} disabled={!hits.length} onClick={() => move(-1)}><ChevronUp /></Tool>
        <Tool label={t('Próximo resultado')} disabled={!hits.length} onClick={() => move(1)}><ChevronDown /></Tool>
      </>}
      {clearOcr && !!rows.length && !searchingImages && !completed?.searchingPdfs &&
        <Tool className="search-clear-ocr" disabled={!!preview}
          label={ocrFiles.length ? t('Limpar OCR dos resultados…') : t('Limpar OCR das notas encontradas…')}
          onClick={() => clearOcr(ocrFiles.length
            ? { kind: 'files', files: ocrFiles, title: t('Imagens e páginas de PDF encontradas · {0}',
                ocrFiles.reduce((count, file) => count + (file.only?.size ?? 1), 0)) }
            : { kind: 'notes', ids: [...new Set(results.map(hit => hit.id))], title: t('Todos os anexos das notas encontradas · {0}', notes) })}>
          <ScanText />
        </Tool>}
      <Tool label={t('Localizar e aplicar')} disabled={!where || !applyPeriod || byType}
        hint={storage ? t('Remova o filtro de localização para localizar e aplicar no texto.') :
          byType ? t('Remova o filtro de tipo para localizar e aplicar no texto.') : undefined}
        onClick={() => { if (where && applyPeriod) openFindApply(headerOnly ? '' : term, where, applyPeriod) }}><Replace /></Tool>
      {(hasPanel || collapsed) && <Tool label={collapsed ? t('Mostrar resultados') : t('Recolher resultados')}
        expanded={!collapsed} controls={panelId} onClick={() => setCollapsed(!collapsed)}>
        {collapsed ? <ChevronsDown /> : <ChevronsUp />}
      </Tool>}
      <Tool label={t('Fechar pesquisa')} onClick={dismiss}><X /></Tool>
    </div>
    {!advanced && summary.length > 0 && <button type="button" className="search-summary" onClick={() => setAdvanced(true)}
      title={summary.join(' · ')}>{summary.join(' · ')}</button>}
    {local && hits[current]?.snippet && <p className="search-message search-image-status">
      {hits[current].imageSrc && t('Texto da imagem ·') + ' '}<Highlight text={hits[current].snippet ?? ''} term={text} /></p>}
    {!!(searchingImages && (local ? hits.length : notes)) && <p className="search-message search-image-status" role="status">{t('Pesquisando nas imagens…')}</p>}
    {!!(searchingPdfs && !searchingImages && (local ? hits.length : notes)) && <p className="search-message" role="status">{t('Pesquisando nos PDFs…')}</p>}
    {(documents?.partial || completed?.partialPdfs) && <p className="search-message" role="status">{t('Resultados parciais nos PDFs.')}
      {' '}<button type="button" className="search-show-more" onClick={() => setRetry(n => n + 1)}>{t('Tentar novamente')}</button></p>}
    {imageData?.imageWarning && <p className="search-message search-image-status" role="status">{imageData.imageWarning}
      {' '}<button type="button" className="search-show-more" onClick={() => setRetry(n => n + 1)}>{t('Tentar novamente')}</button></p>}
    {local && completed?.error && <p className="search-message search-image-status" role="alert">{completed.error}</p>}
    <div className="search-library" id={panelId} hidden={!hasPanel || collapsed}>
      {advanced && <div className="search-advanced">
        <SearchTypes selected={typeFilters} change={next => { setKinds(next); setIndex(0) }} />
        <div className="search-filters">
          <label>{t('Buscar em')}<select value={field} onChange={e => {
            setField(e.target.value as SearchField); setHeaderExact(false); setMaterial(undefined)
          }}>
            <option value="both">{t('Tudo')}</option><option value="name">{t('Nome')}</option><option value="content">{t('Conteúdo')}</option>
            {headers && <option value="header">{t('Cabeçalho')}</option>}
          </select></label>
          {headers && <>
            <label className="search-header-field">{t('Campo do cabeçalho')}<select value={material ? 'material' : headerKey}
              onChange={e => {
                setHeaderKey(e.target.value); setHeaderValue(''); setHeaderExact(false); setMaterial(undefined)
              }}>
              {material && <option value="material">{t('Mesmo material')}</option>}
              <option value="">{headerOnly ? t('Todos os campos') : t('Não filtrar')}</option>
              {headerKey && !options.some(item => item.key === headerKey) && <option value={headerKey}>{t('Campo removido')}</option>}
              {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select></label>
            {headerOnly && headerKey && <label className="search-header-exact">
              <input type="checkbox" checked={headerExact} onChange={e => setHeaderExact(e.target.checked)} />
              {t('Valor exato')}
            </label>}
            {headerKey && !headerOnly && <label className="search-header-field">{t('Valor do cabeçalho')}
              <input type="search" value={headerValue} placeholder={t('Qualquer valor')}
                onChange={e => setHeaderValue(e.target.value)} />
            </label>}
          </>}
          <label>{t('Localização')}<select value={storage ?? ''} onChange={e => {
            setStorage(e.target.value ? e.target.value as FileLocation : undefined)
            setIndex(0)
          }}>
            <option value="">{t('Todos')}</option>
            {Object.entries(locationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>{t('Data de criação')}<select value={period} onChange={e => setPeriod(e.target.value as Period['kind'])}>
            <option value="all">{t('Todo o período')}</option><option value="before">{t('Antes de')}</option>
            <option value="after">{t('Depois de')}</option><option value="between">{t('Entre datas')}</option>
          </select></label>
          {period !== 'all' && <label>{period === 'between' ? t('Data inicial') : period === 'before' ? t('Antes de') : t('Depois de')}
            <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>}
          {period === 'between' && <label>{t('Data final')}
            <input type="date" min={date} value={end} onChange={e => setEnd(e.target.value)} /></label>}
        </div>
        {tags && <TagFilters key={request.header ? request.serial : request.tagId} tags={tags} filter={tagFilter} change={setTagFilter} />}
      </div>}
      {local && pageId && localProperties?.map(property => {
        const hit = { id: pageId, property }
        return <button type="button" className="search-property-match" key={property.key}
          aria-current={lastOpened === resultKey(hit) || undefined} onClick={() => open(hit)}>
          {t('Cabeçalho')} · {property.label} · <Highlight text={property.value} term={text} />
        </button>
      })}
      {!local && <>
        {(scope === 'folder' || scope === 'notebook') && folder.length > 0 && <p className="search-context">
          <Folder aria-hidden="true" />{scope === 'folder' ? folderPath : '/' + folder[0].name}
          <span>{scope === 'folder' ? t('Notas diretas') : t('Inclui subcadernos')}</span>
        </p>}
        {scope === 'custom' && <LibraryLocations label={t('Locais da busca')} items={items} selected={selected} change={setLocations} />}
        {validation ? <p className="search-message" role="status">{validation}</p> :
          !query && !text && period === 'all' && <p className="search-message">{t('Digite uma palavra ou escolha um tipo de conteúdo em Filtros.')}</p>}
        {completed?.error && <p className="search-message" role="alert">{completed.error}</p>}
        {data && data.unreadable > 0 && <p className="search-message" role="status">
          {data.unreadable === 1 ? t('1 nota não pôde ser lida.') : data.unreadable + ' ' + t('notas não puderam ser lidas.')}
        </p>}
        {(completed?.error || !!data?.unreadable) && <button type="button" className="search-show-more"
          onClick={() => setRetry(n => n + 1)}>{t('Tentar novamente')}</button>}
        {!!rows.length && <>
          <ul className="search-results" aria-label={t('Resultados da busca')} ref={resultList} aria-busy={!!preview}
            onKeyDown={event => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              const buttons = resultButtons()
              const at = buttons.indexOf(event.target as HTMLButtonElement)
              if (at < 0) return
              event.preventDefault()
              buttons[Math.max(0, Math.min(buttons.length - 1, at + (event.key === 'ArrowUp' ? -1 : 1)))]?.focus()
            }}>
            {rows.slice(0, displayedLimit).map(result => <li key={resultKey(result)}>
              <button type="button" disabled={!!preview} aria-current={lastOpened === resultKey(result) || undefined}
                onClick={() => open(result)}>
                <span className="search-result-title">{result.kind && <SearchTypeIcon kind={result.kind} />}
                  <strong><Highlight text={result.name} term={field === 'content' || headerOnly ? '' : resultTerm} /></strong>
                  <time dateTime={result.createdAt}>{dateFormat.format(new Date(result.createdAt))}</time></span>
                <span className="search-result-path">{result.path}</span>
                {headerExcerpt(result, resultTerm)}
                {result.snippet && <span className="search-result-snippet">{result.imageSrc && t('Texto da imagem ·') + ' '}
                  {result.pdfPage && 'PDF · ' + t('Pág.') + ' ' + result.pdfPage + ' · '}<Highlight text={result.snippet} term={resultTerm} /></span>}
              </button>
            </li>)}
          </ul>
          {rows.length > displayedLimit && <button type="button" className="search-show-more" disabled={!!preview} onClick={() => setLimit(n => n + resultBatch)}>
            {t('Mostrar mais resultados')}
          </button>}
        </>}
      </>}
    </div>
  </section>
}
