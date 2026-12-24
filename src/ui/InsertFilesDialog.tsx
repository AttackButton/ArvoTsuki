import { t } from '../i18n'
import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { availableFormats, type AttachmentFormat, type AttachmentMode } from '../shared/attachment-formats'
import { Dialog } from './Controls'

const formatNames: Partial<Record<AttachmentFormat, string>> = {
  aseprite: 'Aseprite', ldtk: 'LDtk', md: 'Markdown', webp: 'WebP', webm: 'WebM',
}

export function InsertFilesDialog({ choose, close, rules }: {
  rules: Record<string, unknown>
  choose: (formats: AttachmentFormat[] | 'all', mode: AttachmentMode) => void
  close: () => void
}) {
  const attachmentFormats = availableFormats(rules)
  const [formats, setFormats] = useState(attachmentFormats)
  const [mode, setMode] = useState<AttachmentMode>('copy')
  const modes = [
    ['copy', t('Copiar para a biblioteca')],
    ['link', t('Vincular ao original')],
    ['rules', t('Usar regras por extensão')],
  ] as const
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'
  return <Dialog title={t('Inserir arquivos')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (formats.length) choose(formats, mode)
    }}>
      <fieldset className="confirm-options attachment-mode">
        <legend>{t('Como inserir estes arquivos')}</legend>
        {modes.map(([value, label]) => <label key={value} className="pref-check">
          <input type="radio" name="attachment-mode" value={value} checked={mode === value}
            aria-describedby={mode === value ? 'attachment-mode-hint' : undefined}
            onChange={() => setMode(value)} />
          {label}
        </label>)}
        <p id="attachment-mode-hint" className="pref-note" data-mode={mode} aria-live="polite">
          {mode === 'link' && <TriangleAlert aria-hidden="true" size={16} />}
          {mode === 'link'
            ? t('O backup guarda apenas o vínculo. Se mover, renomear ou excluir o original, o arquivo ficará indisponível.')
            : mode === 'copy'
            ? t('A cópia fica na biblioteca e funciona mesmo se o original mudar de lugar.')
            : t('As preferências de cada extensão determinam se o aplicativo copia, vincula ou pergunta.')}
        </p>
      </fieldset>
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
        <button type="button" onClick={() => choose('all', mode)}>{t('Outros arquivos…')}</button>
        <button type="submit" className="primary" disabled={!formats.length}>{t('Escolher arquivos…')}</button>
      </div>
    </form>
  </Dialog>
}
