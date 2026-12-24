import { t } from '../i18n'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Link2 } from 'lucide-react'
import { isWorkspaceShortcut, shortcutLabel } from '../editor/shortcut-map'
import type { TreeItem } from '../shared/api'
import { namesakeLabels } from '../shared/tree'
import { anchorAt, Popup, Tool, type Anchor } from './Controls'
import { itemPathLabel } from './Library'
import { LibraryIcon } from './LibraryIcon'
import './navigation-controls.css'

type Props = {
  items: TreeItem[]
  entries: string[]
  index: number
  recent: number[]
  shortcuts: Record<string, string>
  navigate: (index: number) => void
  origin?: { label: string; name: string; run(): void }
}

const title = t('Abas recentemente acessadas')
const separator = ' › '

export function NavigationControls({ items, entries, index, recent, shortcuts, navigate, origin }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const popupId = useId()
  const [at, setAt] = useState<Anchor | null>(null)
  // Workspace shortcuts can change the note before the popup gets the key.
  useEffect(() => setAt(null), [index])
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const previous = byId.get(entries[index - 1])
  const next = byId.get(entries[index + 1])
  const backKey = shortcutLabel('navigateBack', shortcuts)
  const forwardKey = shortcutLabel('navigateForward', shortcuts)
  const visits = useMemo(() => {
    if (!at) return []
    const labels = namesakeLabels(items)
    return recent.flatMap(position => {
      const id = entries[position]
      const item = byId.get(id)
      if (item?.kind !== 'page') return []
      const parent = item.parentId && byId.get(item.parentId)
      return [{ position, item, name: labels.get(id) ?? item.name,
        folder: parent ? itemPathLabel(parent, byId, labels, separator) : t('Raiz da biblioteca') }]
    })
  }, [at, items, byId, entries, recent])

  function showHistory() {
    setAt(anchorAt(trigger.current!))
  }

  return (
    <div className="navigation-controls" role="group" aria-label={t('Histórico de navegação')}>
      <Tool label={t('Voltar')} hint={t('Voltar{0}{1}', previous ? ' · ' + previous.name : '', backKey ? ' (' + backKey + ')' : '')}
        disabled={!previous} onClick={() => navigate(index - 1)}>
        <ArrowLeft aria-hidden="true" />
      </Tool>
      <Tool label={t('Avançar')} hint={t('Avançar{0}{1}', next ? ' · ' + next.name : '', forwardKey ? ' (' + forwardKey + ')' : '')}
        disabled={!next} onClick={() => navigate(index + 1)}>
        <ArrowRight aria-hidden="true" />
      </Tool>
      <button type="button" ref={trigger} className={'tool history-toggle' + (at ? ' active' : '')}
        title={title} aria-label={title} aria-expanded={!!at} aria-controls={at ? popupId : undefined}
        aria-haspopup="menu" disabled={!entries.length && !origin}
        onClick={() => at ? setAt(null) : showHistory()}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' || isWorkspaceShortcut(event.nativeEvent, shortcuts)) return
          event.preventDefault()
          showHistory()
        }}>
        <ChevronDown aria-hidden="true" />
      </button>
      {at && <Popup id={popupId} label={title} at={at} trigger={trigger.current ?? undefined}
        focusFirst close={() => setAt(null)}>
        <h3>{title}</h3>
        <div role="menu" aria-label={title} className="navigation-history"
          onKeyDown={event => {
            if (isWorkspaceShortcut(event.nativeEvent, shortcuts)) {
              setAt(null)
              return
            }
            if (event.key === 'Tab') {
              trigger.current?.focus()
              setAt(null)
            } else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault()
              const rows = event.currentTarget.querySelectorAll('button')
              rows[event.key === 'Home' ? 0 : rows.length - 1]?.focus()
            }
          }}>
          <div className="navigation-visits">
            {visits.map(({ item, position, name, folder }) => {
              const current = position === index
              const hint = current ? t('Atual') : position === index - 1 ? t('Voltar') : ''
              const Icon = current ? Check : ArrowLeft
              return <button type="button" role="menuitem" key={item.id} className="menu-item"
                title={folder + separator + name} aria-label={name} aria-description={hint ? hint + ' · ' + folder : folder}
                aria-current={current ? 'page' : undefined}
                onClick={() => {
                  setAt(null)
                  if (!current) navigate(position)
                }}>
                {hint ? <Icon className="visit-marker" aria-hidden="true" /> : <LibraryIcon item={item} />}
                <span className="recent-caption"><span>{name}</span><small>{folder}</small></span>
                {hint && <small className="visit-hint">{hint}</small>}
              </button>
            })}
          </div>
          {origin && <button type="button" role="menuitem" className="menu-item navigation-origin"
            title={origin.label + ' · ' + origin.name} aria-label={origin.label} aria-description={origin.name}
            onClick={() => {
              setAt(null)
              origin.run()
            }}>
            <Link2 aria-hidden="true" />
            <span className="recent-caption"><span>{origin.label}</span><small>{origin.name}</small></span>
          </button>}
        </div>
      </Popup>}
    </div>
  )
}
