import { t } from '../i18n'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ChevronRight, Circle, CircleDot, Square, SquareCheck,
} from 'lucide-react'
import { formatShortcut, isWorkspaceShortcut, shortcutValue } from '../editor/shortcut-map'
import type { TreeItem } from '../shared/api'
import type { TabGroupBasis, TabOrder } from '../shared/tab-order'
import { Popup, type Anchor } from './Controls'
import { useFloatingRef } from './motion'
import { CurrentPageIcon, LibraryIcon } from './LibraryIcon'
import { tabCountOptions, type TabCountChoice } from './tab-count'
import { actionTargets, runMediaAction, useOpenItems, type Sources } from './open-media-actions'
import { splitDirections } from './SplitHeader'
import { canIsolate, type SplitDirection } from './split-layout'

export type TabCloseMode = 'one' | 'others' | 'left' | 'right' | 'all'
export type TabMedia = Pick<Sources, 'sessions'> & { open(pageId: string): void; ocr?(note: TreeItem): void }
export interface TabSplit {
  open(pageId: string, direction: SplitDirection): void
  isolatedPageId?: string
  isolate(pageId?: string): void
  closeNote(pageId: string): void
  closeAll(): void
  panels: { id: number; pageId: string }[]
  limit: boolean
  colors: boolean
  glyphs: boolean
}

const titles = {
  open: t('Abas abertas'),
  media: t('Mídias desta aba'),
  split: t('Dividir aba'),
  history: t('Abas fechadas recentemente'),
  organize: t('Organizar abas'),
  count: t('Mostrar quantidade de abas'),
}
type Submenu = keyof typeof titles
const panelWidth = 324
const edge = 6

const orderCommands: { order: TabOrder; label: string }[] = [
  { order: 'parent', label: t('Agrupar por caderno imediato') },
  { order: 'root', label: t('Agrupar por caderno principal') },
  { order: 'name', label: t('Ordenar por nome (A–Z)') },
]

interface Props {
  media: TabMedia
  split?: TabSplit
  at: Anchor
  trigger: HTMLElement
  index: number
  tabs: { id: string; item: TreeItem; label: string; folder: string; path: string }[]
  activeId?: string
  select: (id: string) => void
  shortcuts?: Record<string, string>
  recent: { id: string; path: string }[]
  dismiss: () => void
  closeTabs: (mode: TabCloseMode) => void
  reopen: (id: string) => void
  reveal: () => void
  rename?: (item: TreeItem) => void
  showInFolder: () => void
  copyLink: () => void
  tabGroupBasis: TabGroupBasis
  colorTabGroups: boolean
  tabCountMode: TabCountChoice
  setTabCountMode: (mode: TabCountChoice) => void
  organize: (order: TabOrder) => void
  toggleColors: () => void
}

function focusPanel(panel: HTMLElement) {
  const initial = panel.querySelector<HTMLButtonElement>('[aria-current="page"], [role="menuitemradio"][aria-checked="true"]') ??
    panel.querySelector<HTMLButtonElement>('button:not(:disabled)')
  initial?.focus({ preventScroll: true })
  initial?.scrollIntoView({ block: 'center' })
}

