import { t } from '../i18n'
import { useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import { actionLabels, defaultShortcuts, formatShortcut, shortcutConflicts, shortcutFromEvent,
  shortcutIds, shortcutLabel, shortcutScope, shortcutValue, type ShortcutId } from '../editor/shortcut-map'
import { assignShortcut, displacedKey, resetShortcuts, shortcutWarning } from '../editor/shortcut-edit'
import { searchable } from '../shared/search-text'
import { Dialog, Tool } from './Controls'
import './shortcut-dialog.css'

type Overrides = Record<string, string>
type Proposal = { id: ShortcutId; value: string; owners: ShortcutId[] }

function RestoreIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" width="15" height="15" aria-hidden="true">
    <path d="M6.937 11.94a6.643 6.643 0 1 1 6.643 6.643v3.322A9.965 9.965 0 1 0 3.616 11.94H.294l4.982 6.643 4.983-6.643Z" />
  </svg>
}

function useShortcutEdits(bindings: Overrides, change: (next: Overrides) => void) {
  const [pending, setPending] = useState<Proposal>()
  const [warning, setWarning] = useState('')
  const [replaced, setReplaced] = useState(0)

  function apply({ id, value, owners }: Proposal) {
    change(assignShortcut(bindings, id, value))
    setReplaced(owners.length)
    setPending(undefined)
  }

  function propose(id: ShortcutId, value: string) {
    setWarning('')
    const owners = shortcutConflicts(id, value, bindings)
    if (owners.length) setPending({ id, value, owners })
    else apply({ id, value, owners })
  }

  function capture(id: ShortcutId, event: KeyboardEvent, stop?: () => void) {
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event
    if (!ctrlKey && !metaKey && !altKey && key === 'Tab') return
    if (key === 'Escape' && !stop) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(key)) return
    if (key === 'Escape') {
      setWarning('')
    } else if (!ctrlKey && !altKey && !metaKey && !shiftKey && (key === 'Delete' || key === 'Backspace')) {
      propose(id, '')
    } else {
      const value = shortcutFromEvent(event.nativeEvent)
      const issue = value && shortcutWarning(value)
      if (!value || issue) {
        setWarning(issue || t('Escolha outra combinação para evitar conflitos com a digitação do teclado.'))
        return
      }
      propose(id, value)
    }
    stop?.()
  }

  const cancel = () => setPending(undefined)
  const popup = pending && createPortal(
    <Dialog title={t('Substituir atalho?')} close={cancel}>
      <div className="shortcut-confirm">
        <p>{t('Usar')} <kbd>{formatShortcut(pending.value)}</kbd> {t('para')} <strong>{actionLabels[pending.id]}</strong>?</p>
        <p>{t('A combinação será removida')} {pending.owners.length === 1 ? t('deste comando') : t('destes comandos')}.</p>
        <ul>{pending.owners.map(id => <li key={id}>{actionLabels[id]}</li>)}</ul>
        <p>{t('Você poderá definir outro atalho em')} <strong>{t('Atalhos de teclado → Substituídos')}</strong>.</p>
      </div>
      <div className="dialog-actions">
        <button type="button" className="cancel" data-initial-focus onClick={cancel}>{t('Cancelar')}</button>
        <button type="button" className="primary" onClick={() => apply(pending)}>{t('Substituir')}</button>
      </div>
    </Dialog>, document.body)

  return { capture, propose, popup, warning, replaced, clearNotice() { setWarning(''); setReplaced(0) } }
}

export function FootnoteShortcut({ bindings, change, enabled }: {
  bindings: Overrides; change: (next: Overrides) => void; enabled: boolean
}) {
  const edits = useShortcutEdits(bindings, change)
  return <>
    <label data-preference-parent="pref-footnotes" data-preference-keywords={t('footnote shortcut teclado')}>
      {t('Atalho para inserir nota de rodapé')}<input readOnly disabled={!enabled} placeholder={t('Sem atalho')} aria-describedby="footnote-shortcut-hint"
        value={shortcutLabel('insertFootnote', bindings)} onKeyDown={event => edits.capture('insertFootnote', event)} />
    </label>
    <p className="pref-note" id="footnote-shortcut-hint" role="status">
      {edits.warning || (edits.replaced ? t('Veja os comandos substituídos em Ferramentas → Atalhos de teclado.') :
        t('Pressione a combinação desejada ou Delete para remover o atalho.'))}
    </p>
    {edits.popup}
  </>
}

const groups = {
  workspace: t('Navegação e pesquisa'), editor: t('Edição e formatação'), table: t('Tabelas'),
  library: t('Biblioteca e favoritos'), zoom: t('Zoom'),
  footnote: t('Janela de nota de rodapé'), findPanel: t('Painel Localizar e aplicar'),
}

function previousUse(id: ShortcutId, bindings: Overrides) {
  const previous = displacedKey(bindings, id)
  if (!previous) return ''
  const owners = shortcutConflicts(id, previous, bindings)
  const label = formatShortcut(previous)
  return owners.length ? t('{0} agora em {1}', label, owners.map(owner => actionLabels[owner]).join((' ' + t('e') + ' '))) : t('Antes, {0}', label)
}

