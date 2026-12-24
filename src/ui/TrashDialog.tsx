import { getLanguage, t } from '../i18n'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Folder, RotateCcw, Trash2 } from 'lucide-react'
import type { DesktopAPI, TrashEntry, TreeItem } from '../shared/api'
import { hasOriginalTrashLocation } from '../shared/tree'
import { Dialog } from './Controls'
import { LibraryIcon } from './LibraryIcon'
import { trail } from './Library'
import { describeItemCounts, describeTrashCounts, describeTrashItems, libraryActionMessage } from './library-action-summary'
import type { LibraryNotice } from './LibraryNotices'
import { ReferenceLinks, type ReferenceContext, useReferenceCounts } from './RemovalReferences'

interface Props extends ReferenceContext {
  api: ReferenceContext['api'] & Pick<DesktopAPI, 'listTrash' | 'restore' | 'purgeTrash'>
  focusEntryId?: string
  items: TreeItem[]
  close: () => void
  onItemCountChange?: (count: number) => void
  onRestore: (item: TreeItem) => Promise<void>
  onNotice: (notice: LibraryNotice) => void
  notices?: ReactNode
}

type Operation = 'restore' | 'purge' | 'empty'
type Confirmation = { kind: Operation; entries: TrashEntry[]; hasOriginals: boolean }
const date = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'short', timeStyle: 'short' })
const itemCount = (entries: TrashEntry[]) => entries.reduce((sum, entry) => sum + entry.notebookCount + entry.pageCount, 0)
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

function originalOrder(entries: TrashEntry[]) {
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  const ordered: TrashEntry[] = []
  const visited = new Set<string>()
  function visit(entry: TrashEntry) {
    if (visited.has(entry.id)) return
    visited.add(entry.id)
    const parent = byId.get(entry.parentEntryId ?? entry.parentId ?? '')
    if (parent) visit(parent)
    ordered.push(entry)
  }
  entries.forEach(visit)
  return ordered
}

