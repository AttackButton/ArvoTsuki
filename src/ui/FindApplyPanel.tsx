import { t } from '../i18n'
import { surfaceRef } from './motion'
import { keyboardAction, type Bindings } from '../editor/shortcut-map'
import { useEffect, useId, useRef, useState, type ClipboardEvent } from 'react'
import { ChevronLeft, ChevronRight, Plus, Replace, X } from 'lucide-react'
import { HIGHLIGHTS } from '../shared/highlights'
import type { SearchPeriod, SearchScope, TreeItem } from '../shared/api'
import {
  FIND_LIMITS, validateFindQuery, type FindAction, type FindApplyQuery, type FindApplyRequest,
  type FindFilter, type FindPreview,
} from '../shared/find-apply'
import { BULLET_STYLES, NUMBER_STYLES, type BulletStyle, type NumberStyle } from '../shared/list-format'
import { LibraryLocations } from './LibraryLocations'
import { TagFilters, noTagFilter } from './TagFilters'
import type { Tag } from '../shared/tags'
import { trail } from './Library'
import { Tool } from './Controls'
import './find-apply.css'

type Format = Extract<FindAction, { kind: 'format' }>
interface Target { pageId: string; index: number }

interface Props {
  shortcuts: Bindings
  items: TreeItem[]
  tags?: Tag[]
  pageId: string | null
  folderId: string | null
  openPageIds: string[]
  initial: { term: string; scope: SearchScope; period: SearchPeriod }
  preview: FindPreview | null
  busy: boolean
  progress: string
  error: string
  lastHighlight: string
  lastTextColor: string
  scan(request: FindApplyRequest): void
  invalidate(): void
  cancel(): void
  close(): void
  apply(target?: Target): void
  reveal(pageId: string, index: number): void
}

const defaultFormat: Format = { kind: 'format', bold: false, underline: false, strike: false, highlight: null }
const pageGroupSize = 50
const normalizeColor = (value: string) =>
  /^#?[\da-f]{6}$/i.test(value) ? '#' + value.replace(/^#/, '').toLowerCase() : ''

