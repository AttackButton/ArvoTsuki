import { getLanguage, t } from '../i18n'
import { useEffect, useState } from 'react'
import { ArchiveRestore, CalendarClock, ChevronRight, CircleAlert, CircleCheck, FolderOpen, HardDrive, X } from 'lucide-react'
import type { BackupStatus, DesktopAPI } from '../shared/api'
import { settingsFileName } from '../shared/settings-file'
import { Dialog, Tool } from './Controls'
import { surfaceRef } from './motion'
import './backup-dialog.css'

type Action = 'chooseBackupFolder' | 'backupNow' | 'recheckBackupFolder' | 'disableBackup' | 'forgetBackupFolder'
export const backupErrorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
  .replace(/^Error invoking remote method '[^']+': Error: /, '')
const date = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'short', timeStyle: 'medium' })

function laterHint(unavailable: boolean) {
  return unavailable ? t('Ocultar até a próxima abertura. O {app} continuará verificando a pasta.')
    : t('Com o {app} aberto, a nova tentativa ocorre uma hora após a falha.')
}

function retryLabel(status: BackupStatus | null) {
  if (!status?.destinationError) return t('Tentar novamente')
  return status.checkingDestination ? t('Verificando pasta…') : t('Verificar novamente')
}

export function BackupWarning({ failure, destination, busy, retry, dismiss }: {
  failure: string; destination: BackupStatus | null; busy: boolean; retry: (action: 'retry' | 'chooseBackupFolder') => void; dismiss: () => void
}) {
  return <div ref={surfaceRef} role="alert" aria-label={destination ? t('Pasta de backup indisponível') : t('Falha no backup')}
    className="import-notice backup-reminder backup-failure">
    <CircleAlert />
    <span>
      {failure || destination?.destinationError}
      {destination && <small>
        <bdi>{destination.folder}</bdi>
        {destination.completedAt && <> · {t('Último backup completo')}{' '}
          <time dateTime={destination.completedAt}>{date.format(Date.parse(destination.completedAt))}</time>
        </>}
      </small>}
    </span>
    <div className="backup-warning-actions">
      <button type="button" disabled={busy || destination?.checkingDestination} onClick={() => retry('retry')}>
        {retryLabel(destination)}
      </button>
      <button type="button" disabled={busy} onClick={() => retry('chooseBackupFolder')}>{t('Escolher outra pasta…')}</button>
      <button type="button" disabled={busy} title={laterHint(!!destination)} onClick={dismiss}>{t('remind::Depois')}</button>
    </div>
  </div>
}

type StatusApi = Pick<DesktopAPI, 'backupStatus' | 'onBackupStatus'>

// Subscribe before the first read. A scheduled backup can start while a
// confirmation is open, and a late reply must not overwrite the newer state.
function useBackupStatus(api: StatusApi) {
  const [status, setStatus] = useState<BackupStatus>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let pending = true
    const unsubscribe = api.onBackupStatus(next => {
      pending = false
      setStatus(next)
      setError('')
    })
    api.backupStatus().then(
      next => { if (pending) setStatus(next) },
      cause => { if (pending) setError(backupErrorMessage(cause)) },
    )
    return () => { pending = false; unsubscribe() }
  }, [api, attempt])
  return { status, error, setError, refresh: () => { setError(''); setAttempt(n => n + 1) } }
}

export function BackupPreference({ api, open }: { api: StatusApi; open: () => void }) {
  const { status } = useBackupStatus(api)
  return <button className="backup-preference" type="button" onClick={open} aria-haspopup="dialog"
    aria-label={t('Backup da biblioteca…')} aria-describedby={status ? 'backup-preference-status' : undefined}>
    <HardDrive />
    <span>
      {t('Backup da biblioteca…')}
      {status && <small id="backup-preference-status">
        {status.destinationError ? t('Pasta de backup indisponível')
          : status.folder ? t('Backups automáticos ativados') : t('Backups automáticos desativados')}
        {status.folder && <span>{status.folder}</span>}
      </small>}
    </span>
    <ChevronRight />
  </button>
}

