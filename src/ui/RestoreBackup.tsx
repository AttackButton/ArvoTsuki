import { useState } from 'react'
import { getLanguage, t } from '../i18n'
import type { BackupPreview, DesktopAPI, LibraryAction } from '../shared/api'
import type { SettingsImport } from '../shared/settings-file'
import { Dialog } from './Controls'
import { backupErrorMessage } from './BackupDialog'
import { describeTrashCounts } from './library-action-summary'

interface Props {
  preview: BackupPreview
  api: DesktopAPI
  busy: boolean
  error: string
  submit(action: LibraryAction): void
  cancel(): void
  settings(file: SettingsImport): void
}

export function RestoreBackup({ preview, api, busy, error, submit, cancel, settings }: Props) {
  const [name, setName] = useState(preview.name)
  const [trusted, setTrusted] = useState(false)
  const [onlySettings, setOnlySettings] = useState(false)
  const [reading, setReading] = useState(false)
  const [failure, setFailure] = useState('')
  const [stopping, setStopping] = useState(false)
  const { token, parent } = preview
  const destination = parent + (parent.includes('\\') ? '\\' : '/') + name.trim()
  const valid = onlySettings ? preview.settings : trusted && name.trim().length > 0

  async function apply() {
    if (busy || reading || !valid) return
    setFailure('')
    if (!onlySettings) return submit({ type: 'restoreBackup', token, name: name.trim(), trusted })
    setReading(true)
    try {
      const file = await api.importSettings(token)
      if (file) settings(file)
    } catch (cause) { setFailure(backupErrorMessage(cause)) }
    finally { setReading(false) }
  }

  function close() {
    if (reading || stopping) return
    if (busy) setStopping(true)
    void api.libraryAction({ type: 'cancelRestore', token }).catch(() => setStopping(false))
    if (!busy) cancel()
  }

  return <Dialog title={t('Restaurar backup')} close={close}>
    <form className="restore-backup" onSubmit={event => { event.preventDefault(); void apply() }}>
      <div className="library-destination">
        <strong>{new Date(preview.date).toLocaleString(getLanguage())}</strong>
        <bdi>{preview.source}</bdi>
      </div>
      <dl className="restore-counts">
        <div><dt>{t('Cadernos')}</dt><dd>{preview.notebooks}</dd></div>
        <div><dt>{t('Notas')}</dt><dd>{preview.notes}</dd></div>
        <div><dt>{t('Lixeira')}</dt><dd>{describeTrashCounts(preview.trashGroups, preview.trash)}</dd></div>
        <div><dt>{t('Anexos')}</dt><dd>{preview.attachments}</dd></div>
      </dl>
      {preview.trash > preview.trashGroups && <small>
        {t('Cada linha da Lixeira representa um grupo. O total de itens inclui as notas e os subcadernos dentro de cada caderno.')}
      </small>}
      <fieldset disabled={busy || reading}>
        <div className="restore-modes">
          <label className="pref-check"><input type="radio" name="restore" checked={!onlySettings}
            onChange={() => setOnlySettings(false)} />{t('Biblioteca completa')}</label>
          <label className="pref-check"><input type="radio" name="restore" checked={onlySettings}
            disabled={!preview.settings} onChange={() => setOnlySettings(true)} />{t('Somente configurações')}</label>
        </div>
        {!preview.settings && <small>{t('Este backup não inclui configurações portáteis.')}</small>}
        {onlySettings ?
          <p>{t('Escolha quais configurações aplicar à biblioteca atual. Você poderá revisar as alterações antes de salvar.')}</p> : <>
          <p>{t('As notas e a Lixeira serão restauradas em uma nova biblioteca. A biblioteca atual e o backup permanecerão intactos.')}</p>
          <label>{t('Nome da biblioteca')}
            <input required maxLength={80} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <div className="library-destination">
            <span>{t('Pasta de destino')}</span>
            <bdi>{destination}</bdi>
          </div>
          <label className="pref-check"><input type="checkbox" checked={trusted} aria-describedby="restore-trust"
            onChange={event => setTrusted(event.target.checked)} />{t('Confio na origem deste backup')}</label>
          <small id="restore-trust">{t('As abas salvas podem carregar conteúdo da internet. Configure o backup automático da nova biblioteca após a restauração.')}</small>
        </>}
      </fieldset>
      {busy && <p role="status">{stopping ? t('Cancelando a restauração…') : t('Copiando e verificando os arquivos…')}</p>}
      {(error || failure) && <p role="alert" className="library-action-error">{failure || error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={reading || stopping} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy || reading || !valid}>
          {onlySettings ? t('Revisar configurações') : t('Restaurar e abrir')}
        </button>
      </div>
    </form>
  </Dialog>
}
