import { t } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, FileText, RefreshCw, Search } from 'lucide-react'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import { documentAnchors } from '../editor/heading-anchors'
import { linkFeedback, type LinkTargets } from '../editor/link-availability'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { type LibraryOccurrence, LINK_PAGE_SIZE } from '../shared/link-occurrences'
import { libraryDestination, noteIdFromLink, noteLink } from '../shared/note-link'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { Dialog, Tool } from './Controls'
import { itemPathLabel } from './Library'
import { LibraryLocations } from './LibraryLocations'
import { applyLabelUpdates } from './link-repair'
import type { PageSession } from './PageSession'
import { refreshLinkIndex } from './use-link-index'
import './link-review.css'

const modes = { names: t('Atualizar nomes'), pending: t('Pendentes'), unavailable: t('Quebrados') }
type Mode = keyof typeof modes
type Row = { link: LibraryOccurrence; mode: Mode; path: string; name?: string }
const key = (row: Row) => row.link.pageId + '/' + row.link.from
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)
const amount = (n: number) => n === 1 ? t('1 link') : t('{0} links', n)

type ReviewContext = { api: DesktopAPI; sessions: Map<string, PageSession> }
export type RenamedNote = { id: string; previousName: string; name: string }
export type RenameReview = RenamedNote & { rows: LibraryOccurrence[]; unreadable: number }

export async function reviewLinks({ api, sessions }: ReviewContext, canceled: () => boolean, rename?: RenamedNote) {
  await refreshLinkIndex(api, undefined, canceled)
  if (canceled()) return
  const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed)
    .map(({ id, editor, writer }) => {
      const doc = editor.state.doc
      const links = documentLinks(doc)
      return { id, revision: writer.savedRevision ?? linkDraftRevision(doc),
        links: rename ? links.filter(link => noteIdFromLink(link.href) === rename.id) : links,
        anchors: rename ? undefined : documentAnchors(doc) }
    })
  const result = await api.queryLinks({ review: true, drafts, href: rename && noteLink(rename.id) })
  // A query by address also returns media and labels already using the new title.
  const rows = rename ? result.rows.filter(link => !link.isMedia && link.label !== rename.name) : result.rows
  return { rows, unreadable: result.unreadable }
}

