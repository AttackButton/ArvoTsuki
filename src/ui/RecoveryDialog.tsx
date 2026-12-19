import { getLanguage, t } from '../i18n'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Slice } from '@tiptap/pm/model'
import { CodeXml, FileText, Trash2 } from 'lucide-react'
import { parseDocument } from '../editor/codec'
import type { RecoveryEntry } from '../shared/api'
import { Dialog } from './Controls'
import { NotePreview } from './PasteOptions'
import './recovery-dialog.css'

interface Props {
  entries: RecoveryEntry[]
  read: (id: string) => Promise<string>
  restore: (id: string) => Promise<void>
  discard: (id: string) => Promise<void>
  close: () => void
}

const date = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'short', timeStyle: 'medium' })
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const reasons = {
  pending: t('Gravação pendente'),
  cleared: t('Antes da limpeza'),
  changed: t('Antes da alteração'),
}

function CopyPreview({ markdown }: { markdown: string }) {
  const [showSource, setShowSource] = useState(false)
  // Keep startup responsive even for very large or incompatible notes.
  // The complete original source is always available for selection.
  const sample = useMemo(() => {
    if (markdown.length > 250_000) return null
    try { return new Slice(parseDocument(markdown).content, 0, 0) }
    catch { return null }
  }, [markdown])
  return <>
    {sample && <button type="button" className="recovery-mode" onClick={() => setShowSource(!showSource)}>
      {showSource ? <><FileText />{t('Ver prévia')}</> : <><CodeXml />{t('Ver Markdown')}</>}
    </button>}
    {showSource || !sample ? <>
      <div className="paste-preview-label">Markdown</div>
      <textarea aria-label={t('Markdown da cópia')} value={markdown} readOnly spellCheck={false} />
    </> : <NotePreview label={t('Prévia da cópia')} slice={sample} maxChars={16_000} maxLines={300} />}
  </>
}

type Loaded = { id: string; markdown: string } | { id: string; error: string }

export function RecoveryDialog({ entries, read, restore, discard, close }: Props) {
  const [selected, setSelected] = useState(() => entries.find(entry => entry.prompt)?.id)
  const entry = entries.find(item => item.id === selected) ?? entries[0]
  const id = entry?.id
  const [loaded, setLoaded] = useState<Loaded>()
  const [attempt, setAttempt] = useState(0)
  const [confirm, setConfirm] = useState<RecoveryEntry>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const load = useEffectEvent(read)

  useEffect(() => {
    if (!id) return
    let active = true
    setLoaded(undefined)
    load(id).then(markdown => {
      if (active) setLoaded({ id, markdown })
    }, cause => {
      if (active) setLoaded({ id, error: message(cause) })
    })
    return () => { active = false }
  }, [id, attempt])

  async function perform(action: Props['restore'], target: RecoveryEntry) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await action(target.id)
      setConfirm(undefined)
    } catch (cause) {
      setError(message(cause))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  function cancelDiscard() {
    if (locked.current) return
    setConfirm(undefined)
    setError('')
  }

  const current = loaded?.id === id ? loaded : undefined
  return <>
    <Dialog title={t('Recuperar notas')} close={() => { if (!locked.current && !confirm) close() }}>
      {entry ? <>
        <p className="recovery-summary">{t('A recuperação cria uma nova nota ao lado da original. Os anexos continuam ligados aos mesmos arquivos.')}</p>
        <div className="recovery-browser">
          <ul aria-label={t('Cópias disponíveis')}>
            {entries.map((item, index) => <li key={item.id}>
              <button type="button" aria-pressed={item.id === id} disabled={busy}
                data-initial-focus={item.id === id ? '' : undefined}
                tabIndex={item.id === id ? 0 : -1}
                onKeyDown={event => {
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                  event.preventDefault()
                  const next = index + (event.key === 'ArrowDown' ? 1 : -1)
                  if (!entries[next]) return
                  const target = event.currentTarget.closest('ul')?.querySelectorAll('button')[next]
                  target?.focus()
                  target?.click()
                }}
                onClick={() => { setSelected(item.id); setError('') }}>
                <strong>{item.name}</strong>
                <span>{item.path || t('Raiz da biblioteca')}</span>
                <small>{reasons[item.reason]}</small>
                <time dateTime={item.updatedAt}>{date.format(new Date(item.updatedAt))}</time>
              </button>
            </li>)}
          </ul>
          <div className="recovery-content">
            {current ? 'markdown' in current ? <CopyPreview key={id} markdown={current.markdown} /> :
              <div role="alert">
                <p>{current.error}</p>
                <button type="button" className="primary" onClick={() => setAttempt(n => n + 1)}>{t('Tentar novamente')}</button>
              </div> : <p role="status">{t('Lendo cópia…')}</p>}
          </div>
        </div>
        {entry.reason !== 'pending' && <p className="recovery-summary">
          {t('Esta cópia fica disponível por até 7 dias. A próxima limpeza ou alteração protegida a substitui. Repor o conteúdo original remove a cópia.')}</p>}
        {error && !confirm && <p role="alert" className="recovery-error">{error}</p>}
        <div className="dialog-actions recovery-actions">
          <button type="button" className="danger" disabled={busy} onClick={() => { setError(''); setConfirm(entry) }}>
            <Trash2 />{t('Descartar cópia…')}</button>
          <button type="button" disabled={busy} title={t('Reabrir em Arquivo → Recuperar notas')} onClick={close}>{t('remind::Depois')}</button>
          <button type="button" className="primary" disabled={busy || !current || !('markdown' in current)}
            onClick={() => void perform(restore, entry)}>{t('Recuperar em nova nota')}</button>
        </div>
      </> : <>
        <p>{t('Nenhuma cópia disponível.')}</p>
        <p className="recovery-summary">{t('Aqui aparecem gravações interrompidas e cópias feitas antes de apagar, recortar ou substituir trechos grandes ou notas inteiras.')}</p>
        <div className="dialog-actions"><button type="button" data-initial-focus onClick={close}>{t('Fechar')}</button></div>
      </>}
    </Dialog>
    {confirm && <Dialog title={t('Descartar cópia?')} close={cancelDiscard}>
      <p className="recovery-confirm">{t('A cópia de')} <strong>“{confirm.name}”</strong> {t('de')} {date.format(new Date(confirm.updatedAt))} {t('será excluída permanentemente. A nota original ficará intacta.')}</p>
      {error && <p role="alert" className="recovery-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" data-initial-focus disabled={busy} onClick={cancelDiscard}>{t('Cancelar')}</button>
        <button type="button" className="destructive" disabled={busy} onClick={() => void perform(discard, confirm)}>{t('Descartar cópia')}</button>
      </div>
    </Dialog>}
  </>
}
