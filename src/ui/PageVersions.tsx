import { getLanguage, t } from '../i18n'
import { Fragment, memo, useEffect, useRef, useState } from 'react'
import { Bookmark, BookmarkPlus, Clock3, Copy, FilePlus2, History, Settings2, Trash2 } from 'lucide-react'
import type { DesktopAPI, PageSnapshot, PageVersion, Preferences, TreeItem } from '../shared/api'
import { parseDocument } from '../editor/codec'
import { Dialog } from './Controls'
import { previewDocument } from './TemplatePreview'
import { VersionDiff } from './VersionDiff'
import './page-versions.css'

export interface VersionsSource {
  page: TreeItem
  versions: PageVersion[]
  current?: PageSnapshot
  warning?: string
}

const day = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'long' })
const time = new Intl.DateTimeFormat(getLanguage(), { timeStyle: 'medium' })
const size = new Intl.NumberFormat(getLanguage(), { maximumFractionDigits: 1 })
const modes = [['preview', t('Prévia')], ['changes', t('Alterações')], ['markdown', 'Markdown']] as const
type Mode = typeof modes[number][0]
type Loaded = { id: string; markdown: string } | { id: string; error: string }
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

const Preview = memo(function Preview({ markdown }: { markdown: string }) {
  if (markdown.length < 250_000) {
    try { return previewDocument(parseDocument(markdown).toJSON()) }
    catch { /* Keep incompatible versions readable and selectable. */ }
  }
  return <pre>{markdown}</pre>
})

// Chromium disables keyboard selection (Shift + arrows, Home, End) on native
// readonly textareas. Block edits at the input boundary and keep the caret.
function MarkdownSource({ markdown, select }: { markdown: string; select(text: string): void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const element = field.current!
    const block = (event: Event) => event.preventDefault()
    element.addEventListener('beforeinput', block)
    return () => element.removeEventListener('beforeinput', block)
  }, [])
  return <textarea ref={field} aria-label={t('Markdown da versão')} aria-readonly="true" spellCheck={false}
    value={markdown} onChange={() => {}} onDrop={event => event.preventDefault()}
    onSelect={({ currentTarget: el }) => select(el.value.slice(el.selectionStart, el.selectionEnd))} />
}

function VersionList({ rows, selected, select, disabled, named, setNamed }: {
  rows: PageVersion[]; selected: string; select(id: string): void; disabled: boolean
  named: boolean; setNamed(value: boolean): void
}) {
  const [count, setCount] = useState(100)
  const hasNames = rows.some(row => row.label)
  const filtered = named && hasNames ? rows.filter(row => row.label) : rows
  const today = day.format(new Date())
  let lastDay = ''
  return <aside aria-label={t('Versões salvas')}>
    <div className="versions-filter">
      <strong>{filtered.length} {filtered.length === 1 ? t('versão') : t('versões')}</strong>
      {hasNames && <button type="button" aria-pressed={named} disabled={disabled}
        title={t('Mostrar apenas versões com nome')}
        onClick={() => {
          if (!named) select(rows.find(row => row.label)!.id)
          else setCount(Math.max(count, rows.findIndex(row => row.id === selected) + 1))
          setNamed(!named)
        }}><Bookmark />{t('Com nome')}</button>}
    </div>
    <div className="versions-list" key={String(named)} onKeyDown={event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'))
      const next = buttons[buttons.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)]
      event.preventDefault()
      next?.focus()
      next?.click()
    }}>
      {filtered.slice(0, count).map(row => {
        const date = new Date(row.createdAt)
        const dateLabel = day.format(date)
        const header = lastDay !== dateLabel
        lastDay = dateLabel
        return <Fragment key={row.id}>
          {header && <h3>{dateLabel === today ? t('Hoje') : dateLabel}</h3>}
          <button type="button" onClick={() => select(row.id)} disabled={disabled} aria-pressed={row.id === selected}
            data-initial-focus={!disabled && row.id === selected ? '' : undefined}
            title={row.label || dateLabel} tabIndex={row.id === selected ? 0 : -1}>
            {row.label ? <Bookmark /> : <Clock3 />}
            <span><strong>{row.label || t('Automática')}</strong>
              <small><time dateTime={row.createdAt}>{time.format(date)}</time> · {row.bytes < 1024
                ? row.bytes + ' B' : size.format(row.bytes / 1024) + ' KB'}</small>
            </span>
          </button>
        </Fragment>
      })}
      {filtered.length > count && <button type="button" onClick={() => setCount(count + 100)}>{t('Ver mais versões')}</button>}
    </div>
  </aside>
}