function RenamePrompt({ rename, close, review }: { rename: RenameReview; close(): void; review(): void }) {
  const previous = rename.rows.filter(link => link.label === rename.previousName).length
  const other = rename.rows.length - previous
  return <Dialog title={t('Atualizar nomes dos links?')} close={close}>
    <div className="rename-links">
      <div className="rename-titles"><span>{rename.previousName}</span><ArrowRight size={16} /><strong>{rename.name}</strong></div>
      {!!previous && <p><strong>{amount(previous)}</strong> {previous === 1 ? t('ainda exibe') : t('ainda exibem')} {t('o título anterior.')}</p>}
      {!!other && <p><strong>{amount(other)}</strong> {other === 1 ? t('tem outro texto e pode ser um alias.') :
        t('têm outros textos e podem ser aliases.')} {other === 1 ? t('Só pode ser selecionado') : t('Só podem ser selecionados')} {t('individualmente.')}</p>}
      <p>{t('A nota já foi renomeada. Os textos dos links só mudam depois da sua confirmação.')}</p>
      {!!rename.unreadable && <p role="alert">{t('Algumas notas não puderam ser consultadas.')}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" data-initial-focus onClick={close}>{t('Manter textos')}</button>
        <button type="button" className="primary" onClick={review}>{t('Revisar links…')}</button>
      </div>
    </div>
  </Dialog>
}

export function LinkReview({ context, items, targets, close, visit, operation, rename }: {
  context: ReviewContext
  rename?: RenameReview
  items: TreeItem[]
  targets: LinkTargets
  close(): void
  visit(row: LibraryOccurrence): void
  operation(delta: number): void
}) {
  const [prompt, setPrompt] = useState(!!rename)
  const [acknowledged, setAcknowledged] = useState(false)
  const [mode, setMode] = useState<Mode>('names')
  const [scope, setScope] = useState('library')
  const [locations, setLocations] = useState<string[]>([])
  const [term, setTerm] = useState('')
  const [offset, setOffset] = useState(0)
  const [selection, setSelection] = useState(new Set<string>())
  const [confirm, setConfirm] = useState(false)
  const [revision, setRevision] = useState(0)
  const [rows, setRows] = useState<Row[]>()
  const [failure, setFailure] = useState('')
  const [warning, setWarning] = useState('')
  const [report, setReport] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)

  // Keep a fixed snapshot for the review. Recheck revisions and titles before saving.
  useEffect(() => {
    if (prompt) return
    let disposed = false
    setRows(undefined)
    setSelection(new Set())
    setConfirm(false)
    setAcknowledged(false)
    setOffset(0)
    setFailure('')
    setWarning('')
    async function load() {
      const result = rename && !revision ? rename : await reviewLinks(context, () => disposed, rename)
      if (!result || disposed) return
      const labels = namesakeLabels(items)
      const found: Row[] = []
      for (const link of result.rows) {
        const dest = libraryDestination(link.href)
        if (!dest) continue
        const feedback = linkFeedback(targets, link.href)
        const item = targets.items.get(dest.id)
        if (rename && (dest.id !== rename.id || item?.name !== rename.name)) continue
        if (feedback) found.push({ link, mode: feedback.state, path: feedback.name ?? '' })
        else if ('anchorId' in dest && item) found.push({ link, mode: 'unavailable',
          path: (dest.kind === 'table' ? (t('Tabela ausente em') + ' ') : (t('Título ausente em') + ' ')) + itemPathLabel(item, targets.items, labels, ' › ') })
        else if (dest.kind === 'note' && item && !link.isMedia && item.name !== link.label)
          found.push({ link, mode: 'names', name: item.name, path: itemPathLabel(item, targets.items, labels, ' › ') })
      }
      if (result.unreadable) setWarning(t('Algumas notas não puderam ser consultadas e ficaram fora da revisão.'))
      setRows(found)
    }
    void load().catch(error => { if (!disposed) setFailure(message(error)) })
    return () => { disposed = true }
  }, [context, items, targets, revision, rename, prompt])

  const scoped = useMemo(() => {
    if (scope === 'library') return rows ?? []
    const chosen = new Set(locations)
    return (rows ?? []).filter(({ link }) => {
      for (let item = targets.items.get(link.pageId); item; item = item.parentId ? targets.items.get(item.parentId) : undefined)
        if (chosen.has(item.id)) return true
      return false
    })
  }, [locations, rows, scope, targets])
  const chosen = scoped.filter(row => selection.has(key(row)))
  const query = searchable(term.trim())
  const matches = confirm ? chosen : scoped.filter(row => row.mode === mode && (!query ||
    searchable([row.link.label, row.path, row.link.sourcePath, row.link.before, row.link.after].join(' ')).includes(query)))
  const visible = matches.slice(offset, offset + LINK_PAGE_SIZE)
  const group = rename ? matches.filter(row => row.link.label === rename.previousName) : matches
  const all = !!group.length && group.every(row => selection.has(key(row)))
  const custom = rename ? chosen.filter(row => row.link.label !== rename.previousName).length : 0
  const needsConsent = !!rename && (custom > 0 || chosen.length > 1)
  const canApply = chosen.length > 0 && (!needsConsent || acknowledged)
  function mark(list: Row[], value: boolean) {
    setSelection(previous => {
      const next = new Set(previous)
      for (const row of list) value ? next.add(key(row)) : next.delete(key(row))
      return next
    })
  }
  async function update() {
    if (locked.current || !confirm || !canApply) return
    locked.current = true
    setBusy(true)
    operation(1)
    try {
      const fresh = await context.api.list()
      const names = new Map(fresh.filter(item => item.kind === 'page').map(item => [item.id, item.name]))
      if (chosen.some(({ link, name }) => names.get(noteIdFromLink(link.href)!) !== name))
        throw Error(t('Uma nota de destino mudou. Recarregue a lista e confira os nomes novamente.'))
      const result = await applyLabelUpdates(context, fresh, chosen.map(row => row.link))
      const summary = result.changed === 1 ? t('1 nome atualizado.') : t('{0} nomes atualizados.', result.changed)
      setReport([summary, ...result.errors].join('\n'))
      setRevision(n => n + 1)
    } catch (error) { setReport(message(error)) }
    finally {
      operation(-1)
      locked.current = false
      setBusy(false)
    }
  }
  function dismiss() {
    if (locked.current) return
    if (confirm) { setConfirm(false); setAcknowledged(false); setOffset(0) }
    else close()
  }
  if (rename && prompt) return <RenamePrompt rename={rename} close={close} review={() => setPrompt(false)} />
  return <Dialog key={confirm ? 'confirm' : 'review'} title={confirm ? t('Confirmar atualização dos nomes') : t('Revisar links')} close={dismiss}>
    <div className="link-review">
      {confirm ? <p>{t('Somente o texto dos links selecionados será substituído. Os endereços serão mantidos.')}</p> : <>
        <nav aria-label={t('Revisão de links')}>
          {rename ? <strong>{t('Links para “{0}”', rename.name)}</strong> : (Object.keys(modes) as Mode[]).map(tab => <button type="button" key={tab} aria-pressed={tab === mode}
            onClick={() => { setMode(tab); setTerm(''); setOffset(0); setReport('') }}>
            {modes[tab]} {rows && <span>({scoped.filter(row => row.mode === tab).length})</span>}
          </button>)}
          <Tool label={t('Recarregar links')} onClick={() => { setRevision(n => n + 1); setReport('') }}><RefreshCw /></Tool>
        </nav>
        <div className="review-filter">
          <select aria-label={t('Onde procurar os links')} value={scope} onChange={e => {
            setScope(e.target.value); setSelection(new Set()); setOffset(0)
          }}>
            <option value="library">{t('Toda a biblioteca')}</option>
            <option value="custom">{t('Escolher cadernos e notas')}</option>
          </select>
          <div className="preference-search"><Search size={16} />
            <input type="search" aria-label={t('Filtrar links')} placeholder={t('Filtrar por nome, texto ou caminho')}
              value={term} onChange={e => { setTerm(e.target.value); setOffset(0) }} />
          </div>
        </div>
        {scope === 'custom' && <LibraryLocations label={t('Origens dos links, incluindo subcadernos')} items={items}
          selected={locations} change={ids => { setLocations(ids); setOffset(0); setSelection(new Set()) }} />}
        {rename ? <p>{t('O título anterior era “{0}”. Selecione outros textos individualmente se quiser substituir possíveis aliases.', rename.previousName)}</p>
          : mode === 'names' ? <p>{t('Confira o texto atual e o nome da nota de destino. A lista inclui aliases personalizados. Marque apenas os que quiser substituir.')}</p> : <p>{t('Abra a ocorrência para consultar ou editar o vínculo na nota de origem.')}</p>}
      </>}
      {failure && <p role="alert" className="danger">{failure}</p>}
      {warning && <p role="alert">{warning}</p>}
      {report && <p className="review-result" role="status">{report}</p>}
      {rows && !failure ? <>
        {mode === 'names' && !confirm && !!group.length && <label className="pref-check">
          <input type="checkbox" checked={all} onChange={e => mark(group, e.target.checked)} />
          {rename ? t('Selecionar links com o título anterior') : t('Selecionar todos os resultados')} ({group.length})
        </label>}
        {!matches.length ? <p role="status">{scope === 'custom' && !locations.length ? t('Escolha uma ou mais origens.') :
          mode === 'names' ? t('Nenhum nome de link diferente do título da nota.') : t('Nenhum link encontrado.')}</p> :
          <ul key={mode + '/' + offset + '/' + confirm} aria-label={t('Ocorrências')}>
            {visible.map(row => {
              const { link } = row
              const name = link.sourcePath + ' · ' + link.label +
                (link.repetitions > 1 ? ' · ' + link.occurrenceNumber + '/' + link.repetitions : '')
              const text = <span className="review-entry">
                <small>{link.sourcePath}{link.repetitions > 1 && ' · ' + link.occurrenceNumber + '/' + link.repetitions}
                  {rename && link.label !== rename.previousName && <b> {t('· Possível alias')}</b>}</small>
                <span><strong>{link.label}</strong>{row.name && <><ArrowRight size={14} />
                  <strong title={row.path}>{row.name}</strong></>}</span>
                {row.name && row.path !== row.name && <small>{t('Destino · {0}', row.path)}</small>}
                {!row.name && row.path && row.path !== link.label && <small>{row.path}</small>}
                {(link.before || link.after) && <small>{link.before}<b>{link.label}</b>{link.after}</small>}
              </span>
              return <li key={key(row)}>{confirm ? text : mode === 'names' ? <label>
                <input type="checkbox" aria-label={name + ' → ' + row.name} checked={selection.has(key(row))}
                  onChange={e => mark([row], e.target.checked)} />{text}
              </label> : <button type="button" aria-label={t('Abrir citação · {0}', name)} onClick={() => visit(link)}>
                <FileText size={16} />{text}<ArrowRight size={16} /></button>}</li>
            })}
          </ul>}
      </> : !failure && <p role="status">{t('Consultando a biblioteca…')}</p>}
      {matches.length > LINK_PAGE_SIZE && <footer>
        <button type="button" disabled={busy || !offset} onClick={() => setOffset(offset - LINK_PAGE_SIZE)}>{t('Anterior')}</button>
        <span>{t('Página')} {offset / LINK_PAGE_SIZE + 1} {t('de')} {Math.ceil(matches.length / LINK_PAGE_SIZE)}</span>
        <button type="button" disabled={busy || offset + LINK_PAGE_SIZE >= matches.length} onClick={() => setOffset(offset + LINK_PAGE_SIZE)}>{t('Próxima')}</button>
      </footer>}
      {confirm && needsConsent && <label className="pref-check review-replace-warning">
        <input type="checkbox" checked={acknowledged} disabled={busy} onChange={e => setAcknowledged(e.target.checked)} />
        {t('Confirmo a substituição do texto de')} {amount(chosen.length)}
        {custom > 0 && (custom === 1 ? t(', incluindo 1 possível alias') : t(', incluindo {0} possíveis aliases', custom))}.
      </label>}
      <div className="dialog-actions">
        {mode === 'names' && !!chosen.length && <span>{amount(chosen.length)} {chosen.length === 1 ? t('selecionado') : t('selecionados')}</span>}
        <button type="button" className="cancel" disabled={busy} data-initial-focus={confirm || undefined} onClick={dismiss}>{confirm ? t('Voltar') : t('Fechar')}</button>
        {mode === 'names' && <button type="button" disabled={busy || !chosen.length || (confirm && !canApply)} className="primary"
          onClick={() => { if (confirm) void update(); else { setReport(''); setOffset(0); setConfirm(true) } }}>
          {busy ? t('Atualizando…') : confirm ? t('Atualizar nomes') : t('Conferir seleção')}
        </button>}
      </div>
    </div>
  </Dialog>
}
