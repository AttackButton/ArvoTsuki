import { t } from '../i18n'
import { useMemo, useRef, useState } from 'react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { serializeMarkdown } from '../editor/codec'
import type { DesktopAPI } from '../shared/api'
import { Dialog } from './Controls'

// The documents are immutable. Keep both available if the write completes
// or the user switches tabs while the dialog is open.
export type Draft = { name: string; current: PMNode; previous?: PMNode }

function source(doc: PMNode) {
  try { return { text: serializeMarkdown(doc), format: 'Markdown' } }
  catch {
    // Conversion may itself be the reason saving failed. Preserve objects,
    // marks and links in the editor's native representation in that case.
    return { text: JSON.stringify(doc.toJSON(), null, 2), format: 'JSON' }
  }
}

export function EmergencyCopy({ draft, copy, close }: {
  draft: Draft; copy: DesktopAPI['copyDraft']; close: () => void
}) {
  const empty = draft.current.childCount === 1 && draft.current.firstChild?.isTextblock && !draft.current.firstChild.content.size
  const [previous, setPrevious] = useState(!!draft.previous && !!empty)
  const [state, setState] = useState<'ready' | 'copying' | 'done' | 'failed'>('ready')
  const field = useRef<HTMLTextAreaElement>(null)
  const doc = previous && draft.previous ? draft.previous : draft.current
  const { text, format } = useMemo(() => source(doc), [doc])
  async function copySource() {
    setState('copying')
    try {
      await copy(text)
      setState('done')
    } catch {
      setState('failed')
      field.current?.focus()
      field.current?.select()
    }
  }
  return <Dialog title={t('Cópia de emergência')} close={close}>
    <p className="recovery-summary">{t('Copie o conteúdo de')} <strong>{draft.name}</strong> {t('e salve em outro programa. Os anexos aparecem como referências aos arquivos originais.')}</p>
    {draft.previous && <select aria-label={t('Versão da nota')} value={previous ? 'before' : 'current'}
      disabled={state === 'copying'} onChange={event => {
        setPrevious(event.target.value === 'before')
        setState('ready')
      }}>
      <option value="current">{t('Conteúdo atual')}</option>
      <option value="before">{t('Antes da alteração')}</option>
    </select>}
    {format === 'JSON' && <p role="alert" className="recovery-error">{t('A conversão para Markdown falhou. Guarde o conteúdo em JSON para recuperação.')}</p>}
    <textarea ref={field} className="emergency-source" aria-label={t('Conteúdo para copiar')} value={text} readOnly spellCheck={false} />
    {state === 'done' && <p role="status" className="recovery-summary">{t('Conteúdo copiado. Cole em outro programa antes de sair.')}</p>}
    {state === 'failed' && <p role="alert" className="recovery-error">{t('A cópia automática falhou. Use Ctrl+C para copiar a seleção.')}</p>}
    <div className="dialog-actions">
      <button type="button" onClick={close}>{t('Concluir')}</button>
      <button type="button" className="primary" onClick={() => void copySource()} disabled={!text || state === 'copying'}>{t('Copiar')} {format}</button>
    </div>
  </Dialog>
}
