import { t } from '../i18n'
import { useState } from 'react'
import { availableFormats, type AttachmentFormat } from '../shared/attachment-formats'
import { Dialog } from './Controls'

const formatNames: Partial<Record<AttachmentFormat, string>> = {
  aseprite: 'Aseprite', ldtk: 'LDtk', md: 'Markdown', webp: 'WebP', webm: 'WebM',
}

export function InsertFilesDialog({ choose, close, rules }: {
  rules: Record<string, unknown>
  choose: (formats: AttachmentFormat[] | 'all') => void
  close: () => void
}) {
  const attachmentFormats = availableFormats(rules)
  const [formats, setFormats] = useState(attachmentFormats)
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'
  return <Dialog title={t('Inserir arquivos')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (formats.length) choose(formats)
    }}>
      <fieldset className="confirm-options attachment-formats">
        <legend>{t('Formatos exibidos no seletor de arquivos')}</legend>
        <div className="attachment-format-actions">
          <button type="button" disabled={formats.length === attachmentFormats.length}
            onClick={() => setFormats(attachmentFormats)}>{t('Selecionar todos')}</button>
          <button type="button" disabled={!formats.length}
            onClick={() => setFormats([])}>{t('Desmarcar todos')}</button>
          <output aria-label={t('Formatos selecionados')}>{t('{0} de {1}', formats.length, attachmentFormats.length)}</output>
        </div>
        <div className="attachment-format-list">
          {attachmentFormats.map(format => <label className="pref-check" key={format}>
            <input type="checkbox" checked={formats.includes(format)}
              onChange={event => setFormats(event.target.checked
                ? [...formats, format] : formats.filter(item => item !== format))} />
            <span>{formatNames[format] ?? format.replace(/^\./, '').toUpperCase()}
              {format === 'aseprite' && <small> (.aseprite, .ase)</small>}
            </span>
          </label>)}
        </div>
      </fieldset>
      <p className="pref-note">{t('No seletor de arquivos, use')} {modifier}{t('+clique para escolher itens separados, Shift+clique para um intervalo ou')} {modifier}{t('+A para selecionar todos.')}</p>
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="button" onClick={() => choose('all')}>{t('Outros arquivos…')}</button>
        <button type="submit" className="primary" disabled={!formats.length}>{t('Escolher arquivos…')}</button>
      </div>
    </form>
  </Dialog>
}