export function BackupDialog({ api, close, restore, intro = false }: {
  api: DesktopAPI; close: () => void; restore?: () => void; intro?: boolean
}) {
  const [welcome, setWelcome] = useState(intro)
  const { status, error, setError, refresh } = useBackupStatus(api)
  const [action, setAction] = useState<Action>()
  const [selected, setSelected] = useState<string>()
  const [confirmation, setConfirmation] = useState<'disable' | 'leave' | 'clear'>()
  const [disabledHere, setDisabledHere] = useState(false)

  useEffect(() => {
    if (status?.running) setConfirmation(undefined)
  }, [status?.running])

  async function run(next: Action, recentFolder?: string) {
    if (action || status?.running) return
    setAction(next)
    setError('')
    try {
      const result = next === 'chooseBackupFolder' ? await api.chooseBackupFolder(recentFolder)
        : next === 'forgetBackupFolder' ? await api.forgetBackupFolder(recentFolder ?? null)
          : await api[next]()
      if (result.folder) {
        setWelcome(false)
        setSelected(undefined)
        setDisabledHere(false)
      } else if (next === 'disableBackup') setDisabledHere(true)
    }
    catch (cause) { setError(backupErrorMessage(cause)) }
    finally { setAction(undefined) }
  }

  function finish() {
    if (status && !status.folder && !disabledHere) setConfirmation('leave')
    else close()
  }

  const recent = status?.recentFolders.filter(path => path !== status.folder) ?? []
  const folder = status?.folder ? undefined : selected && recent.includes(selected) ? selected : recent[0]
  const busy = !!action || status?.running
  const copying = status?.running || action === 'backupNow'
  const completed = Date.parse(status?.completedAt ?? '')
  const unavailable = !!status?.destinationError
  const failed = !!status?.folder && (!!status.error || unavailable)
  const problem = error || (!busy && (status?.error || status?.destinationError))
  const restoreButton = restore && <button type="button" className="backup-restore" disabled={busy}
    onClick={() => { close(); restore() }}><ArchiveRestore />{t('Restaurar backup…')}</button>
  if (welcome) return <Dialog key="intro" title={t('Proteja suas anotações')} close={close}>
    <div className="backup-settings">
      <p>{t('Escolha uma pasta para fazer o primeiro backup das suas notas, anexos locais e preferências. Com o {app} aberto, a cópia se repete a cada 24 horas se houver alterações.')}</p>
      <p className="backup-suggestion"><HardDrive /><span><strong>{t('Prefira uma pasta privada em outro disco.')}</strong>
        {' '}{t('Assim, se a unidade da biblioteca falhar, você ainda terá uma cópia.')}</span></p>
      <p className="backup-later">{t('Você pode configurar depois em')} <strong>{t('Arquivo → Backup da biblioteca')}</strong>.</p>
      {restoreButton}
      {problem && <div className="backup-error" role="alert">{problem}</div>}
    </div>
    <div className="dialog-actions backup-actions">
      <button type="button" data-initial-focus onClick={close}>{t('Configurar depois')}</button>
      <button type="button" className="primary" disabled={busy} onClick={() => void run('chooseBackupFolder')}>
        <FolderOpen />{t('Escolher pasta…')}
      </button>
    </div>
  </Dialog>
  const history = recent.length > 0 && <>
    {recent.map(path => <div className="backup-folder" key={path}>
      {folder ? <label>
        <input type="radio" name="backup-folder" checked={folder === path} disabled={busy}
          onChange={() => { setSelected(path); setError('') }} />
        <span>{path}</span>
      </label> : <span>{path}</span>}
      <Tool label={t('Remover {0} do histórico', path)} disabled={busy}
        onClick={() => void run('forgetBackupFolder', path)}><X /></Tool>
    </div>)}
    <div className="backup-history-actions">
      {folder && <button type="button" disabled={busy} onClick={() => void run('chooseBackupFolder')}>
        <FolderOpen />{t('Escolher outra pasta…')}
      </button>}
      <button type="button" disabled={busy} onClick={() => setConfirmation('clear')}>{t('Limpar histórico')}</button>
    </div>
  </>
  return <>
    <Dialog title={t('Backup da biblioteca')} close={finish}>
      <div className="backup-settings">
        {status ? <>
          <div className="backup-schedule">
            <CalendarClock />
            <strong>{status.folder ? t('Backups automáticos ativados') : t('Backups automáticos desativados')}</strong>
          </div>
          <p>{status.folder
            ? t('Com o {app} aberto, a cópia automática ocorre a cada 24 horas se houver alterações.')
            : folder ? t('Ao ativar o backup, o {app} fará uma nova cópia na pasta selecionada.')
              : t('Escolha uma pasta fora da biblioteca para iniciar o primeiro backup.')}</p>
          {folder && <fieldset className="backup-recent">
            <legend>{t('Pastas recentes')}</legend>
            {history}
          </fieldset>}
          {status.folder && <div className="backup-destination">
            <div>
              <strong>{t('Pasta de destino')}</strong>
              <span>{status.folder}</span>
            </div>
            <button type="button" disabled={busy} onClick={() => void run('chooseBackupFolder')}>
              <FolderOpen />{failed ? t('Escolher outra pasta…') : t('Alterar pasta…')}
            </button>
          </div>}
          {status.folder && history && <details className="backup-recent">
            <summary>{t('Pastas recentes')}</summary>
            {history}
          </details>}
          {status.lastBackup && <div className="backup-completed">
            <strong><CircleCheck />{t('Último backup completo')}</strong>
            {Number.isFinite(completed) && <time dateTime={status.completedAt!}>{date.format(completed)}</time>}
            <span>{status.lastBackup}</span>
          </div>}
          <p>{t('Cada subpasta datada contém a biblioteca completa, incluindo os cadernos, as notas e seus identificadores, os anexos locais, as preferências e a lixeira.')}</p>
          <p>{t('Cada backup da biblioteca inclui uma cópia das configurações salvas em {0}.', settingsFileName)}</p>
          {restoreButton}
          <p className="backup-tip"><HardDrive /><span>{t('Prefira uma pasta privada em outra unidade. Quem tiver acesso a ela poderá ler suas notas. Verifique o espaço disponível, pois o {app} mantém todas as cópias, mesmo após desativar os backups.')}</span></p>
          {copying && !error && <p role="status">{t('Backup em andamento… Você pode fechar esta janela sem interromper a cópia.')}</p>}
        </> : !error && <p role="status">{t('Consultando o backup…')}</p>}
        {problem && <div className="backup-error" role="alert">
          {problem}
          {error && <button type="button" onClick={refresh}>{t('Atualizar')}</button>}
        </div>}
      </div>
      <div className="dialog-actions backup-actions">
        {status?.folder && <button type="button" className="backup-disable" disabled={busy} onClick={() => setConfirmation('disable')}>{t('Desativar')}</button>}
        <button type="button" data-initial-focus onClick={finish}
          title={failed ? laterHint(unavailable) : undefined}>
          {failed ? t('remind::Depois') : t('Concluir')}
        </button>
        {status && <button type="button" className="primary" disabled={busy || (unavailable && status.checkingDestination)}
          onClick={() => void run(unavailable ? 'recheckBackupFolder' : status.folder ? 'backupNow' : 'chooseBackupFolder', folder)}>
          {failed ? retryLabel(status) : status.folder ? t('Fazer backup agora')
            : folder ? t('Ativar backup') : <><FolderOpen />{t('Escolher pasta…')}</>}
        </button>}
      </div>
    </Dialog>
    {confirmation === 'disable' && <Dialog title={t('Desativar backups automáticos?')} close={() => setConfirmation(undefined)}>
      <p className="backup-confirm">{t('O {app} deixará de fazer novas cópias da biblioteca. As cópias existentes serão mantidas.')}</p>
      <div className="dialog-actions backup-actions">
        <button type="button" data-initial-focus onClick={() => setConfirmation(undefined)}>{t('Manter ativados')}</button>
        <button type="button" className="destructive" disabled={busy} onClick={() => {
          setConfirmation(undefined)
          void run('disableBackup')
        }}>{t('Desativar')}</button>
      </div>
    </Dialog>}
    {confirmation === 'leave' && <Dialog title={t('Continuar sem backup automático?')} close={() => setConfirmation(undefined)}>
      <p className="backup-confirm">{t('Suas notas continuarão salvas nesta biblioteca, mas o {app} não fará cópias automáticas.')}</p>
      <div className="dialog-actions backup-actions">
        <button type="button" className="primary" data-initial-focus onClick={() => setConfirmation(undefined)}>{t('Voltar')}</button>
        <button type="button" onClick={close}>{t('Continuar sem backup')}</button>
      </div>
    </Dialog>}
    {confirmation === 'clear' && <Dialog title={t('Limpar o histórico de pastas?')} close={() => setConfirmation(undefined)}>
      <p className="backup-confirm">{t('Isso remove apenas os caminhos da lista. As pastas e os backups no disco serão mantidos.')}</p>
      <div className="dialog-actions backup-actions">
        <button type="button" data-initial-focus onClick={() => setConfirmation(undefined)}>{t('Cancelar')}</button>
        <button type="button" disabled={busy} onClick={() => {
          setConfirmation(undefined)
          void run('forgetBackupFolder')
        }}>{t('Limpar histórico')}</button>
      </div>
    </Dialog>}
  </>
}