export function PageVersions({ api, source, prefs, naming, close, settings, restored }: {
  api: DesktopAPI; source: VersionsSource; prefs: Preferences; naming: boolean
  close(): void; settings(): void; restored(copy: TreeItem): void
}) {
  const { page, current, warning } = source
  const [rows, setRows] = useState(source.versions)
  const [named, setNamed] = useState(false)
  const [selected, setSelected] = useState(rows[0]?.id)
  const [mode, setMode] = useState<Mode>('preview')
  const [loaded, setLoaded] = useState<Loaded>()
  const [action, setAction] = useState<'name' | 'delete' | null>(naming && current ? 'name' : null)
  const [label, setLabel] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const preview = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const active = loaded?.id === selected ? loaded : undefined
  const markdown = active && 'markdown' in active ? active.markdown : undefined

  useEffect(() => {
    if (!selected) return
    let disposed = false
    api.readPageVersion(page.id, selected).then(
      markdown => { if (!disposed) setLoaded({ id: selected, markdown }) },
      error => { if (!disposed) setLoaded({ id: selected, error: message(error) }) },
    )
    return () => { disposed = true }
  }, [api, page.id, selected])
  useEffect(() => { if (action === 'name') input.current?.focus() }, [action])
  useEffect(() => {
    list.current?.querySelector('.versions-list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, rows])
  useEffect(() => {
    if (mode !== 'preview') return
    const update = () => {
      const selection = document.getSelection()
      setExcerpt(selection && preview.current?.contains(selection.anchorNode) &&
        preview.current.contains(selection.focusNode) ? selection.toString() : '')
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [mode])

  function select(id: string, tab = mode) {
    if (lock.current) return
    if (selected !== id || mode !== tab) setExcerpt('')
    setSelected(id)
    setMode(tab)
    setError('')
    setStatus('')
    setAction(null)
  }
  async function run(operation: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setStatus('')
    try { await operation() }
    catch (error) { setError(message(error)) }
    finally { lock.current = false; setBusy(false) }
  }
  async function save() {
    if (!current) return
    const version = await api.savePageVersion(page.id, current.revision, label.trim())
    // Insertion may evict older automatic entries under the library's size limit.
    setRows(await api.listPageVersions(page.id))
    setSelected(version.id)
    setMode('preview')
    setAction(null)
    setExcerpt('')
    setLabel('')
    setStatus(t('Versão salva.'))
  }
  async function remove() {
    await api.deletePageVersion(page.id, selected)
    const remaining = rows.filter(row => row.id !== selected)
    const next = named ? remaining.find(row => row.label) : null
    if (!next) setNamed(false)
    setRows(remaining)
    setSelected(next?.id ?? remaining[0]?.id)
    setAction(null)
    setExcerpt('')
    setStatus(t('Versão excluída.'))
  }

  return <Dialog title={t('Histórico de versões')} close={() => {
    if (lock.current) return
    if (action) { setAction(null); setError('') }
    else close()
  }}>
    <div className="page-versions">
      <div className="versions-toolbar">
        <div>
          <strong title={page.name}>{page.name}</strong>
          <small>{prefs.versionHistoryEnabled ? t('Automáticas após alterações · intervalo de {0} min', prefs.versionIntervalMinutes) : t('Automáticas desativadas')} {t('· {0} dias · {1} MB na biblioteca', prefs.versionRetentionDays, prefs.versionStorageMB)}</small>
        </div>
        <button type="button" onClick={settings} disabled={busy || !!action}
          title={t('Configurar histórico de versões')} aria-label={t('Configurar histórico de versões')}><Settings2 /></button>
        <button type="button" onClick={() => { setAction('name'); setStatus(''); setError('') }}
          disabled={busy || !current || !!action}><BookmarkPlus />{t('Salvar versão com nome…')}</button>
      </div>
      {warning && <div role="alert">{warning}</div>}
      {action === 'name' && <form onSubmit={event => { event.preventDefault(); void run(save) }}>
        <input ref={input} disabled={busy} maxLength={80} placeholder={t('Nome da versão atual')} aria-label={t('Nome da versão')}
          value={label} onChange={event => setLabel(event.target.value)} />
        <small>{t('Versões com nome não expiram.')}</small>
        <button type="button" disabled={busy} onClick={() => { setAction(null); setError('') }}>{t('Cancelar')}</button>
        <button className="primary" disabled={busy || !label.trim()}>{t('Salvar versão')}</button>
      </form>}
      {error && <div role="alert">{error}</div>}
      {rows.length ? <div ref={list} className="versions-content">
        <VersionList rows={rows} selected={selected} select={select} disabled={busy || !!action} named={named} setNamed={setNamed} />
        <div className="versions-main">
          <div className="versions-tabs" role="group" aria-label={t('Visualização da versão')}>
            {modes.map(([tab, label]) => <button type="button" key={tab} onClick={() => select(selected, tab)}
              disabled={busy || !!action || (tab === 'changes' && !current)} aria-pressed={tab === mode}>{label}</button>)}
            <button type="button" aria-label={t('Excluir versão')} title={t('Excluir versão')} disabled={busy || !!action}
              onClick={() => { setAction('delete'); setError(''); setStatus('') }}><Trash2 /></button>
          </div>
          {action === 'delete' && <div className="versions-delete" role="alert">
            {t('Excluir esta versão definitivamente?')}<button type="button" autoFocus disabled={busy} onClick={() => { setAction(null); setError('') }}>{t('Cancelar')}</button>
            <button type="button" className="cancel" disabled={busy} onClick={() => run(remove)}>{t('Excluir versão')}</button>
          </div>}
          {!active ? <div className="versions-empty">{t('Carregando versão…')}</div>
            : 'error' in active ? <div role="alert">{active.error}</div>
            : mode === 'changes' && current ? <VersionDiff before={active.markdown} after={current.markdown} />
            : mode === 'markdown' ? <MarkdownSource key={selected} markdown={active.markdown} select={setExcerpt} />
            : <div ref={preview} key={selected} role="region" aria-label={t('Prévia da versão')} tabIndex={0} className="template-preview">
              <Preview markdown={active.markdown} />
            </div>}
        </div>
      </div> : <div className="versions-empty">
        <History /><strong>{t('Ainda não há versões desta nota')}</strong>
        <span>{prefs.versionHistoryEnabled ? t('Ao editar uma nota com conteúdo, você guarda a versão anterior automaticamente.') :
          t('A criação automática está desativada nas preferências.')}</span>
        <span>{t('Você também pode salvar a versão atual com um nome.')}</span>
      </div>}
      <div className="versions-footer">
        <small role="status">{status || t('A restauração copia o corpo da nota. A original fica intacta.')}</small>
        {!!rows.length && <>
          <button type="button" disabled={busy || !!action || markdown === undefined} onMouseDown={event => event.preventDefault()}
            onClick={() => run(async () => {
              await api.copyDraft(excerpt || markdown!)
              setStatus(excerpt ? t('Trecho copiado.') : t('Markdown copiado.'))
            })}><Copy />{excerpt ? t('Copiar trecho') : t('Copiar Markdown')}</button>
          <button type="button" className="primary" disabled={busy || !!action || markdown === undefined}
            onClick={() => run(async () => restored(await api.restorePageVersion(page.id, selected)))}>
            <FilePlus2 />{t('Restaurar em nova nota')}</button>
        </>}
      </div>
    </div>
  </Dialog>
}
