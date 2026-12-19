import { t } from '../i18n'
import { useMemo, useState, type FormEvent } from 'react'
import type { TreeItem } from '../shared/api'
import { favoriteFolderPaths, type FavoriteEntry } from '../shared/favorites'
import { Dialog } from './Controls'
import { describeItems } from './Library'

export function AddToFavoritesDialog({ entries, targets, save, close }: {
  entries: FavoriteEntry[]
  targets: TreeItem[]
  save: (parentId: string | null, newFolderName?: string) => Promise<void>
  close: () => void
}) {
  const paths = useMemo(() => favoriteFolderPaths(entries), [entries])
  const [parentId, setParentId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !targets.length || (creating && !name.trim())) return
    setBusy(true)
    setError('')
    try {
      await save(parentId, creating ? name.trim() : undefined)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  return <Dialog title={t('Adicionar aos favoritos')} close={() => { if (!busy) close() }}>
    <form onSubmit={submit} aria-busy={busy}>
      <p className="format-target-path">{targets.length === 1 ? targets[0].name : describeItems(targets)}</p>
      <label>{t('Pasta de destino')}
        <select value={parentId ?? ''} disabled={busy} onChange={event => setParentId(event.target.value || null)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}>
          {Array.from(paths, ([id, path]) => <option key={id ?? ''} value={id ?? ''}>{path}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy} aria-expanded={creating} onClick={() => setCreating(!creating)}>
        {t('Nova pasta…')}
      </button>
      {creating && <label>{t('Nome da nova pasta')}
        <input autoFocus required maxLength={200} value={name} disabled={busy}
          onChange={event => setName(event.target.value)} />
      </label>}
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy || !targets.length || (creating && !name.trim())}>{t('Adicionar')}</button>
      </div>
    </form>
  </Dialog>
}