function Preview({ result, query, busy, apply, reveal }: {
  result: FindPreview; query: FindApplyQuery; busy: boolean; apply: Props['apply']; reveal: Props['reveal']
}) {
  const [cursor, setCursor] = useState(() => ({ page: Math.max(0, result.pages.findIndex(p => p.hits.length)), hit: 0 }))
  const pageIndex = Math.min(cursor.page, result.pages.length - 1)
  const page = result.pages[pageIndex]
  const index = Math.min(cursor.hit, (page?.hits.length ?? 0) - 1)
  const hit = page?.hits[index]
  const start = Math.max(0, Math.floor(pageIndex / pageGroupSize) * pageGroupSize)
  const matches = result.pages.filter(p => p.hits.length)
  const manualCount = matches.reduce((count, p) => count + p.hits.filter(h => h.manual).length, 0)
  function adjacent(delta: number) {
    if (page && index + delta >= 0 && index + delta < page.hits.length)
      return { page: pageIndex, hit: index + delta }
    for (let i = pageIndex + delta; i >= 0 && i < result.pages.length; i += delta) {
      const count = result.pages[i].hits.length
      if (count) return { page: i, hit: delta > 0 ? 0 : count - 1 }
    }
  }
  const previous = adjacent(-1), next = adjacent(1)
  const format = query.action.kind === 'format' ? query.action : null
  return <section className="find-apply-preview" aria-label={t('Prévia das alterações')}>
    <div className="find-apply-preview-heading">
      <h3>{t('Prévia')}</h3>
      <span role="status">{result.total === 0 ? t('Sem ocorrências') :
        result.total + (result.total === 1 ? ' ' + t('ocorrência em') + ' ' : ' ' + t('ocorrências em') + ' ') +
        matches.length + (matches.length === 1 ? ' nota' : ' notas')}</span>
    </div>
    {manualCount > 0 && <p className="find-apply-hint">{manualCount === 1 ? t('1 ocorrência requer edição manual.') :
      manualCount + ' ' + t('ocorrências requerem edição manual.')}</p>}
    {result.incomplete && <p className="find-apply-warning" role="status">
      {t('Prévia incompleta. Reduza o alcance ou os termos para aplicar a todas as ocorrências.')}
    </p>}
    {result.issues.length > 0 && <details className="find-apply-issues">
      <summary>{t('Avisos da busca (')}{result.issues.length})</summary>
      <ul>{result.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
    </details>}
    {page && <>
      <div className="find-apply-navigation">
        {result.pages.length > pageGroupSize && <label>{t('Grupo de notas')}
          <select value={start} onChange={e => setCursor({ page: Number(e.target.value), hit: 0 })}>
            {Array.from({ length: Math.ceil(result.pages.length / pageGroupSize) }, (_, i) =>
              <option key={i} value={i * pageGroupSize}>{i * pageGroupSize + 1}–{Math.min((i + 1) * pageGroupSize, result.pages.length)}</option>)}
          </select>
        </label>}
        <label className="find-apply-page">{t('Nota da prévia')}
          <select value={pageIndex} onChange={e => setCursor({ page: Number(e.target.value), hit: 0 })}>
            {result.pages.slice(start, start + pageGroupSize).map((p, i) =>
              <option key={p.id} value={start + i}>{p.path || p.name} ({p.hits.length})</option>)}
          </select>
        </label>
        <div className="find-apply-arrows">
          <Tool label={t('Ocorrência anterior')} disabled={!previous} onClick={() => previous && setCursor(previous)}>
            <ChevronLeft />
          </Tool>
          <span aria-live="polite">{hit ? (index + 1) + ' de ' + page.hits.length : t('Sem ocorrências nesta nota')}</span>
          <Tool label={t('Próxima ocorrência')} disabled={!next} onClick={() => next && setCursor(next)}><ChevronRight /></Tool>
        </div>
      </div>
      {hit && <div className="find-apply-comparison">
        <div><span>{t('Antes')}</span><p>{hit.prefix}<mark>{hit.before}</mark>{hit.suffix}</p></div>
        {!hit.manual && <div><span>{t('Depois')}</span><p>{hit.prefix}{format ?
          <strong className="find-apply-mark-sample" style={{
            fontWeight: format.bold ? 700 : 400, textDecoration: [format.underline && 'underline', format.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
            backgroundColor: format.highlight || undefined, color: format.color || (format.highlight ? '#211f24' : undefined),
          }}>{hit.before}</strong> : query.terms[hit.termIndex]?.replace ? <mark>{query.terms[hit.termIndex].replace}</mark> :
            <em className="find-apply-removal">{t('Remover trecho')}</em>}{hit.suffix}</p></div>}
      </div>}
      {hit?.manual && <p className="find-apply-warning"><strong>{t('Requer edição manual.')}</strong> {hit.manual}</p>}
      <div className="find-apply-buttons">
        <button type="button" onClick={() => reveal(page.id, index)} disabled={busy || !hit}>{t('Mostrar na nota')}</button>
        <button type="button" onClick={() => apply({ pageId: page.id, index })} disabled={busy || !hit || !!hit.manual}>
          {t('Aplicar à ocorrência atual')}
        </button>
        <button type="button" className="primary" onClick={() => apply()} disabled={busy || result.incomplete || result.total <= manualCount}>
          {t('Aplicar a todas')}
        </button>
      </div>
    </>}
  </section>
}

function LineFilter({ filter, change }: { filter: FindFilter; change(value: FindFilter): void }) {
  return <>
    <label>{t('Tipo de linha')}
      <select value={filter.kind} onChange={e => change({ kind: e.target.value as FindFilter['kind'] })}>
        <option value="all">{t('Qualquer linha')}</option><option value="heading">{t('Título')}</option>
        <option value="bullet">{t('Item com bullet')}</option><option value="number">{t('Item com numeração')}</option>
      </select>
    </label>
    {filter.kind === 'heading' && <label>{t('Nível do título')}
      <select value={filter.level ?? ''} onChange={e => change({ kind: 'heading', level: Number(e.target.value) || undefined })}>
        <option value="">{t('Qualquer nível')}</option>{[1, 2, 3, 4, 5, 6].map(level => <option key={level} value={level}>{t('Título')} {level} (H{level})</option>)}
      </select>
    </label>}
    {filter.kind === 'bullet' && <label>{t('Glifo do bullet')}
      <select className="bullet-filter" value={filter.style ?? ''} onChange={e => change({ kind: 'bullet', style: e.target.value as BulletStyle || undefined })}>
        <option value="">{t('Qualquer glifo')}</option>{Object.entries(BULLET_STYLES).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>}
    {filter.kind === 'number' && <label>{t('Estilo da numeração')}
      <select value={filter.style ?? ''} onChange={e => change({ kind: 'number', style: e.target.value as NumberStyle || undefined })}>
        <option value="">{t('Qualquer estilo')}</option>{Object.entries(NUMBER_STYLES).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>}
  </>
}

export function FindApplyPanel({ items, tags, shortcuts, pageId, folderId, openPageIds, initial, preview, busy, progress, error,
  lastHighlight, lastTextColor, scan, invalidate, cancel, close, apply, reveal }: Props) {
  const [query, setQuery] = useState<FindApplyQuery>(() => ({
    terms: [{ find: initial.term, replace: '' }], action: { kind: 'replace' }, position: 'any',
    caseSensitive: false, accentSensitive: false, wholeWord: false, filter: { kind: 'all' },
  }))
  const [savedFormat, setSavedFormat] = useState(defaultFormat)
  const [textColor, setTextColor] = useState(lastTextColor)
  const colorHex = normalizeColor(textColor)
  const colorEnabled = savedFormat.color != null
  const [scope, setScope] = useState(initial.scope.kind)
  const [tagFilter, setTagFilter] = useState(initial.scope.tagFilter ?? noTagFilter)
  const [headerPageIds, setHeaderPageIds] = useState(initial.scope.headerPageIds)
  const [locations, setLocations] = useState<string[]>(initial.scope.kind === 'custom' ? initial.scope.ids : [])
  const [period, setPeriod] = useState(initial.period.kind)
  const [date, setDate] = useState('date' in initial.period ? initial.period.date : initial.period.kind === 'between' ? initial.period.from : '')
  const [end, setEnd] = useState(initial.period.kind === 'between' ? initial.period.to : '')
  const [inputWarning, setInputWarning] = useState('')
  const firstTerm = useRef<HTMLTextAreaElement>(null)
  const pairFields = useRef<HTMLDivElement>(null)
  const focusNextPair = useRef(false)
  const id = useId()
  const currentNotebook = trail(items, folderId)[0]?.id
  const [origin, setOrigin] = useState(() => ({
    page: initial.scope.kind === 'page' ? initial.scope.id : pageId,
    folder: initial.scope.kind === 'folder' ? initial.scope.id : folderId,
    notebook: initial.scope.kind === 'notebook' ? initial.scope.id : currentNotebook,
  }))
  const page = scope === 'page' ? origin.page : pageId
  const folder = scope === 'folder' ? origin.folder : folderId
  const notebook = scope === 'notebook' ? origin.notebook : currentNotebook
  useEffect(() => { firstTerm.current?.focus(); firstTerm.current?.select() }, [])
  useEffect(() => {
    if (!focusNextPair.current) return
    focusNextPair.current = false
    pairFields.current?.querySelectorAll<HTMLTextAreaElement>('[data-find-term]').item(query.terms.length - 1)?.focus()
  }, [query.terms.length])
  function changed() { setInputWarning(''); invalidate() }
  function edit(patch: Partial<FindApplyQuery>) {
    changed()
    setQuery(previous => ({ ...previous, ...patch }))
  }
  function editFormat(patch: Partial<Format>) {
    const next: Format = { ...savedFormat, ...patch }
    setSavedFormat(next)
    edit({ action: next })
  }
  function editTextColor(value: string) {
    setTextColor(value)
    editFormat({ color: normalizeColor(value) })
  }
  function editTerm(index: number, field: 'find' | 'replace', value: string) {
    edit({ terms: query.terms.map((term, i) => i === index ? { ...term, [field]: value } : term) })
  }
  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const field = event.currentTarget
    const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    const length = field.value.length - (field.selectionEnd - field.selectionStart) + value.length
    if (length <= FIND_LIMITS.characters &&
        (field.value.slice(0, field.selectionStart) + value + field.value.slice(field.selectionEnd)).split('\n').length <= FIND_LIMITS.lines) return
    event.preventDefault()
    invalidate()
    setInputWarning(t('O trecho colado excede o limite de') + ' ' + FIND_LIMITS.characters + ' ' + t('caracteres ou') + ' ' + FIND_LIMITS.lines + ' ' + t('linhas por campo.'))
  }
  function resolveScope(): SearchScope | null {
    if (scope === 'library') return { kind: scope }
    if (scope === 'custom') return locations.length ? { kind: scope, ids: locations } : null
    if (scope === 'tabs') return openPageIds.length ? { kind: scope, ids: openPageIds } : null
    const id = scope === 'page' ? page : scope === 'folder' ? folder : notebook
    return id ? { kind: scope, id } : null
  }
  const location = resolveScope()
  const periodValue: SearchPeriod | null = period === 'all' ? { kind: 'all' } : !date ? null : period !== 'between'
    ? { kind: period, date } : end && end >= date ? { kind: period, from: date, to: end } : null
  const invalidColor = query.action.kind === 'format' && colorEnabled && !colorHex
  const validation = (invalidColor ? t('Informe seis dígitos hexadecimais para a cor da fonte.') : validateFindQuery(query)) ||
    (!location ? t('Escolha ao menos uma nota ou caderno.') :
    !periodValue ? t('Preencha um período de criação válido.') : '')
  function generate() {
    if (!location || !periodValue || validation || busy || inputWarning) return
    const scope = tagFilter.ids.length ? { ...location, tagFilter } : location
    scan({ query, scope: headerPageIds ? { ...scope, headerPageIds } : scope, period: periodValue })
  }
  const labels = { bold: t('Negrito'), underline: t('Sublinhado'), strike: t('Tachado') }
  const filterCount = [query.filter.kind !== 'all', query.position !== 'any', period !== 'all',
    query.caseSensitive, query.accentSensitive, query.wholeWord].filter(Boolean).length
  const pathId = scope === 'page' && page !== pageId ? page : scope === 'folder' ? folder : scope === 'notebook' ? notebook : null
  return <section ref={surfaceRef} className="find-apply" role="region" aria-label={t('Localizar e aplicar')}
    onKeyDown={e => {
      if (e.defaultPrevented || e.nativeEvent.isComposing) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (busy) cancel(); else close() }
      if (keyboardAction(e.nativeEvent, shortcuts, 'findPanel') === 'previewFindApply') { e.preventDefault(); generate() }
    }}>
    <div className="find-apply-heading"><Replace aria-hidden="true" /><h2>{t('Localizar e aplicar')}</h2>
      <Tool label={t('Fechar Localizar e aplicar')} onClick={close} disabled={busy}><X /></Tool>
    </div>
    <div className="find-apply-body">
      <form onSubmit={e => { e.preventDefault(); generate() }}>
        <fieldset className="find-apply-fields" disabled={busy}>
          <div className="find-apply-controls">
            <label>{t('Ação')}
              <select value={query.action.kind} onChange={e => edit({ action: e.target.value === 'format' ? savedFormat : { kind: 'replace' } })}>
                <option value="replace">{t('Substituir')}</option><option value="format">{t('Formatar')}</option>
              </select>
            </label>
            <label>{t('Onde buscar')}
              <select value={scope} onChange={e => {
                changed()
                setOrigin({ page: pageId, folder: folderId, notebook: currentNotebook })
                setScope(e.target.value as SearchScope['kind'])
              }}>
                <option value="page" disabled={!page}>{page === pageId ? t('Nota atual') : t('Nota de origem')}</option>
                <option value="tabs" disabled={!openPageIds.length}>{t('Abas abertas')}</option>
                <option value="folder" disabled={!folder}>{folder === folderId ? t('Pasta atual') : t('Pasta de origem')} {t('(notas diretas)')}</option>
                <option value="notebook" disabled={!notebook}>{notebook === currentNotebook ? t('Caderno atual') : t('Caderno de origem')} {t('e subcadernos')}</option>
                <option value="library">{t('Biblioteca inteira')}</option>
                <option value="custom">{t('Escolher notas e cadernos…')}</option>
              </select>
            </label>
          </div>
          {scope === 'custom' && <LibraryLocations label={t('Locais da busca')} items={items} selected={locations}
            change={ids => { changed(); setLocations(ids) }} />}
          {headerPageIds && <p className="find-apply-hint">
            {t('Buscar no corpo das notas que atendiam ao filtro de cabeçalho ao abrir este painel.')}{' '}
            <button type="button" className="find-apply-add" onClick={() => { changed(); setHeaderPageIds(undefined) }}>
              {t('Remover filtro de cabeçalho')}
            </button>
          </p>}
          {tags && <TagFilters tags={tags} filter={tagFilter} change={value => { changed(); setTagFilter(value) }} />}
          {pathId && <p className="find-apply-path">{trail(items, pathId).map(item => item.name).join(' › ')}</p>}
          <div className="find-apply-terms" ref={pairFields}>
            {query.terms.map((term, i) => <div className="find-apply-pair" key={i}>
              <label>{query.terms.length > 1 ? t('Localizar') + ' ' + (i + 1) : t('Localizar')}
                <textarea data-find-term="" ref={i === 0 ? firstTerm : undefined} aria-label={t('Localizar') + ' ' + (i + 1)}
                  maxLength={FIND_LIMITS.characters} rows={2} spellCheck={false} value={term.find}
                  onPaste={paste} onChange={e => editTerm(i, 'find', e.target.value)} />
              </label>
              {query.action.kind === 'replace' && <label>{query.terms.length > 1 ? t('Substituir por') + ' ' + (i + 1) : t('Substituir por')}
                <textarea aria-label={t('Substituir por') + ' ' + (i + 1)} maxLength={FIND_LIMITS.characters} rows={2} spellCheck={false}
                  value={term.replace} onPaste={paste} onChange={e => editTerm(i, 'replace', e.target.value)} />
              </label>}
              {query.terms.length > 1 && <button type="button" className="find-apply-remove" aria-label={t('Remover termo') + ' ' + (i + 1)}
                onClick={() => edit({ terms: query.terms.filter((_, index) => index !== i) })}><X aria-hidden="true" /></button>}
            </div>)}
          </div>
          <button type="button" className="find-apply-add" disabled={query.terms.length >= FIND_LIMITS.terms}
            onClick={() => { focusNextPair.current = true; edit({ terms: [...query.terms, { find: '', replace: '' }] }) }}>
            <Plus aria-hidden="true" />{t('Adicionar termo')}
          </button>
          {query.action.kind === 'format' && <fieldset className="find-apply-marks">
            <legend>{t('Aplicar formatação')}</legend>
            <div className="find-apply-checks">{(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
              <label key={key}><input type="checkbox" checked={savedFormat[key]} onChange={e => editFormat({ [key]: e.target.checked })} />
                {labels[key]}</label>)}
              <label><input type="checkbox" checked={!!savedFormat.highlight}
                onChange={e => editFormat({ highlight: e.target.checked ? lastHighlight || HIGHLIGHTS[0].color : null })} />
                {t('Marca-texto')}</label>
              <label><input type="checkbox" checked={colorEnabled}
                onChange={e => editFormat({ color: e.target.checked ? colorHex : null })} />{t('Cor da fonte')}</label>
            </div>
            {savedFormat.highlight && <label className="find-apply-highlight">{t('Cor do marca-texto')}
              <i aria-hidden="true" style={{ background: savedFormat.highlight }} />
              <select value={savedFormat.highlight} onChange={e => editFormat({ highlight: e.target.value })}>
                {HIGHLIGHTS.map(color => <option key={color.color} value={color.color}>{color.name}</option>)}
              </select>
            </label>}
            {colorEnabled && <div className="find-apply-font-color">
              <label>{t('Escolher cor da fonte')}
                <input type="color" value={colorHex || lastTextColor} onChange={e => editTextColor(e.target.value)} />
              </label>
              <label>{t('Hexadecimal da cor da fonte')}
                <input type="text" value={textColor} spellCheck={false} autoComplete="off" maxLength={7}
                  placeholder="#708af4" aria-invalid={invalidColor} aria-describedby={invalidColor ? id : undefined}
                  onChange={e => editTextColor(e.target.value)} />
              </label>
            </div>}
          </fieldset>}
          <details className="find-apply-filters">
            <summary>{t('Filtros da busca')}{filterCount > 0 && ' (' + filterCount + ')'}</summary>
            <div className="find-apply-controls">
              <LineFilter filter={query.filter} change={filter => edit({ filter })} />
              <label>{t('Posição na linha')}
                <select value={query.position} onChange={e => edit({ position: e.target.value as FindApplyQuery['position'] })}>
                  <option value="any">{t('Qualquer posição')}</option><option value="first">{t('Primeira palavra')}</option><option value="last">{t('Última palavra')}</option>
                </select>
              </label>
              <label>{t('Data de criação')}
                <select value={period} onChange={e => { changed(); setPeriod(e.target.value as SearchPeriod['kind']) }}>
                  <option value="all">{t('Todo o período')}</option><option value="before">{t('Antes de')}</option>
                  <option value="after">{t('Depois de')}</option><option value="between">{t('Entre datas')}</option>
                </select>
              </label>
              {period !== 'all' && <label>{period === 'between' ? t('Data inicial') : period === 'before' ? t('Antes de') : t('Depois de')}
                <input type="date" value={date} onChange={e => { changed(); setDate(e.target.value) }} />
              </label>}
              {period === 'between' && <label>{t('Data final')}
                <input type="date" min={date} value={end} onChange={e => { changed(); setEnd(e.target.value) }} />
              </label>}
            </div>
            <div className="find-apply-checks">
              {([['caseSensitive', t('Distinguir maiúsculas e minúsculas')], ['accentSensitive', t('Distinguir acentos')],
                ['wholeWord', t('Palavra inteira')]] as const).map(([key, label]) =>
                <label key={key}><input type="checkbox" checked={query[key]} onChange={e => edit({ [key]: e.target.checked })} />{label}</label>)}
            </div>
            {query.position !== 'any' && <p className="find-apply-hint">{query.position === 'first'
              ? t('Deixe o termo vazio para usar a primeira palavra de cada linha.')
              : t('Deixe o termo vazio para usar a última palavra de cada linha.')}</p>}
          </details>
          {(inputWarning || validation) && <p id={id} className="find-apply-hint" role="status">{inputWarning || validation}</p>}
        </fieldset>
        <div className="find-apply-buttons">
          <button type="submit" className="primary" aria-describedby={inputWarning || validation ? id : undefined}
            disabled={busy || !!(inputWarning || validation)}>{t('Gerar prévia')}</button>
          {busy && <button type="button" className="cancel" onClick={cancel}>{t('Cancelar operação')}</button>}
          {busy && <span role="status">{progress || t('Pesquisando…')}</span>}
        </div>
      </form>
      {error && <p className="find-apply-warning" role="alert">{error}</p>}
      {preview && <Preview result={preview} query={query} busy={busy} apply={apply} reveal={reveal} />}
    </div>
  </section>
}
