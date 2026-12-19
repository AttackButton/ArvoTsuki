import { t } from '../i18n'
import { useState } from 'react'
import type { EmbedPreferences, Preferences, TreeItem } from '../shared/api'
import { Dialog } from './Controls'

export function PageEmbedDialog({ page, prefs, busy, error, close, save }: {
  page: TreeItem
  prefs: Preferences
  busy: boolean
  error: string
  close: () => void
  save: (overrides: Partial<EmbedPreferences>) => void
}) {
  const [draft, setDraft] = useState<Partial<EmbedPreferences>>(prefs.pageEmbedOverrides[page.id] ?? {})
  return <Dialog title={t('Incorporação de sites e PDFs')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!busy) save(draft)
    }}>
      <p className="format-target-path">{page.name}</p>
      {([['pasteWebsiteCards', t('Sites')], ['pastePdfCards', 'PDFs']] as const).map(([key, label]) =>
        <label key={key}>
          {label}
          <select value={draft[key] === undefined ? 'default' : draft[key] ? 'embed' : 'link'}
            onChange={event => {
              const next = { ...draft }
              if (event.target.value === 'default') delete next[key]
              else next[key] = event.target.value === 'embed'
              setDraft(next)
            }}>
            <option value="default">{t('Usar padrão (')}{prefs[key] ? t('incorporar') : t('manter como link')})</option>
            <option value="embed">{t('Incorporar ao colar')}</option>
            <option value="link">{t('Manter como link')}</option>
          </select>
        </label>)}
      <p className="pref-note">{t('A escolha vale só nesta nota. Ao incorporar um site, o {app} acessa a página assim que você cola o endereço.')}</p>
      <p className="pref-note">{t('Para incorporar um link existente, clique nele com o botão direito.')}</p>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy}>{t('Salvar')}</button>
      </div>
    </form>
  </Dialog>
}