export function ShortcutDialog({ initial, save, busy, error, close, inPreferences }: {
  initial: Overrides; save: (value: Overrides) => void; busy: boolean; error?: string; close: () => void
  inPreferences?: boolean
}) {
  const [bindings, change] = useState(initial)
  const [recording, record] = useState<ShortcutId>()
  const [query, search] = useState('')
  const [filter, setFilter] = useState('all')
  const [resetting, reset] = useState(false)
  const edits = useShortcutEdits(bindings, change)
  const changed = (id: ShortcutId) => defaultShortcuts[id] !== shortcutValue(id, bindings)
  const displaced = shortcutIds.filter(id => displacedKey(bindings, id))
  const filters = {
    all: shortcutIds,
    changed: shortcutIds.filter(changed),
    removed: shortcutIds.filter(id => !shortcutValue(id, bindings)),
    replaced: displaced,
  }
  const terms = searchable(query).split(/\s+/).filter(Boolean)
  const visible = filters[filter as keyof typeof filters].filter(id => {
    const text = searchable([actionLabels[id], groups[shortcutScope(id)], shortcutLabel(id, bindings),
      shortcutValue(id, bindings), formatShortcut(defaultShortcuts[id]), previousUse(id, bindings)].join(' '))
    return terms.every(term => text.includes(term))
  })
  const cancelReset = () => reset(false)
  return <Dialog title={t('Atalhos de teclado')} close={close}>
    <div className="shortcut-editor">
      <div className="shortcut-search">
        <div className="preference-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label={t('Pesquisar atalhos')} placeholder={t('Pesquisar comando ou atalho')} value={query}
            onChange={event => search(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                search('')
              }
            }} />
          {query && <Tool label={t('Limpar pesquisa')} onClick={() => search('')}><X /></Tool>}
        </div>
        <select aria-label={t('Filtrar atalhos')} value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">{t('Todos ({0})', shortcutIds.length)}</option>
          <option value="changed">{t('Alterados ({0})', filters.changed.length)}</option>
          <option value="removed">{t('Sem atalho ({0})', filters.removed.length)}</option>
          <option value="replaced">{t('Substituídos ({0})', displaced.length)}</option>
        </select>
      </div>
      <div className="shortcut-status" role="status">
        {edits.warning || (edits.replaced && displaced.length ?
          <>{t('Atalho substituído.')} <button type="button" onClick={() => {
            search('')
            setFilter('replaced')
            edits.clearNotice()
          }}>{t('Ver substituídos')}</button></> :
          t('Clique no atalho e pressione as teclas. Use Esc para cancelar ou Delete para remover.'))}
      </div>
      <div className="shortcut-list" key={filter + query}>
        {!visible.length && <p role="status">{t('Nenhum comando encontrado.')}</p>}
        {Object.entries(groups).map(([scope, label]) => {
          const ids = visible.filter(id => shortcutScope(id) === scope)
          return ids.length > 0 && <section key={scope} aria-label={label}>
            <h3>{label}</h3>
            {ids.map(id => {
              const name = actionLabels[id]
              const current = shortcutLabel(id, bindings)
              const previous = previousUse(id, bindings)
              const original = formatShortcut(defaultShortcuts[id]) || t('Sem atalho')
              const stop = () => record(undefined)
              return <div className="shortcut-row" key={id}>
                <span>{name}{previous && <small>{previous}</small>}</span>
                <button type="button" className="shortcut-key" aria-label={t('Editar atalho de {0}', name)}
                  aria-pressed={recording === id} aria-description={current || t('Sem atalho')}
                  onClick={() => { edits.clearNotice(); record(id) }}
                  onBlur={stop} onKeyDown={event => {
                    if (recording === id) edits.capture(id, event, stop)
                  }}>
                  {recording === id ? t('Pressione as teclas…') : current ? <kbd>{current}</kbd> : t('Sem atalho')}
                </button>
                <Tool label={t('Remover atalho de {0}', name)} disabled={!current}
                  onClick={() => edits.propose(id, '')}><X /></Tool>
                <Tool label={t('Restaurar padrão de {0}', name)} hint={t('Restaurar padrão · {0}', original)} disabled={!changed(id)}
                  onClick={() => edits.propose(id, defaultShortcuts[id])}><RestoreIcon /></Tool>
              </div>
            })}
          </section>
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy || !filters.changed.length} onClick={() => reset(true)}>
          <RestoreIcon /> {t('Restaurar todos')}</button>
        <button type="button" className="cancel" onClick={close} disabled={busy}>{t('Cancelar')}</button>
        <button type="button" className="primary" onClick={() => save(bindings)} disabled={busy}>
          {inPreferences ? t('Voltar às preferências') : t('Salvar')}
        </button>
      </div>
      {edits.popup}
      {resetting && createPortal(<Dialog title={t('Restaurar todos os atalhos?')} close={cancelReset}>
        <p>{t('Todos os comandos voltarão aos atalhos originais. Salve para aplicar essa mudança.')}</p>
        <div className="dialog-actions">
          <button type="button" className="cancel" data-initial-focus onClick={cancelReset}>{t('Cancelar')}</button>
          <button type="button" className="primary" onClick={() => {
            edits.clearNotice()
            change(resetShortcuts(bindings))
            setFilter('all')
            search('')
            cancelReset()
          }}>{t('Restaurar todos')}</button>
        </div>
      </Dialog>, document.body)}
    </div>
  </Dialog>
}
