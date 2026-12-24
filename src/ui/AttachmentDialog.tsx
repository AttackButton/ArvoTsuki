import { getLanguage, t } from '../i18n'
import { useEffect, useState } from 'react'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { DesktopAPI } from '../shared/api'
import type { AttachmentState } from '../shared/attachment-state'
import { attachmentId } from '../shared/attachment-identity'
import { isLocalAnimation } from '../editor/animated-image-view'
import type { MediaOccurrence } from '../editor/media-actions'
import { attachmentReference } from '../editor/attachment-reading'
import { savePlaybackPositions } from '../editor/media-file-view'
import { Dialog } from './Controls'
import './attachment-dialog.css'

const stamp = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'short', timeStyle: 'medium' })
const errorMessage = (error: unknown) => error instanceof Error ? error.message.replace(/^.*?Error: /, '') : String(error)

export function AttachmentDialog({ view, item, attachmentDocument, copy, close }: {
  view: EditorView
  item: MediaOccurrence
  attachmentDocument: DesktopAPI['attachmentDocument']
  copy: boolean
  close(): void
}) {
  const { node, pos } = item
  const [state, setState] = useState<AttachmentState>()
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [clean, setClean] = useState(false)
  const [busy, setBusy] = useState(false)
  const [relatedId, setRelatedId] = useState('')
  const [animation, setAnimation] = useState(false)
  const pdf = node.attrs.src.endsWith('.pdf')
  useEffect(() => {
    let active = true
    const ref = attachmentReference(node)
    if (ref) void savePlaybackPositions(view).then(() => attachmentDocument(ref)).then(async info => {
      if (!active) return
      const animated = copy && node.type.name === 'image' && await isLocalAnimation(view.nodeDOM(pos))
      if (!active) return
      setAnimation(animated)
      setState(info)
      setName(info.suggestedName)
    }).catch(error => { if (active) setError(errorMessage(error)) })
    return () => { active = false }
  }, [view, node, pos, copy, attachmentDocument])

  async function insert() {
    const ref = attachmentReference(node)
    if (busy || !state || !ref) return
    setBusy(true)
    setError('')
    try {
      const after = pos + node.nodeSize
      const check = () => {
        if (view.isDestroyed || !view.editable || view.state.doc.nodeAt(pos) !== node)
          throw Error(t('O anexo mudou. Abra o menu novamente.'))
        const point = view.state.doc.resolve(after)
        if (!point.parent.canReplaceWith(point.index(), point.index(), node.type, node.marks))
          throw Error(t('Não é possível inserir a cópia aqui.'))
      }
      if (node.type.name === 'mediaFile') await savePlaybackPositions(view)
      check()
      const target = copy ? await attachmentDocument(ref, { type: 'copy', name, clean })
        : state.related?.find(doc => doc.id === relatedId)
      if (!target) throw Error(t('Selecione um documento.'))
      check()
      const key = node.type.name === 'image' ? 'alt' : 'name'
      const documentId = target.id === attachmentId(ref.src) ? null : target.id
      const duplicate = node.type.create({ ...node.attrs, [key]: target.name, documentId }, null, node.marks)
      const tr = closeHistory(view.state.tr).insert(after, duplicate)
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, after)).scrollIntoView())
      view.dispatch(closeHistory(view.state.tr))
      close()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return <Dialog title={copy ? t('Criar cópia independente') : t('Detalhes do anexo')} close={() => { if (!busy) close() }} keepMarkerSelection>
    <form className="attachment-dialog" onSubmit={event => {
      event.preventDefault()
      if (copy) void insert()
      else close()
    }}>
      {state ? <>
        <strong>{state.name}</strong>
        {copy ? <>
          <label>{t('Nome da cópia')}
            <input autoFocus required maxLength={160} value={name} disabled={busy} onFocus={e => e.target.select()}
              onChange={event => { setError(''); setName(event.target.value) }} />
          </label>
          {(pdf || node.type.name === 'mediaFile' || animation) && <fieldset disabled={busy}>
            <legend>{t('Conteúdo inicial')}</legend>
            <label><input type="radio" name="start" checked={!clean} onChange={() => setClean(false)} />
              {pdf ? t('Copiar anotações, marcadores e progresso') : animation
                ? t('Copiar marcadores de tempo') : t('Copiar marcadores de tempo e progresso')}</label>
            <label><input type="radio" name="start" checked={clean} onChange={() => setClean(true)} />{t('Começar em branco')}</label>
          </fieldset>}
          <p>{t('A cópia será inserida após o anexo. As duas versões usam o mesmo arquivo e mantêm seus próprios dados.')}</p>
          {pdf && clean && <p>{t('As marcações gravadas no próprio PDF continuam visíveis.')}</p>}
        </> : <>
          <dl>
            <dt>{t('Origem')}</dt><dd>{state.sourceId ? t('Cópia independente de') + ' ' + state.sourceName : t('Anexo original')}</dd>
            <dt>{t('Criação')}</dt><dd>{stamp.format(new Date(state.createdAt))}</dd>
            <dt>{t('Modificação')}</dt><dd>{stamp.format(new Date(state.updatedAt))}</dd>
            {pdf && <>
              <dt>{t('pdf::Marcadores')}</dt><dd>{state.marks.filter(m => !m.boxes.length && (!m.kind || m.kind === 'bookmark')).length}</dd>
              <dt>{t('Destaques')}</dt><dd>{state.marks.filter(m => m.boxes.length && (!m.kind || m.kind === 'highlight')).length}</dd>
              <dt>{t('Última página')}</dt><dd>{state.position || '—'}</dd>
            </>}
            <dt>{t('Identificador')}</dt><dd>{state.id}</dd>
          </dl>
          <p>{t('Copiar e colar este item mantém o vínculo. Seu tamanho na nota pode ser ajustado separadamente.')}</p>
          {!!state.related?.length && view.editable && <label>{t('Outros documentos com o mesmo arquivo')}
            <select value={relatedId} onChange={event => setRelatedId(event.target.value)}>
              <option value="">{t('Escolha para inserir na nota…')}</option>
              {state.related.map(other => <option value={other.id} key={other.id}>{other.name}</option>)}
            </select>
          </label>}
        </>}
      </> : !error && <p role="status">{t('Lendo anexo…')}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        {copy && <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>}
        {relatedId && <button type="button" className="cancel" disabled={busy} onClick={() => void insert()}>{t('Inserir referência')}</button>}
        <button className="primary" type="submit" disabled={busy || copy && (!state || !name.trim())}>
          {copy ? t('Criar cópia') : t('Fechar detalhes')}
        </button>
      </div>
    </form>
  </Dialog>
}