export function TrashDialog({ api, items, close, onItemCountChange, onRestore, onNotice, notices, focusEntryId, sessions, visit }: Props) {
  const [entries, setEntries] = useState<TrashEntry[] | null>(null)
  const total = entries && itemCount(entries)
  useEffect(() => {
    if (total !== null) onItemCountChange?.(total)
  }, [total, onItemCountChange])
  const [selected, setSelected] = useState(new Set<string>())
  const [refresh, setRefresh] = useState(0)
  const [action, setAction] = useState<Confirmation | null>(null)
  const [destination, setDestination] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const treeNeedsRefresh = useRef<TreeItem | null>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const selectedEntries = entries?.filter(entry => selected.has(entry.id)) ?? []
  const allSelected = !!entries?.length && selectedEntries.length === entries.length
  const focusRow = useRef<HTMLLIElement>(null)
  const aligned = useRef(false)
  const groups = useMemo(() => entries?.length
    ? Object.fromEntries(entries.map(entry => [entry.id, entry.memberIds ?? [entry.id]]))
    : null, [entries])
  const references = useReferenceCounts({ api, sessions, items }, groups)
  const purgeLinks = action?.entries.reduce((total, entry) => total + (references.counts?.[entry.id]?.links ?? 0), 0)

  useLayoutEffect(() => {
    if (focusRow.current) {
      aligned.current = false
      focusRow.current.focus({ preventScroll: true })
      focusRow.current.scrollIntoView({ block: 'center' })
    }
  }, [focusEntryId, entries !== null])

  // Counts arrive asynchronously and may increase the height of earlier rows.
  useLayoutEffect(() => {
    if (!references.counts || aligned.current) return
    aligned.current = true
    if (focusRow.current === document.activeElement) focusRow.current?.scrollIntoView({ block: 'nearest' })
  }, [references.counts])

  useEffect(() => {
    let open = true
    api.listTrash().then(rows => {
      if (!open) return
      setEntries(rows)
      setSelected(current => new Set(rows.filter(entry => current.has(entry.id)).map(entry => entry.id)))
    }, cause => { if (open) setError(message(cause)) })
    return () => { open = false }
  }, [api, refresh])

  useEffect(() => {
    if (action && action.kind !== 'restore') cancelButton.current?.focus()
  }, [action])

  function toggle(id: string) {
    setSelected(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function confirm(kind: Operation, targets: TrashEntry[]) {
    if (locked.current || !targets.length) return
    const parents = new Set(items.filter(item => item.kind === 'notebook').map(item => item.id))
    const restoring = new Set(targets.filter(item => item.kind === 'notebook').map(item => item.id))
    const hasOriginals = targets.every(entry => entry.parentId === null ? hasOriginalTrashLocation(entry) :
      parents.has(entry.parentId) || restoring.has(entry.parentEntryId ?? entry.parentId))
    setDestination(hasOriginals ? 'original' : '')
    setError('')
    setNotice('')
    setAction({ kind, entries: targets, hasOriginals })
  }

  async function refreshTree() {
    if (treeNeedsRefresh.current) {
      await onRestore(treeNeedsRefresh.current)
      treeNeedsRefresh.current = null
    }
  }

  async function apply() {
    if (!action || locked.current || (action.kind === 'restore' && !destination)) return
    locked.current = true
    setBusy(true)
    const restore = action.kind === 'restore'
    const targets = restore && destination === 'original' ? originalOrder(action.entries) : action.entries
    const done = new Set<string>()
    const failed = new Set<string>()
    const errors: string[] = []
    const counts = { notebookCount: 0, pageCount: 0 }
    let pendingFiles = 0
    try {
      for (const [index, entry] of targets.entries()) {
        setProgress(t('{0}{1} de {2}…', (restore ? (t('Restaurando') + ' ') : (t('Excluindo') + ' ')), (index + 1), targets.length))
        try {
          if (restore) {
            const parent = destination === 'original' ? entry.parentId : destination === 'root' ? null : destination
            treeNeedsRefresh.current = await api.restore(entry.id, parent)
          } else {
            pendingFiles += await api.purgeTrash(entry.id)
          }
          done.add(entry.id)
          counts.notebookCount += entry.notebookCount
          counts.pageCount += entry.pageCount
        } catch (cause) {
          errors.push('“' + entry.name + '” — ' + message(cause))
          failed.add(entry.id)
        }
      }
      // Each success already committed in the main process. Only failed entries
      // may be retried, even if the subsequent refresh also fails.
      setEntries(rows => rows?.filter(entry => !done.has(entry.id)) ?? [])
      setSelected(current => new Set([...current, ...failed].filter(id => !done.has(id))))
      setAction(null)
      if (done.size) {
        const summary = pendingFiles
          ? libraryActionMessage(counts, 'remove', t('da lixeira'))
          : libraryActionMessage(counts, restore ? 'restore' : 'delete')
        onNotice({
          tone: restore ? 'restore' : 'delete',
          message: action.kind === 'empty' && !failed.size ? t('Lixeira esvaziada. {0}', summary) : summary,
        })
      }
      if (pendingFiles) {
        const files = pendingFiles + (pendingFiles === 1 ? (' ' + t('arquivo')) : (' ' + t('arquivos')))
        setNotice(t('A exclusão física de {0} está pendente. O {app} tentará novamente na próxima abertura.', files))
      }
      try { await refreshTree() } catch (cause) { errors.push(message(cause)) }
      setError(errors.join('\n'))
      setRefresh(n => n + 1)
    } finally {
      locked.current = false
      setBusy(false)
      setProgress('')
    }
  }

  const target = action?.entries.length === 1 ? action.entries[0] : null
  const archivedParent = action?.kind === 'restore' && target && !action.hasOriginals
    ? entries?.find(entry => entry.id === (target.parentEntryId ?? target.parentId)) : null
  const affected = action ? describeTrashItems(itemCount(action.entries)) : ''
  const subject = target ? '“' + target.name + '”' : affected
  return (
    <>
      <Dialog title={t('Lixeira')} close={() => { if (!locked.current && !action) close() }}>
        <div className="trash-browser">
          {error && <div className="trash-error" role="alert">
            {error}
            <button type="button" disabled={busy} onClick={() => {
              setError('')
              setRefresh(n => n + 1)
              void refreshTree().catch(cause => setError(message(cause)))
            }}>{t('Atualizar')}</button>
          </div>}
          {notice && <p className="trash-notice" role="status">{notice}</p>}
          {references.status}
          {entries === null && !error && <p role="status">{t('Carregando itens…')}</p>}
          {entries?.length === 0 && <p className="trash-empty"><Trash2 /> {t('Lixeira vazia.')}</p>}
          {!!entries?.length && <>
            <div className="trash-controls">
              <label className="trash-select-all">
                <input type="checkbox" checked={allSelected} disabled={busy}
                  ref={input => { if (input) input.indeterminate = !allSelected && selectedEntries.length > 0 }}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(entries.map(entry => entry.id)))} />
                {t('Selecionar todos')}</label>
              <span className="trash-count" aria-live="polite">
                {describeTrashCounts(entries.length, total ?? 0)}
              </span>
              <button type="button" className="trash-empty-action" disabled={busy}
                onClick={() => confirm('empty', entries)}>{t('Esvaziar lixeira')}</button>
            </div>
            {!!selectedEntries.length && <div className="trash-selection-actions">
              <span className="trash-count" aria-live="polite">
                {t('Seleção')} · {describeTrashCounts(selectedEntries.length, itemCount(selectedEntries))}
              </span>
              <button type="button" disabled={busy} onClick={() => confirm('restore', selectedEntries)}>{t('Restaurar selecionados')}</button>
              <button type="button" disabled={busy} onClick={() => confirm('purge', selectedEntries)}>{t('Excluir selecionados')}</button>
            </div>}
            <ul aria-label={t('Itens na lixeira')} className="trash-items">
              {entries.map(entry => {
                const deletedAt = Date.parse(entry.deletedAt ?? '')
                const count = references.counts?.[entry.id]
                const highlight = entry.id === focusEntryId
                return <li key={entry.id} aria-label={entry.name} ref={highlight ? focusRow : undefined}
                  tabIndex={highlight ? -1 : undefined} className={highlight ? 'trash-focus' : undefined}>
                  <div className="trash-row">
                    <input type="checkbox" aria-label={t('Selecionar {0}', entry.name)}
                      checked={selected.has(entry.id)} disabled={busy} onChange={() => toggle(entry.id)} />
                    <LibraryIcon item={entry} standard={Folder} className="trash-kind"
                      label={entry.kind === 'page' ? t('Nota') : t('Caderno')} />
                    <div className="trash-details">
                      <strong>{entry.name}</strong>
                      {entry.kind === 'notebook' && <small>{describeItemCounts(entry)}</small>}
                      <small>{entry.parentPath || (entry.parentId === null && hasOriginalTrashLocation(entry) ? t('Raiz da biblioteca') : t('Origem desconhecida'))}</small>
                      {Number.isFinite(deletedAt) && <time dateTime={entry.deletedAt!}>{date.format(deletedAt)}</time>}
                      {groups && count && count.links > 0 && <ReferenceLinks api={api} sessions={sessions}
                        ids={groups[entry.id]} generation={references.generation} count={count} disabled={busy}
                        visit={row => { close(); visit(row) }} />}
                    </div>
                    <button type="button" className="trash-restore" disabled={busy} onClick={() => confirm('restore', [entry])}>
                      <RotateCcw /> {t('Restaurar')}</button>
                    <button type="button" className="trash-purge" aria-label={t('Excluir permanentemente')} title={t('Excluir permanentemente')}
                      disabled={busy} onClick={() => confirm('purge', [entry])}><Trash2 /></button>
                  </div>
                </li>
              })}
            </ul>
          </>}
        </div>
        {notices}
      </Dialog>
      {action && <Dialog title={action.kind === 'restore' ? t('Restaurar da lixeira') :
        action.kind === 'empty' ? t('Esvaziar lixeira') : t('Excluir permanentemente')}
        close={() => { if (!locked.current) setAction(null) }}>
        <form className="trash-confirmation" onSubmit={event => { event.preventDefault(); void apply() }}>
          {action.kind === 'restore' ? <>
            <p>{t('Restaurar {0} na biblioteca?', subject)}</p>
            {!action.hasOriginals && <p>{target ? t('O caderno original está indisponível. Escolha outro destino.') :
              t('Alguns locais originais estão indisponíveis. O caderno que você escolher receberá todos os itens selecionados.')}</p>}
            {archivedParent && <button type="button" className="restore-parent" disabled={busy}
              onClick={() => confirm('restore', [archivedParent])}>{t('Restaurar o caderno “{0}” primeiro', archivedParent.name)}</button>}
            <label>{t('Caderno de destino')}<select required value={destination} disabled={busy} onChange={event => setDestination(event.target.value)}>
                {!action.hasOriginals && <option value="" disabled>{t('Escolher destino…')}</option>}
                {action.hasOriginals && <option value="original">{target ? t('Local original') : t('Locais originais')}</option>}
                <option value="root">{t('Raiz da biblioteca')}</option>
                <option value="recovered">{t('Recuperados')}</option>
                {items.filter(item => item.kind === 'notebook').map(item =>
                  <option key={item.id} value={item.id}>{trail(items, item.id).map(n => n.name).join(' / ')}</option>)}
              </select>
            </label>
          </> : <>
            <p>{action.kind === 'empty' ? t('Excluir permanentemente todos os itens da Lixeira ({0})?', affected) :
              t('Excluir {0} permanentemente?', subject)}</p>
            {action.entries.some(entry => entry.kind === 'notebook') && <p>{t('Os subcadernos e notas arquivados nesses cadernos também serão excluídos.')}</p>}
            {references.status}
            {!!purgeLinks && <p className="reference-warning">
              {purgeLinks === 1 ? t('Um link em uma nota ativa ainda aponta') : t('{0} links em notas ativas ainda apontam', purgeLinks)}
              {target ? (' ' + t('para este item.')) : (' ' + t('para os itens selecionados.'))} {t('Após a exclusão, será preciso corrigir')}{purgeLinks === 1 ? (' ' + t('o link')) : (' ' + t('os links'))} {t('manualmente.')}</p>}
            <p>{t('Esta ação é irreversível.')}</p>
          </>}
          {!target && action.kind !== 'empty' && <ul className="trash-targets" aria-label={t('Itens selecionados')}>
            {action.entries.map(entry => <li key={entry.id}>{entry.name}{entry.parentPath && <small> · {entry.parentPath}</small>}</li>)}
          </ul>}
          {progress && <p role="status">{progress}</p>}
          <div className="dialog-actions">
            <button type="button" className="cancel" ref={cancelButton} disabled={busy} onClick={() => setAction(null)}>{t('Cancelar')}</button>
            <button type="submit" className={action.kind === 'restore' ? 'primary' : 'destructive'}
              disabled={busy || (action.kind === 'restore' && !destination)}>
              {action.kind === 'restore' ? t('Confirmar restauração') : t('Confirmar exclusão permanente')}
            </button>
          </div>
        </form>
      </Dialog>}
    </>
  )
}
