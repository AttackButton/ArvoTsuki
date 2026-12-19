import { getLanguage, t } from '../i18n'
import { useMemo, useState, type FormEvent } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { keyboardAction, type Bindings } from '../editor/shortcut-map'
import type { TreeItem } from '../shared/api'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { Dialog } from './Controls'
import { itemPathLabel } from './Library'
import './footnote-dialog.css'

export interface FootnoteDialogValue {
  text: string
  local: boolean
  targets: string[]
  remember: boolean
}

function searchablePath(value: string) {
  return searchable(value).replaceAll('›', '/')
}

interface Props {
  shortcuts: Bindings
  mode: 'insert' | 'edit' | 'copy'
  items: TreeItem[]
  pageId: string
  initialText: string
  defaultTargets: string[]
  submit: (value: FootnoteDialogValue) => Promise<void>
  close: () => void
}

export function FootnoteDialog({ mode, items, pageId, initialText, defaultTargets, submit, close, shortcuts }: Props) {
  const [text, setText] = useState(initialText)
  const [expanded, setExpanded] = useState(false)
  const [destinationsOpen, setDestinationsOpen] = useState(mode === 'copy')
  const [local, setLocal] = useState(mode !== 'copy')
  const [targets, setTargets] = useState(() => new Set(mode === 'edit' ? [] : defaultTargets))
  const [remember, setRemember] = useState(false)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pages = useMemo(() => {
    if (mode === 'edit') return []
    const byId = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return items.filter(item => item.kind === 'page' && item.id !== pageId).map(item => ({
      id: item.id, path: itemPathLabel(item, byId, labels, ' › '),
    })).sort((a, b) => a.path.localeCompare(b.path, getLanguage(), { numeric: true }))
  }, [mode, items, pageId])
  const chosenTargets = pages.filter(page => targets.has(page.id)).map(page => page.id)
  const term = searchablePath(search.trim())
  const visible = term ? pages.filter(page => searchablePath(page.path).includes(term)) : pages
  const canSave = !!text.trim() && (local || !!chosenTargets.length)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || busy) return
    setBusy(true)
    setError('')
    try {
      await submit({ text: text.trim(), local, targets: chosenTargets, remember })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }
  const title = { insert: t('Inserir nota de rodapé'), edit: t('Editar nota de rodapé'), copy: t('Copiar nota de rodapé') }[mode]
  return <Dialog title={title} close={() => { if (!busy) close() }}>
    <form className="footnote-form" aria-busy={busy} onSubmit={save}>
      {mode === 'copy' ? <blockquote>{text}</blockquote> : <div className="footnote-text-field">
        <label>{t('Texto da nota de rodapé')}
          <textarea value={text} rows={expanded ? 10 : 2} required disabled={busy}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => {
              if (keyboardAction(event.nativeEvent, shortcuts, 'footnote') === 'confirmFootnote') {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }} />
        </label>
        <button type="button" className="tool" disabled={busy} aria-expanded={expanded}
          aria-label={expanded ? t('Recolher caixa de texto') : t('Expandir caixa de texto')}
          title={expanded ? t('Recolher caixa de texto') : t('Expandir caixa de texto')}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>}
      {mode !== 'edit' && <details open={destinationsOpen}
        onToggle={event => setDestinationsOpen(event.currentTarget.open)}>
        <summary>{t('Destinos')}{chosenTargets.length > 0 && ' · ' + chosenTargets.length + (chosenTargets.length === 1 ? ' ' + t('outra nota') : ' ' + t('outras notas'))}</summary>
        <fieldset disabled={busy}>
          {mode === 'insert' && <label className="pref-check">
            <input type="checkbox" checked={local} onChange={event => setLocal(event.target.checked)} />
            {t('Incluir na nota atual')}
          </label>}
          {pages.length > 0 ? <>
            <input type="search" aria-label={t('Pesquisar notas de destino')} placeholder={t('Pesquisar notas de destino')}
              value={search} onChange={event => setSearch(event.target.value)} />
            <div className="footnote-destinations" role="group" aria-label={t('Notas de destino')}>
              {destinationsOpen && visible.map(page => <label key={page.id} className="pref-check" title={page.path}>
                <input type="checkbox" checked={targets.has(page.id)} onChange={event => {
                  const checked = event.target.checked
                  setTargets(previous => {
                    const next = new Set(previous)
                    if (checked) next.add(page.id)
                    else next.delete(page.id)
                    return next
                  })
                }} />
                <span>{page.path}</span>
              </label>)}
              {!visible.length && <p>{t('Nenhuma nota encontrada.')}</p>}
            </div>
          </> : <p>{t('Nenhuma outra nota na biblioteca.')}</p>}
          <label className="pref-check">
            <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
            {t('Usar estes destinos nas próximas inserções')}
          </label>
        </fieldset>
      </details>}
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={!canSave || busy}>
          {{ insert: t('Inserir'), edit: t('Salvar'), copy: t('Copiar') }[mode]}
        </button>
      </div>
    </form>
  </Dialog>
}
