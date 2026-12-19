import { t } from '../i18n'
import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { parseClipboardTableText } from '../editor/clipboard-table-text'
import { Dialog } from './Controls'

export function PasteTableDialog({ editor, close, initialText = '' }: { editor: Editor; close: () => void; initialText?: string }) {
  const [text, setText] = useState(initialText)
  const [error, setError] = useState('')
  const rows = useMemo(() => parseClipboardTableText(text, { aligned: true }), [text])
  return <Dialog title={t('Colar como tabela')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!rows) return
      if (!editor.isDestroyed && editor.isEditable && editor.commands.insertTextTable(rows)) close()
      else setError(t('Não foi possível inserir a tabela nesta posição.'))
    }}>
      <label>{t('Cole o texto da tabela')}<textarea className="paste-table-text" rows={7} value={text} wrap="off" spellCheck={false}
          placeholder={t('Produto    Quantidade\nCaneta     12\nCaderno    5')}
          onChange={event => { setText(event.target.value); setError('') }} />
      </label>
      <p className="paste-table-status" role="status">{rows
        ? t('{0} linhas × {1} colunas', rows.length, rows[0].length)
        : t('Cole pelo menos duas linhas com colunas separadas por tabulações ou por espaços alinhados.')}</p>
      {error && <p className="table-input-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={!rows}>{t('Inserir')}</button>
      </div>
    </form>
  </Dialog>
}
