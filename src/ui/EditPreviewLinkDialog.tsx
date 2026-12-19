import { t } from '../i18n'
import { useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { MediaOccurrence } from '../editor/media-actions'
import { editPreviewLink } from '../editor/linked-media'
import { Dialog } from './Controls'

export function EditPreviewLinkDialog({ editor, card, visitedUrl, close }: {
  editor: Editor; card: MediaOccurrence; visitedUrl?: string; close(): void
}) {
  const { src, name } = card.node.attrs
  const [url, setUrl] = useState<string>(src)
  const [title, setTitle] = useState<string>(name === src ? '' : name)
  const [error, setError] = useState('')
  function save(address: string, label?: string) {
    const result = editPreviewLink(editor.view, card, address, label)
    if (result) setError(result)
    else close()
  }
  if (visitedUrl) return <Dialog title={t('Atualizar link original?')} close={close}>
    <p>{t('O novo endereço substituirá o link salvo neste cartão. Confira os dois antes de confirmar.')}</p>
    <dl className="website-link-change">
      <dt>{t('Endereço salvo na nota')}</dt>
      <dd dir="ltr">{src}</dd>
      <dt>{t('Novo endereço')}</dt>
      <dd dir="ltr">{visitedUrl}</dd>
    </dl>
    {error && <p role="alert" className="danger">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="cancel" data-initial-focus onClick={close}>{t('Cancelar')}</button>
      <button type="button" className="primary" onClick={() => save(visitedUrl)}>{t('Atualizar link')}</button>
    </div>
  </Dialog>
  return <Dialog title={t('Editar link original')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      save(url.trim(), title.trim())
    }}>
      <label>{t('Endereço salvo na nota')}
        <input value={url} onChange={event => setUrl(event.target.value)} spellCheck={false} required />
      </label>
      <label>{t('Título do cartão')}
        <input value={title} onChange={event => setTitle(event.target.value)} placeholder={url} />
      </label>
      <p className="pref-note">{t('O cartão abrirá neste endereço. Deixe o título em branco para mostrar o próprio link.')}</p>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary">{t('Salvar')}</button>
      </div>
    </form>
  </Dialog>
}
