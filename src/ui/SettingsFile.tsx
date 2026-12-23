import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileInput, FileOutput } from 'lucide-react'
import { t } from '../i18n'
import type { DesktopAPI, Preferences } from '../shared/api'
import {
  portableSettings, settingsGroups, type PortableSettings, type SettingsGroup, type SettingsImport,
} from '../shared/settings-file'
import { Dialog } from './Controls'
import { backupErrorMessage } from './BackupDialog'

export type SettingsApi = Pick<DesktopAPI, 'exportSettings' | 'importSettings'>

function changedGroups(current: PortableSettings, incoming: PortableSettings) {
  return (Object.keys(settingsGroups) as SettingsGroup[]).filter(group =>
    settingsGroups[group].some(key => Object.hasOwn(incoming, key) &&
      JSON.stringify(incoming[key]) !== JSON.stringify(current[key])))
}

function ReviewSettings({ file, groups, review, close }: {
  file: SettingsImport
  groups: SettingsGroup[]
  review: (patch: PortableSettings) => void
  close: () => void
}) {
  const labels: Record<SettingsGroup, string> = {
    appearance: t('Aparência e navegação'), editing: t('Edição e formatação'), shortcuts: t('Atalhos de teclado'),
    media: t('Mídia e anexos'), ocr: t('Reconhecimento de texto (OCR)'), plugins: t('Plugins integrados'),
    reminders: t('Lembretes de backup'), external: t('Conexões externas'), history: t('Exclusão e histórico'),
  }
  const [selected, setSelected] = useState(() => new Set<SettingsGroup>(
    groups.filter(group => group !== 'external' && group !== 'history')))
  function apply() {
    const patch: PortableSettings = {}
    for (const group of selected) {
      for (const key of settingsGroups[group]) {
        if (Object.hasOwn(file.settings, key)) Object.assign(patch, { [key]: file.settings[key] })
      }
    }
    review(patch)
  }
  return <Dialog title={t('Importar configurações?')} close={close}>
    <div className="settings-review">
      <p>{t('Escolha o que substituir nas preferências atuais. Revise as mudanças antes de clicar em Salvar.')}</p>
      <p>{t('As notas, as abas e a pasta de backup serão mantidas.')}</p>
      {groups.map(group => <div key={group}>
        <label className="pref-check">
          <input type="checkbox" checked={selected.has(group)}
            aria-describedby={group === 'history' || group === 'external' ? 'settings-' + group : undefined}
            onChange={event => {
              const next = new Set(selected)
              if (event.target.checked) next.add(group)
              else next.delete(group)
              setSelected(next)
            }} />
          {labels[group]}
        </label>
        {group === 'external' && <small id="settings-external">{t('Estas opções podem carregar conteúdo da internet automaticamente.')}</small>}
        {group === 'history' && <small id="settings-history">{t('Confira os limites do histórico e as confirmações de exclusão. Reduzir os limites pode apagar versões antigas.')}</small>}
      </div>)}
      {file.missingOcrLanguages && <p>{t('Alguns idiomas de OCR não estão instalados. A seleção atual será mantida.')}</p>}
    </div>
    <div className="dialog-actions">
      <button type="button" data-initial-focus onClick={close}>{t('Cancelar')}</button>
      <button type="button" className="primary" disabled={!selected.size} onClick={apply}>{t('Revisar alterações')}</button>
    </div>
  </Dialog>
}

export function SettingsFile({ api, current, review, busy, initial }: {
  api: SettingsApi
  initial?: SettingsImport
  current: () => Preferences
  review: (patch: PortableSettings) => void
  busy: boolean
}) {
  const [pending, setPending] = useState(false)
  const [incoming, setIncoming] = useState<{ file: SettingsImport; groups: SettingsGroup[] }>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  function reviewFile(file: SettingsImport, settings: PortableSettings) {
    const groups = changedGroups(settings, file.settings)
    if (groups.length) setIncoming({ file, groups })
    else setNotice(file.missingOcrLanguages
      ? t('Alguns idiomas de OCR não estão instalados. A seleção atual será mantida.')
      : t('As configurações já são iguais.'))
  }

  // Open the review only after the parent preferences dialog is modal.
  useEffect(() => {
    if (initial) reviewFile(initial, portableSettings(current()))
  }, [initial])

  async function transfer(action: 'export' | 'import') {
    if (pending || busy) return
    setPending(true)
    setError('')
    setNotice('')
    try {
      const draft = current()
      const settings = portableSettings(draft)
      if (action === 'export') {
        if (await api.exportSettings(settings)) setNotice(t('Configurações exportadas.'))
        return
      }
      const file = await api.importSettings()
      if (!file) return
      reviewFile(file, settings)
    } catch (cause) {
      setError(backupErrorMessage(cause))
    } finally { setPending(false) }
  }

  return <div className="settings-file" data-preference-field data-preference-keywords="JSON backup salvar restaurar">
    <div>
      <button type="button" disabled={busy || pending} onClick={e => {
        if (e.currentTarget.form?.reportValidity()) void transfer('export')
      }}><FileOutput />{t('Exportar configurações…')}</button>
      <button type="button" disabled={busy || pending} onClick={() => void transfer('import')}>
        <FileInput />{t('Importar configurações…')}
      </button>
    </div>
    <small>{t('O arquivo inclui as alterações deste painel, sem notas nem configurações de plugins externos.')}</small>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="danger">{error}</p>}
    {incoming && createPortal(<ReviewSettings {...incoming} close={() => setIncoming(undefined)}
      review={patch => {
        if (patch.plugins) {
          // Never enable, disable or grant permissions to third-party plugins from a file.
          const external = Object.entries(current().plugins).filter(([, p]) => p.fingerprint !== 'builtin')
          patch.plugins = { ...patch.plugins, ...Object.fromEntries(external) }
        }
        review(patch)
      }} />, document.body)}
  </div>
}
