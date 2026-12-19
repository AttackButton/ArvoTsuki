import { t } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, FilePlus2, Folder, Link2, RotateCcw, Search, Trash2 } from 'lucide-react'
import type { LinkTargetInfo, DesktopAPI, Preferences, TreeItem } from '../shared/api'
import type { Tag } from '../shared/tags'
import type { HeaderIndex } from '../shared/header-index'
import { hasOriginalTrashLocation, isItemName } from '../shared/tree'
import { Dialog } from './Controls'
import { notebookPath, trail } from './Library'
import { LibraryIcon } from './LibraryIcon'
import { LinkScopes, LinkMatches, matchDescription, useLinkChoices, useLinkScope } from './LinkPicker'
import { linkQuery, matchedChoices } from './link-search'
import { prepareLinkRepair, type RepairPlan, type RepairSource } from './link-repair'
import type { PageSession } from './PageSession'
import './link-recovery.css'

const noItems: TreeItem[] = []
type Step = 'choose' | 'existing' | 'create'
export type RecoveryRequest = {
  id: string
  source: RepairSource
  info: Extract<LinkTargetInfo, { state: 'trash' | 'missing' }>
  step?: Step
}
export type RecoveryAction =
  | { kind: 'restore'; parent: string | null }
  | { kind: 'repair'; plan: RepairPlan; all: boolean; destination: { id: string } | { name: string } }

export function canRestoreHere(entry: Extract<LinkTargetInfo, { state: 'trash' }>['entry'], items: TreeItem[]) {
  return hasOriginalTrashLocation(entry) &&
    (entry.parentId === null || items.some(item => item.kind === 'notebook' && item.id === entry.parentId))
}

