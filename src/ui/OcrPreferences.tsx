import { useState } from 'react'
import { getLanguage, t } from '../i18n'
import type { DesktopAPI, Preferences } from '../shared/api'
import { defaultOcrLanguages, maxOcrLanguages, ocrModelCatalog, ocrModelCodes, type OcrModelCode } from '../shared/ocr-models'
import { preferenceFields as fields } from './palette-preferences'
import { ClearOcrDialog } from './ClearOcrDialog'
import './ocr-preferences.css'

export type OcrApi = Pick<DesktopAPI, 'ocrModels' | 'changeOcrModel' | 'clearOcrCache'>
export type OcrOptions = Pick<Preferences, 'enableImageOCR' | 'autoImageOCR' | 'enablePdfOCR' | 'ocrLanguages'>

function languageName(locale: string) {
  const language = getLanguage()
  const name = new Intl.DisplayNames(language, { type: 'language' }).of(locale) || locale
  return name[0].toLocaleUpperCase(language) + name.slice(1)
}

export function OcrPreferences({ api, options, change, saved, previewPdf }: {
  api: OcrApi
  options: OcrOptions
  change: (next: OcrOptions) => void
  saved: string[]
  previewPdf: boolean
}) {
  const { enableImageOCR, autoImageOCR, enablePdfOCR, ocrLanguages } = options
  const [installed, setInstalled] = useState<string[]>()
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function manage(action: 'list' | OcrModelCode) {
    setBusy(action)
    setNotice('')
    setError('')
    try {
      if (action === 'list') {
        setInstalled(await api.ocrModels())
      } else {
        const install = !installed?.includes(action)
        setInstalled(await api.changeOcrModel(action, install))
        setNotice(install ? t('Idioma baixado. Marque-o e salve para usá-lo.') : t('Idioma removido.'))
      }
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause).replace(/^Error invoking remote method '[^']+': Error: /, ''))
    } finally { setBusy('') }
  }

  return <fieldset className="confirm-options ocr-preferences">
    <legend data-preference-keywords={fields.enableImageOCR.keywords}>{t('Reconhecimento de texto (OCR)')}</legend>
    <label className="pref-check">
      <input id="pref-image-ocr" type="checkbox" checked={enableImageOCR} aria-describedby="image-ocr-hint"
        onChange={event => change({ ...options, enableImageOCR: event.target.checked,
          autoImageOCR: event.target.checked && autoImageOCR })} />
      {fields.enableImageOCR.label}
    </label>
    <p className="pref-note" id="image-ocr-hint">
      {t('Inclui imagens na busca e permite copiar o texto pelo botão direito. A extração avulsa funciona mesmo com esta opção desligada.')}
    </p>
    <label className="pref-check" data-preference-parent="pref-image-ocr">
      <input type="checkbox" checked={enableImageOCR && autoImageOCR} disabled={!enableImageOCR}
        onChange={event => change({ ...options, autoImageOCR: event.target.checked })} />
      {fields.autoImageOCR.label}
    </label>
    <label className="pref-check">
      <input type="checkbox" checked={enablePdfOCR} disabled={!previewPdf && !enablePdfOCR}
        aria-describedby={previewPdf ? undefined : 'pdf-ocr-hint'}
        onChange={event => change({ ...options, enablePdfOCR: event.target.checked })} />
      {fields.enablePdfOCR.label}
    </label>
    {!previewPdf && <p className="pref-note" id="pdf-ocr-hint">
      {t('Para pesquisar nos PDFs, ative “{0}” em Documentos na nota.', fields.previewPdf.label)}
    </p>}
    <details onToggle={event => {
      if (event.currentTarget.open && !installed && !busy) void manage('list')
    }}>
      <summary>{fields.ocrLanguages.label}</summary>
      <p data-preference-context="" className="pref-note">
        {t('Escolha de um a quatro idiomas instalados.')} {t('Baixar ou remover tem efeito imediato. O texto é reconhecido neste dispositivo.')}
      </p>
      {ocrModelCodes.map(code => {
        const { locale, bytes } = ocrModelCatalog[code]
        const name = languageName(locale)
        const bundled = defaultOcrLanguages.includes(code)
        const local = bundled || installed?.includes(code)
        const selected = ocrLanguages.includes(code)
        const size = (bytes / 1_000_000).toLocaleString(getLanguage(), { maximumFractionDigits: 1 }) + ' MB'
        return <div className="ocr-language" key={code} data-preference-field="" data-preference-keywords={code}>
          <label className="pref-check">
            <input type="checkbox" checked={selected}
              disabled={!!busy || (selected ? ocrLanguages.length === 1 : !local || ocrLanguages.length >= maxOcrLanguages)}
              onChange={() => change({ ...options, ocrLanguages: selected
                ? ocrLanguages.filter(item => item !== code) : [...ocrLanguages, code] })} />
            {name}
          </label>
          {bundled ? <span>{t('Integrado')}</span> : local ?
            <button type="button" aria-label={t('Remover {0}', name)} onClick={() => manage(code)}
              title={selected || saved.includes(code) ? t('Desmarque o idioma e salve as preferências antes de removê-lo.') : undefined}
              disabled={!!busy || selected || saved.includes(code)}>{t('Remover')}</button> :
            <button type="button" aria-label={t('Baixar {0}', name)} disabled={!!busy || !installed}
              onClick={() => manage(code)}>{busy === code ? t('Baixando…') : t('Baixar')} · {size}</button>}
        </div>
      })}
    </details>
    <div className="ocr-cache" data-preference-field="">
      <button type="button" disabled={!!busy} onClick={() => {
        setNotice('')
        setError('')
        setBusy('clear')
      }}>{t('Limpar cache de OCR')}</button>
      {busy === 'clear' && <ClearOcrDialog target={{ library: api.clearOcrCache }} cancel={() => setBusy('')}
        complete={message => { setBusy(''); setNotice(message) }} />}
    </div>
    <div data-preference-context="">
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </fieldset>
}
