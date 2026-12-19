import { t } from '../i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { BookOpen, ChevronDown, Columns2, PanelsTopLeft, X } from 'lucide-react'
import type { TreeItem } from '../shared/api'
import type { TabCountChoice } from './tab-count'
import { tabGroupId, type TabGroupBasis, type TabOrder } from '../shared/tab-order'
import { namesakeLabels } from '../shared/tree'
import { anchorAt, Tool, type Anchor } from './Controls'
import { TabMenu, type TabCloseMode, type TabMedia, type TabSplit } from './TabMenu'
import { splitColor } from './split-color'
import { TabViewport } from './TabViewport'
import { itemPathLabel } from './Library'
import './tab-strip.css'

export type { TabCloseMode } from './TabMenu'

function revealActiveTab(bar: HTMLElement | null) {
  bar?.querySelector('.page-tab.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function TabCount({ count, mode }: { count: number; mode: TabCountChoice }) {
  const previous = useRef(count)
  const [recentChange, setRecentChange] = useState(false)
  useEffect(() => {
    const show = mode === 'temporary' && previous.current !== count
    previous.current = count
    setRecentChange(show)
    if (!show) return
    const timer = window.setTimeout(() => setRecentChange(false), 2000)
    return () => window.clearTimeout(timer)
  }, [count, mode])

  return <span className="tab-count" aria-hidden="true" data-mode={mode}
    data-recent-change={recentChange || undefined}>{count}</span>
}

interface Props {
  media: TabMedia
  split?: TabSplit
  items: TreeItem[]
  ids: string[]
  recentlyClosed: string[]
  readOnlyPageIds?: string[]
  tabGroupBasis: TabGroupBasis
  colorTabGroups: boolean
  tabCountMode: TabCountChoice
  onTabCountMode: (mode: TabCountChoice) => void
  shortcuts?: Record<string, string>
  activeId?: string
  select: (id: string, focusEditor?: boolean) => void
  onCloseTabs: (id: string, mode: TabCloseMode) => void
  onReopen: (id: string) => void
  onReveal: (id: string, focus: 'focusRow' | 'keepEditorFocus') => void
  onRename: (item: TreeItem) => void
  onShowInFolder: (id: string) => void
  onCopyLink: (id: string) => void
  onOrganize: (order: TabOrder) => void
  onToggleTabColors: () => void
}

export function TabStrip({ items, ids, media, split, recentlyClosed, readOnlyPageIds, shortcuts, activeId, select, onCloseTabs, onReopen, onReveal, onRename, onCopyLink,
  onShowInFolder, tabGroupBasis, colorTabGroups, tabCountMode, onTabCountMode, onOrganize, onToggleTabColors }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const protectedNotes = useMemo(() => new Set(readOnlyPageIds), [readOnlyPageIds])
  const menuButton = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<{ id?: string; trigger: HTMLElement; at: Anchor; keyboard: boolean } | null>(null)
  const closingWithKeyboard = useRef<string | null>(null)
  const describePage = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]))
    const labels = namesakeLabels(items)
    return (id: string) => {
      const page = byId.get(id)
      if (page?.kind !== 'page') return []
      const parent = page.parentId && byId.get(page.parentId)
      const folder = parent ? itemPathLabel(parent, byId, labels, ' / ') : ''
      const label = labels.get(id) ?? page.name
      return [{ id, item: page, name: page.name, label, folder, path: folder ? folder + ' / ' + label : label,
        tooltip: itemPathLabel(page, byId, labels, ' › '), group: tabGroupId(page, byId, tabGroupBasis) }]
    }
  }, [items, tabGroupBasis])
  const tabs = useMemo(() => {
    let tone = 0
    return ids.flatMap(describePage).map((tab, index, pages) => {
      if (index && tab.group !== pages[index - 1].group) tone = 1 - tone
      return { ...tab, tone }
    })
  }, [ids, describePage])
  const recent = useMemo(() => recentlyClosed.flatMap(describePage), [recentlyClosed, describePage])
  const countLabel = tabCountMode === 'hidden' ? undefined : tabs.length === 1 ? t('1 aba aberta') : t('{0} abas abertas', tabs.length)

  const previous = useRef({ activeId, count: ids.length })
  useLayoutEffect(() => {
    // Follow activation and reordering, but keep the user's scroll position
    // when they close an inactive tab or open another in the background.
    if (activeId !== previous.current.activeId || ids.length === previous.current.count)
      revealActiveTab(bar.current)
    previous.current = { activeId, count: ids.length }
  }, [activeId, ids])

  function activateTab(id: string) {
    if (id === activeId) revealActiveTab(bar.current)
    select(id, true)
  }

  useEffect(() => {
    if (closingWithKeyboard.current && !ids.includes(closingWithKeyboard.current)) {
      closingWithKeyboard.current = null
      const target =
        bar.current?.querySelector<HTMLButtonElement>('[role="tab"][tabindex="0"]') ??
        menuButton.current
      target?.focus()
    }
  }, [ids])

  useEffect(() => {
    if (menu?.id && !ids.includes(menu.id)) setMenu(null)
  }, [ids, menu])

  function showMenu(trigger: HTMLElement, id?: string, at?: Anchor) {
    trigger.focus({ preventScroll: true })
    setMenu({ trigger, id, at: at ?? anchorAt(trigger), keyboard: !at })
  }

  function navigate(event: KeyboardEvent, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % tabs.length
        break
      case 'ArrowLeft':
        next = (index + tabs.length - 1) % tabs.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = tabs.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    bar.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    select(tabs[next].id)
  }

  return <>
    <TabViewport bar={bar} tabs={tabs} onEmptyMenu={at => showMenu(menuButton.current!, undefined, at)}>
      {tabs.map((tab, index) => {
        const current = tab.id === activeId
        const reading = protectedNotes.has(tab.id)
        const panels = split?.panels.filter(panel => panel.pageId === tab.id) ?? []
        const hidden = !!split?.isolatedPageId && split.isolatedPageId !== tab.id
        const splitTitles = panels.map(panel => hidden ? t('Divisão {0} oculta', panel.id) : t('Divisão {0}', panel.id))
        const description = [reading && t('Somente leitura'), ...splitTitles].filter(Boolean).join(' · ')
        return (
          <div
            key={tab.id}
            role="presentation"
            className={'page-tab' + (current ? ' current' : '')}
            data-group-tone={colorTabGroups ? tab.tone : undefined}
            data-menu-target={menu?.id === tab.id || undefined}
            onContextMenu={(event) => {
              event.preventDefault()
              const trigger = event.currentTarget.querySelector<HTMLButtonElement>('[role="tab"]')!
              showMenu(trigger, tab.id, { x: event.clientX, y: event.clientY })
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
              event.preventDefault()
              showMenu(event.target as HTMLElement, tab.id)
            }}
            onMouseDown={(event) => { if (event.button === 1) event.preventDefault() }}
            onMouseUp={(event) => { if (event.button === 1) event.preventDefault() }}
            onAuxClick={(event) => {
              if (event.button !== 1) return
              event.preventDefault()
              onCloseTabs(tab.id, 'one')
            }}
          >
            <button
              role="tab"
              type="button"
              id={'page-tab-' + tab.id}
              aria-selected={current}
              aria-controls={current ? 'page-tab-panel' : undefined}
              aria-label={tab.name}
              aria-description={description || undefined}
              aria-haspopup="menu"
              tabIndex={current || (!activeId && index === 0) ? 0 : -1}
              title={[reading ? t('{0} · Somente leitura', tab.tooltip) : tab.tooltip, ...splitTitles].join(' · ')}
              onKeyDown={(event) => navigate(event, index)}
              // The first click focuses the editor. The second must not move focus back to the tab.
              onMouseDown={event => { if (event.button === 0 && event.detail === 2) event.preventDefault() }}
              onClick={event => { if (event.detail < 2) activateTab(tab.id) }}
              onDoubleClick={() => onReveal(tab.id, 'keepEditorFocus')}
            >
              {reading && <BookOpen className="tab-reading" aria-hidden="true" />}
              <span className="tab-name">{tab.name}</span>
              {split && panels.length > 0 && (split.glyphs || split.colors) &&
                <span className="tab-splits" aria-hidden="true" data-hidden={hidden || undefined}>
                  {split.glyphs && <Columns2 />}
                  {panels.map(({ id }) => (
                    <span key={id} className="tab-split" data-split-id={id}
                      style={split.colors ? { '--tab-split-color': splitColor(id) } as CSSProperties : undefined}>
                      {split.glyphs && id}
                    </span>
                  ))}
                </span>}
            </button>
            <button
              className="tab-close"
              type="button"
              aria-label={t('Fechar aba {0}', tab.path)}
              tabIndex={current ? 0 : -1}
              title={t('Fechar aba {0}', tab.name)}
              onClick={(event) => {
                closingWithKeyboard.current = event.detail === 0 ? tab.id : null
                onCloseTabs(tab.id, 'one')
              }}
            >
              <X />
            </button>
          </div>
        )
      })}
    </TabViewport>
    <button type="button" className="tool tab-menu-toggle" ref={menuButton}
      aria-label={t('Menu de abas')} aria-haspopup="menu"
      aria-description={countLabel} title={countLabel ? t('Menu de abas · {0}', countLabel) : t('Menu de abas')}
      aria-expanded={!!menu && menu.trigger === menuButton.current}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown') return
        event.preventDefault()
        showMenu(event.currentTarget, activeId ?? tabs[0]?.id)
      }}
      onClick={(event) => {
        if (menu?.trigger === event.currentTarget) setMenu(null)
        else showMenu(event.currentTarget, activeId ?? tabs[0]?.id)
      }}>
      <TabCount count={tabs.length} mode={tabCountMode} />
      <ChevronDown />
    </button>
    {split?.isolatedPageId && <Tool className="tab-show-all" label={t('Mostrar todas as divisões')} onClick={() => split.isolate()}>
      <PanelsTopLeft aria-hidden="true" /><span>{t('Mostrar todas')}</span>
    </Tool>}
    {menu && (!menu.id || ids.includes(menu.id)) && (
      <TabMenu key={menu.id} at={menu.at} trigger={menu.trigger} index={tabs.findIndex(tab => tab.id === menu.id)}
        tabs={tabs} media={media} split={split} activeId={activeId} select={activateTab} recent={recent}
        shortcuts={shortcuts} dismiss={() => setMenu(null)}
        tabGroupBasis={tabGroupBasis} colorTabGroups={colorTabGroups} organize={onOrganize}
        tabCountMode={tabCountMode} setTabCountMode={onTabCountMode} toggleColors={onToggleTabColors}
        closeTabs={(mode) => {
          if (!menu.id) return
          if (menu.keyboard && menu.trigger !== menuButton.current && (mode === 'one' || mode === 'all'))
            closingWithKeyboard.current = menu.id
          onCloseTabs(menu.id, mode)
        }}
        reopen={onReopen} reveal={() => { if (menu.id) onReveal(menu.id, 'focusRow') }}
        rename={menu.id && protectedNotes.has(menu.id) ? undefined : onRename}
        showInFolder={() => { if (menu.id) onShowInFolder(menu.id) }}
        copyLink={() => { if (menu.id) onCopyLink(menu.id) }} />
    )}
  </>
}