export function LinkRecoveryDialog({ request, context, items, prefs, tags, headers, busy, error, close, viewTrash, apply, location }: {
  request: RecoveryRequest
  context: { api: DesktopAPI; sessions: Map<string, PageSession> }
  items: TreeItem[]
  tags: Tag[]
  headers?: HeaderIndex
  prefs: Preferences
  busy: boolean
  error: string
  close: () => void
  viewTrash: (id: string) => void
  apply: (action: RecoveryAction) => void
  location: string
}) {
  const { info, source } = request
  const [step, setStep] = useState<Step>(request.step ?? 'choose')
  const [name, setName] = useState(source.label)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState('')
  const [all, setAll] = useState(false)
  const [parent, setParent] = useState('')
  const [plan, setPlan] = useState<RepairPlan>()
  const [failure, setFailure] = useState('')
  const list = useRef<HTMLUListElement>(null)
  const choosing = info.state === 'missing' && step === 'existing'
  const choices = useLinkChoices(choosing ? items : noItems, prefs.linkTargetAliases, tags, headers)
  const fields = useLinkScope(choices, headers)
  const query = useMemo(() => linkQuery(search, fields.scope, false), [search, fields.scope])
  const matches = useMemo(() => matchedChoices(choices.filter(choice => choice.item.kind === 'page'),
    query, true), [choices, query])

  useEffect(() => {
    if (info.state !== 'missing') return
    setPlan(undefined)
    setFailure('')
    setAll(false)
    const controller = new AbortController()
    prepareLinkRepair(context, items, source, controller.signal).then(value => {
      if (!controller.signal.aborted) setPlan(value)
    }, cause => { if (!controller.signal.aborted) setFailure(cause instanceof Error ? cause.message : String(cause)) })
    return () => controller.abort()
  }, [info, context, items, source])

  const cancel = <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
  const alert = (error || failure) && <p className="danger" role="alert">{error || failure}</p>
  if (info.state === 'trash') {
    const { entry } = info
    const original = canRestoreHere(entry, items)
    const grouped = entry.id !== info.item.id
    return <Dialog title={t('Nota encontrada na Lixeira')} close={close}>
      <div className="link-recovery">
        <p>{t('A nota')} <strong>“{info.item.name}”</strong> {t('está na Lixeira. Deseja restaurá-la?')}</p>
        <p className="recovery-path"><Folder size={16} />{info.path}</p>
        {grouped && <p className="recovery-group">{t('A nota foi excluída com o caderno')} <strong>“{entry.name}”</strong>{t('. A restauração inclui todo o caderno (')}{entry.pageCount === 1 ? t('1 nota') : t('{0} notas', entry.pageCount)}).</p>}
        {!original && <label>{t('O local original está indisponível. Escolha um destino')}<select value={parent} onChange={e => setParent(e.target.value)} disabled={busy}>
            <option value="" disabled>{t('Escolher destino…')}</option>
            <option value="root">{t('Raiz da biblioteca')}</option>
            <option value="recovered">{t('Recuperados')}</option>
            {items.filter(item => item.kind === 'notebook').map(item => <option key={item.id} value={item.id}>
              {notebookPath(items, trail(items, item.id), ' › ')}
            </option>)}
          </select>
        </label>}
        {alert}
        <div className="dialog-actions">
          {cancel}
          <button type="button" disabled={busy} onClick={() => viewTrash(entry.id)}><Trash2 />{t('Ver na Lixeira')}</button>
          <button type="button" className="primary" disabled={busy || (!original && !parent)}
            onClick={() => apply({ kind: 'restore', parent: original ? entry.parentId : parent === 'root' ? null : parent })}>
            <RotateCcw />{t('Restaurar e abrir')}</button>
        </div>
      </div>
    </Dialog>
  }
  const title = step === 'choose' ? t('Nota de destino indisponível') : choosing ? t('Vincular a outra nota') : t('Criar e vincular nova nota')
  return <Dialog key={step} title={title} close={close}>
    <form className="link-recovery" onSubmit={event => {
      event.preventDefault()
      if (step === 'choose' || busy || !plan || (choosing ? !selected : !isItemName(name))) return
      apply({ kind: 'repair', plan, all, destination: choosing ? { id: selected } : { name: name.trim() } })
    }}>
      {step === 'choose' ? <>
        <p>{t('O destino de')} <strong>“{source.label}”</strong> {t('pode ter sido excluído permanentemente ou pertencer a outra biblioteca.')}</p>
        <button className="recovery-option" type="button" data-initial-focus onClick={() => setStep('existing')}>
          <Link2 />{t('Vincular a uma nota existente…')}</button>
        <button className="recovery-option" type="button" onClick={() => setStep('create')}>
          <FilePlus2 />{t('Criar nova nota…')}</button>
      </> : <>
        {choosing ? <>
          <div className="preference-search">
            <Search size={16} />
            <input type="search" aria-label={t('Pesquisar na biblioteca')}
              placeholder={fields.scope.headerKey !== undefined ? t('Campo ou valor do cabeçalho') : !fields.scope.name ? t('Tag ou caminho') :
                fields.scope.tags ? t('Nota, #tag, alias ou caminho') : t('Pesquisar por nota, alias ou caminho')}
              disabled={busy} value={search} onChange={e => { setSearch(e.target.value); setSelected('') }}
              onKeyDown={e => {
                if (e.key !== 'ArrowDown' && e.key !== 'Enter') return
                e.preventDefault()
                list.current?.querySelector('button')?.focus()
              }} />
          </div>
          <LinkScopes {...fields} explicitHeaders={query.explicitHeaders} setScope={scope => { fields.setScope(scope); setSelected('') }} />
          <ul className="link-picker-rows" ref={list} aria-label={t('Destinos da biblioteca')} onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
            buttons[buttons.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
          }}>
            {matches.map(choice => <li key={choice.key} className={selected === choice.key ? 'highlighted' : ''}>
              <button type="button" aria-pressed={selected === choice.key} aria-label={t('Nota · {0}', choice.path)}
                aria-description={matchDescription(choice)} disabled={busy} onClick={() => setSelected(choice.key)}>
                <LibraryIcon item={choice.item} /><span>{choice.name}<small>{choice.path}</small>
                  <LinkMatches choice={choice} /></span>{selected === choice.key && <Check size={16} />}
              </button>
            </li>)}
          </ul>
          {!matches.length && <p role="status">{t('Nenhuma nota encontrada.')}</p>}
        </> : <>
          <label>{t('Nome da nota')}<input value={name} maxLength={200} required disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <p className="recovery-path"><Folder size={16} />{t('A nova nota ficará {0}.', location)}</p>
        </>}
        <p className="recovery-description">{t('O texto “{0}” será mantido.', source.label)}{source.href.includes('#') && (' ' + t('O novo link abrirá a nota, sem apontar para uma seção ou tabela.'))}</p>
        {!plan && !failure && <p role="status">{t('Consultando referências…')}</p>}
        {!!plan?.unreadable && <p role="alert">{t('Algumas notas não puderam ser consultadas e ficarão de fora.')}</p>}
        {plan && plan.count > 1 && <label className="pref-check">
          <input type="checkbox" checked={all} disabled={busy} onChange={e => setAll(e.target.checked)} />
          {plan.count === 2 ? t('Atualizar também o outro link para este destino') :
            t('Atualizar também os outros {0} links para este destino', (plan.count - 1))}
        </label>}
      </>}
      {alert}
      <div className="dialog-actions">
        {step !== 'choose' && <button type="button" disabled={busy}
          onClick={() => { setAll(false); setSelected(''); setStep('choose') }}>{t('Voltar')}</button>}
        {cancel}
        {step !== 'choose' && <button type="submit" className="primary" disabled={busy || !plan || (choosing ? !selected : !isItemName(name))}>
          {busy ? t('Vinculando…') : choosing ? t('Vincular') : t('Criar e vincular')}
        </button>}
      </div>
    </form>
  </Dialog>
}
