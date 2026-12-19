import { t } from '../i18n'
import { useState } from 'react'
import { Download, Puzzle, RefreshCw, Trash2 } from 'lucide-react'
import type { DesktopAPI } from '../shared/api'
import { pluginPermissions, type PluginCatalog, type PluginPreferences, type PluginSetting } from '../shared/plugins'
import { pluginRegistry } from '../plugins/registry'
import './plugins.css'

export interface PluginManager {
  api: Pick<DesktopAPI, 'listPlugins' | 'installPlugin' | 'uninstallPlugin'>
  catalog: PluginCatalog
  update: (catalog: PluginCatalog) => void
}

function Setting({ field, value, change }: {
  field: PluginSetting; value: string | number | boolean; change: (value: typeof field.default) => void
}) {
  if (typeof value === 'boolean') return <label className="pref-check">
    <input type="checkbox" checked={value} onChange={e => change(e.target.checked)} />{field.label}
  </label>
  return <label>{field.label}
    {'min' in field
      ? <input type="number" min={field.min} max={field.max} required defaultValue={value}
          onChange={e => { if (e.target.validity.valid) change(e.target.valueAsNumber) }}
          onBlur={e => { if (!e.target.validity.valid) e.target.value = String(value) }} />
      : <input maxLength={256} value={value} onChange={e => change(e.target.value)} />}
  </label>
}

export function PluginFields({ manager, preferences, change, expanded }: {
  manager: PluginManager; preferences: PluginPreferences; change: (value: PluginPreferences) => void; expanded?: boolean
}) {
  const { api, catalog, update } = manager
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const plugins = pluginRegistry(catalog, preferences)
  async function manage(action: 'install' | 'reload' | 'remove', id?: string) {
    setPending(true)
    setError('')
    setNotice('')
    try {
      const next = action === 'install' ? await api.installPlugin() :
        action === 'remove' ? await api.uninstallPlugin(id!) : await api.listPlugins()
      if (!next) return
      update(next)
      const changed = next.packages.find(pkg => !catalog.packages.some(prev => prev.fingerprint === pkg.fingerprint))
      setNotice(action === 'install' && changed ? t('{0} instalado. Ative o plugin e salve para usar.', changed.manifest.name) :
        action === 'remove' ? t('Plugin removido.') : t('Lista atualizada.'))
      const kept = new Set(pluginRegistry(next, preferences).map(plugin => plugin.manifest.id))
      change(Object.fromEntries(Object.entries(preferences).filter(([key]) => kept.has(key))))
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause).replace(/^Error invoking remote method '[^']+': Error: /, ''))
    } finally { setPending(false) }
  }
  return <details className="plugin-preferences" open={expanded}>
    <summary data-preference-keywords={t('extensões complementos instalar javascript modelos')}>
      <Puzzle aria-hidden="true" /> {t('Plugins')}<small>{t('{0} de {1} ativos', plugins.filter(plugin => plugin.config.enabled).length, plugins.length)}</small>
    </summary>
    <div data-preference-context="">
      <p>{t('Use os comandos em')} <strong>{t('Ferramentas → Comandos de plugins')}</strong>{t('. Instalar ou remover tem efeito imediato. Salve para aplicar a ativação e os ajustes.')}</p>
      <div className="plugin-controls">
        <button type="button" disabled={pending} onClick={() => manage('install')}><Download /> {t('Instalar plugin…')}</button>
        <button type="button" disabled={pending} onClick={() => manage('reload')}><RefreshCw /> {t('Recarregar lista')}</button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="danger">{error}</p>}
      {catalog.errors.map((message, i) => <p key={i} role="alert" className="danger">{message}</p>)}
    </div>
    {plugins.map(({ manifest, config, bundled }) => {
      const { id, name, commands, permissions, settings } = manifest
      const save = (patch: Partial<typeof config>) => change({ ...preferences, [id]: { ...config, ...patch } })
      return <section className="plugin-card" key={id + config.fingerprint}>
        <label className="pref-check pref-switch">
          <strong>{name}</strong>
          <input type="checkbox" role="switch" aria-label={name} aria-describedby={id + '-access'}
            checked={config.enabled} onChange={e => save({ enabled: e.target.checked })} />
        </label>
        <small>{bundled ? t('Integrado') : t('Local')} · v{manifest.version}{manifest.author && ' · ' + manifest.author}</small>
        <p>{manifest.description}</p>
        <p id={id + '-access'}><strong>{t('Acesso')}</strong> · {bundled?.sidebar?.access || bundled?.header?.access || permissions.map(p => pluginPermissions[p]).join(' · ') || t('Nenhuma permissão')}</p>
        <details>
          <summary>{commands.length ? t('Comandos e ajustes') : t('Ajustes')}</summary>
          {commands.length > 0 && <ul>{commands.map(command => <li key={command.id}>{command.name}</li>)}</ul>}
          {settings.map(field => <Setting key={field.id} field={field} value={config.values[field.id]}
            change={value => save({ values: { ...config.values, [field.id]: value } })} />)}
          <small>{id} · API {manifest.apiVersion}{manifest.main && ' · JavaScript'}</small>
        </details>
        {!bundled && <button type="button" className="danger" aria-label={t('Remover {0}', name)}
          disabled={pending} onClick={() => manage('remove', id)}><Trash2 /> {t('Remover')}</button>}
      </section>
    })}
  </details>
}
