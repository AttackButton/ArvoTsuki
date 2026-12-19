import { t } from '../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { Preferences } from '../shared/api'
import { anchorAt, MenuItem, Popup, Tool, type Anchor } from './Controls'
import { nightOptions, nightScopeLabels, nightScopes } from './palette-preferences'

export function NightGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12.5q5.2-.7 10 2.6 4.8-3.3 10-2.6v7q-5.2-.7-10 2.3-4.8-3-10-2.3zM12 15.1v6.5" />
    <path d="M11 2.2a4.6 4.6 0 1 0 5.2 6.5A5.6 5.6 0 0 1 11 2.2Z" />
    <path d="M18.7 2.6v3.6m-1.8-1.8h3.6" />
  </svg>
}

type NightPreferences = Pick<Preferences, 'nightMode' | 'nightMonochrome' | 'nightPreserveImages' | 'nightScope'>

export function NightMode({ prefs, prefer, toggle, shortcut }: {
  prefs: NightPreferences
  prefer(patch: Partial<NightPreferences>): void
  toggle(): void
  shortcut?: string
}) {
  const { nightMode, nightMonochrome, nightPreserveImages, nightScope } = prefs
  const [menu, setMenu] = useState<Anchor>()
  const button = useRef<HTMLDivElement>(null)
  const label = t('Opções do modo noturno')

  // A single set of display flags also reaches previews in full screen and
  // inactive tabs. No editor transactions, style changes to marks or reloads.
  useLayoutEffect(() => {
    const { dataset } = document.documentElement
    const flags = { nightMode, nightMonochrome, nightPreserveImages,
      nightNotes: nightScope !== 'pdf', nightPdf: nightScope !== 'notes' }
    for (const [name, active] of Object.entries(flags)) {
      if (active) dataset[name] = 'true'
      else delete dataset[name]
    }
  }, [nightMode, nightMonochrome, nightPreserveImages, nightScope])
  useLayoutEffect(() => () => {
    const { dataset } = document.documentElement
    delete dataset.nightMode
    delete dataset.nightMonochrome
    delete dataset.nightPreserveImages
    delete dataset.nightNotes
    delete dataset.nightPdf
  }, [])

  const open = () => setMenu(anchorAt(button.current!))
  const action = nightMode ? t('Desativar modo noturno') : t('Ativar modo noturno')
  return <div ref={button} className="night-switch" data-editor-toolbar-popup=""
    onContextMenu={event => { event.preventDefault(); open() }}
    onKeyDown={event => {
      if (event.key === 'ArrowDown' && !menu) { event.preventDefault(); open() }
    }}>
    <Tool label={t('Modo noturno')} hint={[action, nightScopeLabels[nightScope], shortcut].filter(Boolean).join(' · ')}
      active={nightMode} onClick={() => { setMenu(undefined); toggle() }}><NightGlyph /></Tool>
    <Tool label={label} expanded={!!menu} onClick={() => menu ? setMenu(undefined) : open()}>
      <ChevronDown aria-hidden="true" />
    </Tool>
    {menu && <Popup at={menu} label={label} trigger={button.current!} focusFirst keepMarkerSelection close={() => setMenu(undefined)}>
      <div className="night-options">
        <MenuItem label={action} icon={<NightGlyph />} shortcut={shortcut} onClick={toggle} />
        <hr />
        <div className="night-scopes" role="group" aria-label={t('Onde aplicar o modo noturno')}>
          <h3>{t('Aplicar a')}</h3>
          {nightScopes.map(scope => <MenuItem key={scope} label={nightScopeLabels[scope]} pressed={nightScope === scope}
            icon={<span className="night-radio" aria-hidden="true" />}
            onClick={() => { if (nightScope !== scope) prefer({ nightScope: scope }) }} />)}
        </div>
        <hr />
        {nightOptions.map(({ key, label, hint }) => <button type="button" key={key}
          className="menu-item" aria-pressed={prefs[key]} aria-label={label} aria-description={hint}
          onClick={() => prefer({ [key]: !prefs[key] })}>
          <span className="night-check">{prefs[key] && <Check aria-hidden="true" />}</span>
          <span>{label}<small>{hint}</small></span>
        </button>)}
      </div>
    </Popup>}
  </div>
}
