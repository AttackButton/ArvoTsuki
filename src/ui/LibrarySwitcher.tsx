import { useRef, useState } from 'react'
import {
  Check, ChevronsUpDown, FolderOpen, LibraryBig, ListMinus, LoaderCircle,
  ArchiveRestore, Pencil, Plus, Settings2,
} from 'lucide-react'
import { t } from '../i18n'
import type { BackupPreview, DesktopAPI, LibraryAction, LibraryCatalogState, LibraryEntry } from '../shared/api'
import type { SettingsImport } from '../shared/settings-file'
import { RestoreBackup } from './RestoreBackup'
import { Dialog, MenuItem, Popup, Tool, type Anchor } from './Controls'
import './library-switcher.css'

type Picker = { type: 'picker'; at: Anchor; trigger?: HTMLButtonElement }
type View = Picker | { type: 'manage' } | { type: 'create'; fromManager?: boolean }
  | { type: 'restore'; preview: BackupPreview }
  | { type: 'rename' | 'forget'; entry: LibraryEntry }

function NameForm({ entry, parent, busy, submit, cancel, error, clearError }: {
  entry?: LibraryEntry
  parent: string
  busy: boolean
  submit(action: LibraryAction): void
  cancel(): void
  error: string
  clearError(): void
}) {
  const [name, setName] = useState(entry?.name ?? '')
  const [chooseParent, setChooseParent] = useState(false)
  const trimmed = name.trim()
  return <Dialog title={entry ? t('Renomear biblioteca') : t('Nova biblioteca')} close={cancel}>
    <form onChange={clearError} onSubmit={event => {
      event.preventDefault()
      if (!trimmed || trimmed === entry?.name || busy) return
      submit(entry ? { type: 'rename', id: entry.id, name: trimmed } : { type: 'create', name: trimmed, chooseParent })
    }}>
      <label>
        {t('Nome da biblioteca')}
        <input required maxLength={80} disabled={busy} value={name} onChange={event => setName(event.target.value)} />
      </label>
      {entry ? <p className="pref-note">{t('O nome muda só nesta lista. A pasta continua no mesmo lugar.')}</p> : <>
        <label className="pref-check">
          <input type="checkbox" checked={chooseParent} disabled={busy} onChange={event => setChooseParent(event.target.checked)} />
          {t('Escolher outra pasta')}
        </label>
        {chooseParent
          ? <p className="pref-note">{t('A biblioteca será criada em uma nova subpasta da pasta que você escolher.')}</p>
          : <div className="library-destination">
            <span>{t('Pasta de destino')}</span>
            <bdi>{parent}</bdi>
            <span>{t('O {app} criará uma subpasta com o nome da biblioteca.')}</span>
          </div>}
        <p className="pref-note">{t('Cada biblioteca tem seu próprio backup. Configure-o em Arquivo → Backup da biblioteca.')}</p>
      </>}
      {error && <p role="alert" className="library-action-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={cancel}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy || !trimmed || trimmed === entry?.name}>
          {entry ? t('Salvar') : chooseParent ? t('Escolher pasta…') : t('Criar')}
        </button>
      </div>
    </form>
  </Dialog>
}

// The main process coordinates a library switch with the normal save-on-close
// handshake. Never hold the renderer's exclusive editor lock while awaiting it.
export function useLibrarySwitcher(api: DesktopAPI, notify: (error: unknown) => void, review: (file: SettingsImport) => void) {
  const [catalog, setCatalog] = useState<LibraryCatalogState>()
  const [view, setView] = useState<View>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const active = catalog?.entries.find(entry => entry.id === catalog.currentId)
  const original = catalog?.entries.find(entry => entry.original)
  function show(next?: View) {
    if (pending) return
    setError('')
    setView(next)
  }
  function picker(at?: Anchor) {
    const button = trigger.current
    if (at) show({ type: 'picker', at })
    else if (view?.type === 'picker') show()
    else if (button) {
      const rect = button.getBoundingClientRect()
      show({ type: 'picker', trigger: button, at: { x: rect.left, y: rect.top - 5 } })
    }
  }
  function cancel() {
    show(view?.type === 'rename' || view?.type === 'forget' || (view?.type === 'create' && view.fromManager)
      ? { type: 'manage' } : undefined)
  }
  async function run(action: LibraryAction) {
    if (pending) return
    const inDialog = view && view.type !== 'picker'
    setPending(true)
    setError('')
    if (!inDialog) setView(undefined)
    try {
      const updated = await api.libraryAction(action)
      if (!updated) {
        if (action.type === 'restoreBackup') setView(undefined)
        return
      }
      if (updated.restore) {
        setView({ type: 'restore', preview: updated.restore })
        return
      }
      setCatalog(updated)
      if (action.type === 'rename' || action.type === 'forget') setView({ type: 'manage' })
      else if (action.type !== 'show') setView(undefined)
    } catch (cause) {
      const message = (cause instanceof Error ? cause.message : String(cause))
        .replace(/^Error invoking remote method '[^']+': Error: /, '')
      // Registration can succeed before the old window vetoes the switch.
      // Offer the saved entry on retry, instead of creating it a second time.
      if (action.type === 'create' || action.type === 'open' || action.type === 'restoreBackup') {
        const latest = await api.libraryCatalog().catch(() => null)
        if (latest) {
          setCatalog(latest)
          if (inDialog && catalog && latest.entries.length > catalog.entries.length)
            setView({ type: 'manage' })
        }
      }
      if (inDialog) setError(message)
      else notify(message)
    } finally {
      setPending(false)
    }
  }
  const open = () => void run({ type: 'open' })
  const restore = () => void run({ type: 'previewBackup' })
  const preview = (preview: BackupPreview) => show({ type: 'restore', preview })
  const create = () => show({ type: 'create', fromManager: view?.type === 'manage' })
  const manage = () => show({ type: 'manage' })
  function button(compact = false) {
    if (!active) return null
    const label = t('Alternar biblioteca · {0}', active.name)
    const Icon = pending ? LoaderCircle : LibraryBig
    return <button ref={trigger} type="button" className={compact ? 'library-switch tool' : 'library-switch'}
      title={label + '\n' + active.path} aria-label={label} aria-busy={pending} disabled={pending}
      aria-expanded={view?.type === 'picker'} onClick={() => picker()}>
      <Icon aria-hidden="true" />
      <bdi>{active.name}</bdi>
      {!compact && <ChevronsUpDown aria-hidden="true" />}
    </button>
  }

  function overlay() {
    if (!view || !catalog || !active || !original) return null
    const entries = [active, ...catalog.entries.filter(entry => entry.id !== catalog.currentId)]
    switch (view.type) {
      case 'picker':
        return <Popup label={t('Bibliotecas')} at={view.at} trigger={view.trigger} above={!!view.trigger} focusFirst close={cancel}>
          <div className="library-picker">
            <h3>{t('Alternar biblioteca')}</h3>
            <div className="library-picker-list">
              {entries.map(entry => {
                const current = entry.id === catalog.currentId
                return <button key={entry.id} type="button" className="menu-item" aria-current={current}
                  disabled={current} title={entry.name + '\n' + entry.path} onClick={() => void run({ type: 'switch', id: entry.id })}>
                  <LibraryBig aria-hidden="true" /><bdi>{entry.name}</bdi>{current && <Check aria-hidden="true" />}
                </button>
              })}
            </div>
            <hr />
            <MenuItem icon={<Plus />} label={t('Nova biblioteca…')} onClick={create} />
            <MenuItem icon={<FolderOpen />} label={t('Abrir biblioteca…')} onClick={open} />
            <MenuItem icon={<ArchiveRestore />} label={t('Restaurar backup…')} onClick={restore} />
            <MenuItem icon={<Settings2 />} label={t('Gerenciar bibliotecas…')} onClick={manage} />
          </div>
        </Popup>
      case 'manage':
        return <Dialog title={t('Gerenciar bibliotecas')} close={cancel}>
          <div className="library-manager">
            {entries.map(entry => {
              const current = entry.id === catalog.currentId
              const removalHint = entry.original ? t('A biblioteca original permanece na lista.')
                : current ? t('Abra outra biblioteca antes de remover esta da lista.')
                : t('A biblioteca “{0}” sairá da lista. Os arquivos permanecerão na pasta.', entry.name)
              return <div key={entry.id} className="library-manager-item" role="group" aria-label={entry.name}>
                <button type="button" className="library-manager-name" disabled={pending || current}
                  aria-current={current} title={entry.name + '\n' + entry.path} aria-label={t('Alternar biblioteca · {0}', entry.name)}
                  onClick={() => void run({ type: 'switch', id: entry.id })}>
                  <strong><bdi>{entry.name}</bdi>{current && <small><Check aria-hidden="true" />{t('Biblioteca atual')}</small>}</strong>
                  <bdi>{entry.path}</bdi>
                </button>
                <Tool label={t('Mostrar pasta de {0}', entry.name)} disabled={pending}
                  onClick={() => void run({ type: 'show', id: entry.id })}><FolderOpen /></Tool>
                <Tool label={t('Renomear {0}', entry.name)} disabled={pending}
                  onClick={() => show({ type: 'rename', entry })}><Pencil /></Tool>
                <Tool label={t('Remover {0} da lista', entry.name)} hint={removalHint}
                  disabled={pending || current || entry.original}
                  className="library-forget" onClick={() => show({ type: 'forget', entry })}><ListMinus /></Tool>
              </div>
            })}
          </div>
          {error && <p role="alert" className="library-action-error">{error}</p>}
          <div className="dialog-actions library-manager-actions">
            <button type="button" disabled={pending} onClick={create}><Plus />{t('Nova biblioteca…')}</button>
            <button type="button" disabled={pending} onClick={open}><FolderOpen />{t('Abrir biblioteca…')}</button>
            <button type="button" disabled={pending} onClick={restore}><ArchiveRestore />{t('Restaurar backup…')}</button>
            <button type="button" disabled={pending} onClick={cancel}>{t('Fechar')}</button>
          </div>
        </Dialog>
      case 'restore':
        return <RestoreBackup api={api} preview={view.preview} busy={pending} error={error}
          submit={run} cancel={cancel} settings={file => { show(); review(file) }} />
      case 'create':
      case 'rename': {
        const sep = original.path.includes('\\') ? '\\' : '/'
        return <NameForm entry={view.type === 'rename' ? view.entry : undefined} parent={original.path + sep + 'libraries'}
          busy={pending} submit={run} cancel={cancel} error={error} clearError={() => setError('')} />
      }
      case 'forget':
        return <Dialog key="forget" title={t('Remover da lista?')} close={cancel}>
          <p className="library-forget-message">{t('A biblioteca “{0}” sairá da lista. Os arquivos permanecerão na pasta.', view.entry.name)}</p>
          {error && <p role="alert" className="library-action-error">{error}</p>}
          <div className="dialog-actions">
            <button type="button" data-initial-focus disabled={pending} onClick={cancel}>{t('Cancelar')}</button>
            <button type="button" className="primary" disabled={pending}
              onClick={() => void run({ type: 'forget', id: view.entry.id })}>{t('Remover da lista')}</button>
          </div>
        </Dialog>
    }
  }
  return { setCatalog, name: active?.name ?? t('Minha biblioteca'), button, overlay, picker, create, open, manage, restore, preview }
}