export function TabMenu({ at, trigger, index, tabs, media, split, activeId, select, recent, shortcuts, dismiss, closeTabs, reopen,
  reveal, rename, showInFolder, copyLink, tabGroupBasis, colorTabGroups, tabCountMode, setTabCountMode, organize, toggleColors }: Props) {
  const [submenu, setSubmenu] = useState<Submenu | null>(null)
  const main = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const attachPanel = useFloatingRef(panel)
  const panelId = useId()
  const timer = useRef<number | undefined>(undefined)
  const count = tabs.length
  const all = useOpenItems({ sessions: media.sessions, ids: tabs.map(tab => tab.id) })
  const page = tabs[index]
  const inTab = all.filter(item => item.pageId === page?.id)
  const active = index >= 0 && tabs[index].id === activeId
  const closeKey = shortcutValue('closeTab', shortcuts)
  const reopenKey = shortcutValue('reopenTab', shortcuts)
  const actions: { mode: TabCloseMode; label: string; enabled: boolean }[] = [
    { mode: 'one', label: t('Fechar aba'), enabled: true },
    { mode: 'others', label: t('Fechar outras abas'), enabled: count > 1 },
    { mode: 'left', label: t('Fechar abas à esquerda'), enabled: index > 0 },
    { mode: 'right', label: t('Fechar abas à direita'), enabled: index < count - 1 },
    { mode: 'all', label: t('Fechar todas as abas'), enabled: true },
  ]

  function cancelHover() {
    window.clearTimeout(timer.current)
  }

  useLayoutEffect(() => {
    // Near the edge Popup will shift the main menu left to fit the window.
    const menu = main.current!
    const box = menu.parentElement!.getBoundingClientRect()
    const x = Math.min(box.left, innerWidth - box.width - edge)
    const right = innerWidth - x - box.width
    menu.dataset.side = right < panelWidth + edge && x > right ? 'left' : 'right'
    return cancelHover
  }, [at])

  useLayoutEffect(() => {
    window.addEventListener('resize', dismiss)
    return () => window.removeEventListener('resize', dismiss)
  }, [dismiss])

  function opener() {
    return main.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
  }

  useLayoutEffect(() => {
    const button = opener()
    const menu = panel.current
    if (!menu || !button) return
    const parent = main.current!.parentElement!.getBoundingClientRect()
    const left = main.current!.dataset.side === 'left'
    menu.dataset.side = left ? 'left' : 'right'
    const width = Math.min(panelWidth, (left ? parent.left : innerWidth - parent.right) - edge)
    menu.style.width = width + 'px'
    menu.style.left = (left ? parent.left - width : parent.right) + 'px'
    menu.style.top = Math.max(edge, Math.min(button.getBoundingClientRect().top - edge,
      innerHeight - menu.offsetHeight - edge)) + 'px'
    focusPanel(menu)
  }, [submenu])

  function show(next: Submenu | null) {
    cancelHover()
    if (!next) opener()?.focus({ preventScroll: true })
    if (next && next === submenu && panel.current) focusPanel(panel.current)
    setSubmenu(next)
  }

  function submenuButton(key: Submenu, disabled = false) {
    const expanded = submenu === key
    return <button type="button" role="menuitem" className="menu-item" disabled={disabled}
      title={key === 'split' && disabled ? t('Limite de divisões atingido') : undefined}
      data-submenu={key} aria-label={titles[key]} aria-haspopup="menu" aria-expanded={expanded}
      aria-controls={expanded ? panelId : undefined} onClick={() => show(key)}>
      {titles[key]}{key === 'open' && <span className="tab-menu-count">{count}</span>}
      {key === 'media' && <span className="tab-menu-count">{inTab.length}</span>}
      <ChevronRight className="tab-menu-next" />
    </button>
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    cancelHover()
    if (isWorkspaceShortcut(event.nativeEvent, shortcuts)) {
      dismiss()
      return
    }
    const left = main.current!.dataset.side === 'left'
    if (submenu && (event.key === 'ArrowLeft' || event.key === 'Escape' || (left && event.key === 'ArrowRight'))) {
      show(null)
    } else if ((event.key === 'ArrowRight' || (left && event.key === 'ArrowLeft')) && event.target instanceof HTMLButtonElement &&
        event.target.getAttribute('aria-haspopup') === 'menu') {
      event.target.click()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      trigger.focus({ preventScroll: true })
      dismiss()
      if (event.key === 'Tab') return
    } else if (['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      const current = items.findIndex(item => item === document.activeElement)
      const offset = event.key === 'ArrowDown' ? 1 : -1
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
        (current + offset + items.length) % items.length
      items[next]?.focus()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  function choose(action: () => void) {
    dismiss()
    action()
  }

  return (
    <Popup at={at} trigger={trigger} close={dismiss} label={t('Menu de abas')} focusFirst>
      <div role="menu" aria-label={t('Menu de abas')} className="tab-menu" ref={main} onKeyDown={navigate}
        onMouseLeave={cancelHover}
        onMouseOver={event => {
          const button = (event.target as Element).closest<HTMLButtonElement>('button:not(:disabled)')
          const next = (button?.dataset.submenu as Submenu | undefined) ?? null
          cancelHover()
          // Give the pointer time to cross adjacent rows on its way to the side panel.
          if (next !== submenu) timer.current = window.setTimeout(() => show(next), submenu ? 280 : 140)
        }}>
        {submenuButton('open', !count)}
        {page && submenuButton('media')}
        {page && media.ocr && <button type="button" role="menuitem" className="menu-item"
          onClick={() => choose(() => media.ocr?.(page.item))}>{t('OCR da nota…')}</button>}
        {split && <>
          <hr />
          {page && submenuButton('split', split.limit)}
          {page && split.isolatedPageId !== page.id && canIsolate(split.panels, page.id) &&
            <button type="button" role="menuitem" className="menu-item"
              onClick={() => choose(() => split.isolate(page.id))}>{t('Isolar divisões desta nota')}</button>}
          {split.isolatedPageId &&
            <button type="button" role="menuitem" className="menu-item"
              onClick={() => choose(() => split.isolate())}>{t('Mostrar todas as divisões')}</button>}
          {page && split.panels.some(pane => pane.pageId === page.id) &&
            <button type="button" role="menuitem" className="menu-item"
              onClick={() => choose(() => split.closeNote(page.id))}>{t('Fechar divisões desta nota')}</button>}
          <button type="button" role="menuitem" className="menu-item" disabled={!split.panels.length}
            onClick={() => choose(split.closeAll)}>{t('Fechar todas as divisões')}</button>
        </>}
        {page && <>
          <hr />
          {actions.map(({ mode, label, enabled }) => (
            <button key={mode} type="button" role="menuitem" className="menu-item" disabled={!enabled}
              aria-label={label} aria-keyshortcuts={mode === 'one' && active && closeKey ? closeKey.replace(/^Ctrl/i, 'Control') : undefined}
              onClick={() => choose(() => closeTabs(mode))}>
              {label}{mode === 'one' && active && closeKey && <kbd>{formatShortcut(closeKey)}</kbd>}
            </button>
          ))}
        </>}
        <hr />
        <button type="button" role="menuitem" className="menu-item" disabled={!recent.length}
          aria-label={t('Reabrir última aba fechada')} aria-keyshortcuts={reopenKey.replace(/^Ctrl/i, 'Control') || undefined}
          onClick={() => choose(() => reopen(recent[0].id))}>
          {t('Reabrir última aba fechada')}{reopenKey && <kbd>{formatShortcut(reopenKey)}</kbd>}
        </button>
        {submenuButton('history', !recent.length)}
        <hr />
        {submenuButton('organize')}
        {submenuButton('count')}
        {page && <>
          <hr />
          <button type="button" role="menuitem" className="menu-item" disabled={!rename}
            onClick={() => choose(() => rename?.(page.item))}>{t('Renomear')}</button>
          <button type="button" role="menuitem" className="menu-item"
            onClick={() => choose(reveal)}>{t('Mostrar nota na árvore')}</button>
          <button type="button" role="menuitem" className="menu-item"
            onClick={() => choose(showInFolder)}>{t('Mostrar na pasta')}</button>
          <button type="button" role="menuitem" className="menu-item"
            onClick={() => choose(copyLink)}>{t('Copiar link da nota')}</button>
        </>}
      </div>
      {submenu && <div key={submenu} className="popup tab-submenu" role="menu" id={panelId} aria-label={titles[submenu]}
        ref={attachPanel} onKeyDown={navigate}>
        <h3>{titles[submenu]}</h3>
        {submenu === 'split' && split && page && splitDirections.map(({ direction, label, Icon }) => (
          <button key={direction} type="button" role="menuitem" className="menu-item" disabled={split.limit}
            onClick={() => choose(() => split.open(page.id, direction))}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
        {submenu === 'media' && page && <>
          <button type="button" role="menuitem" className="menu-item" aria-label={t('Ver mídias desta aba…')}
            title={page.path} onClick={() => choose(() => media.open(page.id))}>
            {t('Ver mídias desta aba…')}<span className="tab-menu-count">{inTab.length}</span>
          </button>
          <hr />
          {(['Pausar', 'Retomar', 'Fechar'] as const).map(command => {
            const targets = actionTargets(command, inTab, all)
            const label = t(command + ' todas')
            const warn = command === 'Fechar' && inTab.some(item => item.kind === 'site')
            return <button key={command} type="button" role="menuitem" className="menu-item" disabled={!targets.length}
              aria-label={label} aria-description={String(targets.length)} onClick={() => choose(() => runMediaAction(command, targets))}>
              <span>{label}{warn && <small>{t('Sites podem perder dados de formulários.')}</small>}</span>
              <span className="tab-menu-count">{targets.length}</span>
            </button>
          })}
        </>}
        {submenu === 'count' && tabCountOptions.map(({ value, label, hint }) => (
          <button key={value} type="button" role="menuitemradio" className="menu-item"
            aria-checked={tabCountMode === value} aria-label={label} aria-description={hint}
            onClick={() => choose(() => setTabCountMode(value))}>
            {tabCountMode === value ? <CircleDot aria-hidden="true" /> : <Circle aria-hidden="true" />}
            <span>{label}{hint && <small>{hint}</small>}</span>
          </button>
        ))}
        {submenu === 'open' && <div className="open-tabs">
          {tabs.map(({ id, item, path, label, folder }) => (
            <button key={id} type="button" role="menuitem" className="menu-item" aria-label={path}
              title={path} aria-current={id === activeId ? 'page' : undefined} onClick={() => choose(() => select(id))}>
              <LibraryIcon item={item} />
              <span className="recent-caption"><span>{label}</span><small>{folder || t('Raiz da biblioteca')}</small></span>
              {id === activeId && <CurrentPageIcon />}
            </button>
          ))}
        </div>}
        {submenu === 'history' && recent.map(page => (
          <button key={page.id} type="button" role="menuitem" className="menu-item recent-tab"
            title={page.path} onClick={() => choose(() => reopen(page.id))}>{page.path}</button>
        ))}
        {submenu === 'organize' && <>
          {orderCommands.map(({ order, label }) => (
            <button key={order} type="button" role="menuitem" className="menu-item" disabled={count < 2}
              onClick={() => choose(() => organize(order))}>{label}</button>
          ))}
          <hr />
          <button type="button" role="menuitemcheckbox" className="menu-item tab-color-option"
            aria-checked={colorTabGroups} aria-label={t('Colorir grupos de abas')} aria-describedby="tab-color-basis"
            onClick={toggleColors}>
            {colorTabGroups ? <SquareCheck aria-hidden="true" /> : <Square aria-hidden="true" />}
            <span>{t('Colorir grupos de abas')}<small id="tab-color-basis">
              {tabGroupBasis === 'root' ? t('Por caderno principal') : t('Por caderno imediato')}
            </small></span>
          </button>
        </>}
      </div>}
    </Popup>
  )
}
