import { t } from '../i18n'
import { surfaceRef } from './motion'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FilePlus2,
  FolderPlus,
  History,
  LibraryBig,
  LayoutTemplate,
  PanelLeftClose,
  PanelsTopLeft,
  Star,
  Trash2,
} from 'lucide-react'
import type { Preferences, SiblingDirection, TreeItem } from '../shared/api'
import { isWorkspaceShortcut, keyboardAction, shortcutLabel, shortcutValue, type ShortcutId } from '../editor/shortcut-map'
import { nameInPath, namesakeLabels, notebookDepthLimitMessage, selectionRoots, siblingStepOrders, validateMoveMany } from '../shared/tree'
import { MenuItem, Popup, Tool, anchorAt, type Anchor } from './Controls'
import type { SiblingSortTarget } from './SiblingSortDialog'
import { CurrentPageIcon, LibraryIcon } from './LibraryIcon'
import { describeItemCounts, describeTrashItems } from './library-action-summary'
import { useTreeDrag, type DragPhase } from './tree-drag'
import { listenToTreeWheel, treeScrollPorts } from './tree-scroll'
import type { sidebarPanels } from '../plugins/sidebar'
import './tree-selection.css'
import './recent-items.css'

export type TreeAction = 'click' | 'keyboard' | 'toggle' | 'newTab'

export function siblings(items: TreeItem[], parentId: string | null) {
  return items.filter((i) => i.parentId === parentId).sort((a, b) => a.position - b.position)
}
export function describeItems(items: TreeItem[]) {
  const notebookCount = items.filter((item) => item.kind === 'notebook').length
  return describeItemCounts({ notebookCount, pageCount: items.length - notebookCount })
}
export function trail(items: TreeItem[], id: string | null) {
  const path: TreeItem[] = []
  for (
    let node = items.find((i) => i.id === id);
    node;
    node = items.find((i) => i.id === node!.parentId)
  )
    path.unshift(node)
  return path
}
export function itemPathLabel(item: TreeItem, byId: Map<string, TreeItem>, labels: Map<string, string>, separator: string) {
  const path: string[] = []
  for (let node: TreeItem | undefined = item; node; node = node.parentId ? byId.get(node.parentId) : undefined) {
    path.unshift(labels.get(node.id) ?? node.name)
  }
  return path.join(separator)
}
export function notebookPath(items: TreeItem[], path: TreeItem[], separator = ' / ') {
  if (!path.length) return t('Raiz da biblioteca')
  return path
    .map((node) => {
      const namesakes = items.filter(
        (other) =>
          other.parentId === node.parentId && other.kind === 'notebook' && other.name === node.name,
      )
      return nameInPath(node, namesakes)
    })
    .join(separator)
}
export type DropMode = 'above' | 'below' | 'inside'
type Drop = {
  target?: TreeItem
  mode: DropMode
  parent: string | null
  index: number
  reason: string | null
  depth: number
}

const visibleBranchRows = 8

type Props = {
  items: TreeItem[]
  prefs: Preferences
  pageId?: string
  selected: string[]
  select: (item: TreeItem, action: TreeAction) => void
  openBackground: (id: string) => void
  selectRange: (ids: string[]) => void
  expand: (id: string, open: boolean) => void
  expandAll: (expandedIds: string[], leafPagesCollapsed: boolean) => void
  sort: (target: SiblingSortTarget) => void
  step: (direction: SiblingDirection) => void
  collapse: () => void
  panels: ReturnType<typeof sidebarPanels>
  openTrash: () => void
  trashItemCount: number
  openRecent: (item: TreeItem, newTab: boolean) => void
  onRestoreLastSession: () => void
  canRestoreLastSession: boolean
  recentContext: (item: TreeItem, at: Anchor) => void
  favoritesPanel: React.ReactNode
  libraryName: string
  librarySwitcher: React.ReactNode
  toggleFavorites: () => void
  favoritesContext: (at: Anchor) => void
  dropOnFavorites: (ids: string[]) => void
  setRecentOptions: (patch: Pick<Preferences, 'showRecentItemPaths'>) => void
  add: (kind: TreeItem['kind']) => void
  templates: () => void
  canAddNotebook: boolean
  creationLocation: string
  nameField: { id: string; field: React.ReactNode } | null
  context: (item: TreeItem, at: Anchor) => void
  rename: (item: TreeItem) => void
  move: (ids: string[], parent: string | null, index: number, mode: DropMode) => void
}

function RecentItems({
  items, labels, prefs, openRecent, setRecentOptions, recentContext, onRestoreLastSession, canRestoreLastSession,
}: Pick<Props, 'items' | 'prefs' | 'openRecent' | 'setRecentOptions' | 'recentContext' | 'onRestoreLastSession' | 'canRestoreLastSession'>
  & { labels: Map<string, string> }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const popupId = useId()
  const [menu, setMenu] = useState<{ mode: 'list' | 'options'; at: Anchor } | null>(null)
  const entries = useMemo(() => {
    if (menu?.mode !== 'list') return []
    const byId = new Map(items.map(item => [item.id, item]))
    return prefs.recentItemIds.flatMap(id => {
      const item = byId.get(id)
      if (item?.kind !== 'page') return []
      const parent = item.parentId && byId.get(item.parentId)
      return [{ item, label: labels.get(id) ?? item.name, path: itemPathLabel(item, byId, labels, ' / '),
        parentPath: parent ? itemPathLabel(parent, byId, labels, ' / ') : t('Raiz da biblioteca') }]
    })
  }, [items, labels, prefs.recentItemIds, menu?.mode])

  function show(mode: 'list' | 'options', at = anchorAt(trigger.current!)) {
    trigger.current?.focus({ preventScroll: true })
    setMenu({ mode, at })
  }
  return <>
    <button ref={trigger} type="button" className={'tool' + (menu ? ' active' : '')}
      aria-label={t('Recentes')} title={t('Recentes · botão direito para opções')} aria-expanded={!!menu} aria-keyshortcuts="Shift+F10"
      aria-controls={menu ? popupId : undefined}
      onClick={() => menu?.mode === 'list' ? setMenu(null) : show('list')}
      onContextMenu={event => {
        event.preventDefault()
        show('options', { x: event.clientX, y: event.clientY })
      }}
      onKeyDown={event => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        event.preventDefault()
        show('options')
      }}>
      <History aria-hidden="true" />
    </button>
    {menu && <Popup key={menu.mode} id={popupId} at={menu.at} trigger={trigger.current ?? undefined}
      close={() => setMenu(null)} focusFirst label={menu.mode === 'list' ? t('Notas recentes') : t('Opções de Recentes')}>
      {menu.mode === 'options' ?
        <label className="recent-path-option">
          <input type="checkbox" checked={prefs.showRecentItemPaths}
            onChange={event => setRecentOptions({ showRecentItemPaths: event.target.checked })} />
          {t('Mostrar caminho na lista')}</label> :
        <div className="recent-items">
          <h3>{t('Notas recentes')}</h3>
          {!entries.length && <p className="recent-empty" role="status">{t('Nenhuma nota recente.')}</p>}
          <ul>
            {entries.map(({ item, label, path, parentPath }) => <li key={item.id}>
              <button type="button" className="menu-item" aria-label={item.name} title={path}
                aria-description={path}
                onContextMenu={event => {
                  event.preventDefault()
                  setMenu(null)
                  recentContext(item, { x: event.clientX, y: event.clientY })
                }}
                onKeyDown={event => {
                  if (keyboardAction(event.nativeEvent, prefs.shortcuts, 'library') === 'treeNewTab') {
                    event.preventDefault()
                    setMenu(null)
                    openRecent(item, true)
                    return
                  }
                  // Native button activation would otherwise treat a former
                  // Ctrl+Enter binding as a Ctrl+click.
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) &&
                      !isWorkspaceShortcut(event.nativeEvent, prefs.shortcuts)) {
                    event.preventDefault()
                    return
                  }
                  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                  event.preventDefault()
                  setMenu(null)
                  recentContext(item, anchorAt(event.currentTarget))
                }}
                onClick={event => {
                  setMenu(null)
                  openRecent(item, event.ctrlKey || event.metaKey)
                }}>
                <LibraryIcon item={item} />
                <span className="recent-caption"><span>{label}</span>
                  {prefs.showRecentItemPaths && <small>{parentPath}</small>}
                </span>
              </button>
            </li>)}
          </ul>
          {!prefs.restoreTabsOnStartup && <>
            <hr />
            <MenuItem label={t('Abrir notas da última sessão')} icon={<PanelsTopLeft aria-hidden="true" />}
              disabled={!canRestoreLastSession}
              onClick={() => {
                setMenu(null)
                onRestoreLastSession()
              }} />
          </>}
        </div>}
    </Popup>}
  </>
}

export function Library({
  items,
  prefs,
  pageId,
  selected,
  select,
  openBackground,
  selectRange,
  expand,
  expandAll,
  sort,
  step,
  collapse,
  openTrash,
  trashItemCount,
  panels,
  openRecent,
  onRestoreLastSession,
  canRestoreLastSession,
  recentContext,
  favoritesPanel,
  libraryName,
  librarySwitcher,
  toggleFavorites,
  favoritesContext,
  dropOnFavorites,
  setRecentOptions,
  add,
  templates,
  canAddNotebook,
  creationLocation,
  nameField,
  context,
  rename,
  move,
}: Props) {
  const trashLabel = t('Lixeira') + ' · ' + describeTrashItems(trashItemCount)
  const ariaKey = (name: ShortcutId) =>
    shortcutValue(name, prefs.shortcuts).replace(/^Ctrl\+/, 'Control+')
      .replace(/\+[a-z]$/, letter => letter.toUpperCase())
  const rowShortcuts = [ariaKey('treeRename'), ariaKey('treeToggle'), 'Shift+F10'].filter(Boolean).join(' ')
  const noteShortcuts = [rowShortcuts, ariaKey('treeNewTab')].filter(Boolean).join(' ')
  const toggleKey = shortcutLabel('treeToggle', prefs.shortcuts)
  const allKey = shortcutLabel('treeSelectAll', prefs.shortcuts)
  const newTabKey = shortcutLabel('treeNewTab', prefs.shortcuts)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const selectionAnchor = useRef<string | null>(null)
  const selectedIds = useMemo(() => new Set(selected), [selected])
  const labels = useMemo(() => namesakeLabels(items), [items])
  const multiple = selectedIds.size > 1
  const stepEnabled = useMemo(() => ({
    up: siblingStepOrders(items, selected, 'up').length > 0,
    down: siblingStepOrders(items, selected, 'down').length > 0,
  }), [items, selected])
  const [drop, setDrop] = useState<Drop | null>(null)
  const childrenByParent = useMemo(() => {
    const groups = new Map<string | null, TreeItem[]>()
    for (const item of items) {
      const children = groups.get(item.parentId) ?? []
      children.push(item)
      groups.set(item.parentId, children)
    }
    for (const children of groups.values()) children.sort((a, b) => a.position - b.position)
    return groups
  }, [items])
  const list = useRef<HTMLDivElement>(null)
  const pendingDrop = useRef<((groups: typeof childrenByParent) => void) | null>(null)
  useLayoutEffect(() => {
    pendingDrop.current?.(childrenByParent)
    pendingDrop.current = null
  }, [childrenByParent])
  const hover = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const favoritesTarget = useRef<Element | null>(null)
  const openNotebooks = useMemo(() => {
    const expanded = new Set(prefs.expanded)
    const collapsed = new Set(prefs.collapsedNotebooks)
    const open = new Set<string>()
    for (const [id, children] of childrenByParent) {
      if (id === null || collapsed.has(id)) continue
      const openByDefault = !prefs.leafPagesCollapsed && children.every((child) => child.kind === 'page')
      if (expanded.has(id) || openByDefault) open.add(id)
    }
    return open
  }, [childrenByParent, prefs.expanded, prefs.collapsedNotebooks, prefs.leafPagesCollapsed])
  const notebookParents = Array.from(childrenByParent.keys()).filter((id) => id !== null)
  const allOpen = notebookParents.length > 0 && notebookParents.length === openNotebooks.size
  const allLabel = allOpen ? t('Recolher tudo') : t('Expandir tudo')
  const focusPath = trail(items, focusedId ?? selected.at(-1) ?? pageId ?? null)
  const tabStop =
    focusPath.find((item) => item.kind === 'notebook' && !openNotebooks.has(item.id))?.id ??
    focusPath.at(-1)?.id ??
    childrenByParent.get(null)?.[0]?.id
  const lastSelected = items.find((i) => i.id === selected.at(-1))
  const sortTarget = useMemo<SiblingSortTarget>(() => {
    const parentId = lastSelected?.parentId ?? null
    const path = trail(items, parentId)
    const group = childrenByParent.get(parentId) ?? []
    return {
      parentId,
      path: notebookPath(items, path, ' › '),
      level: path.length + 1,
      kind: lastSelected?.kind ?? 'notebook',
      siblings: group,
    }
  }, [items, lastSelected, childrenByParent])
  const sortKind = sortTarget.kind === 'page' ? t('notas') : t('cadernos')
  const sortLocation = sortTarget.parentId === null ? t('na raiz da biblioteca') : t('em {0}', sortTarget.path)
  const sortLabel = t('Ordenar {0} do nível {1} {2}', sortKind, sortTarget.level, sortLocation)
  function clearSelection() {
    selectionAnchor.current = null
    selectRange([])
  }
  function visibleRows() {
    return Array.from(list.current!.querySelectorAll<HTMLElement>('[role=treeitem]'))
  }
  function focusRow(row?: HTMLElement) {
    if (!row) return
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function extendSelection(id: string, fromId = id) {
    const rows = visibleRows()
    const ids = rows.map((row) => row.dataset.id!)
    const end = ids.indexOf(id)
    if (end < 0) return
    // A tab change, a collapsed branch or a deletion can invalidate the prior anchor.
    const anchor = [selectionAnchor.current, selected.at(-1)].find(
      (candidate) => candidate && selectedIds.has(candidate) && ids.includes(candidate),
    )
    const start = ids.indexOf(anchor ?? fromId)
    if (start < 0) return
    selectionAnchor.current = ids[start]
    // A range from note to note should never select whole subtrees for an action.
    const notesOnly = rows[start].dataset.kind === 'page' && rows[end].dataset.kind === 'page'
    const range = rows.slice(Math.min(start, end), Math.max(start, end) + 1)
      .filter(row => !notesOnly || row.dataset.kind === 'page')
      .map(row => row.dataset.id!)
    selectRange(start > end ? range.reverse() : range)
  }
  function selectSiblingNotes() {
    const notes = new Map(items.filter(item => item.kind === 'page' && selectedIds.has(item.id))
      .map(item => [item.id, item]))
    const id = focusedId && notes.has(focusedId) ? focusedId : selected.findLast(id => notes.has(id))
    const source = id && notes.get(id)
    if (!source) return
    const others = (childrenByParent.get(source.parentId) ?? [])
      .filter(item => item.kind === 'page' && item.id !== source.id)
    selectionAnchor.current = source.id
    selectRange([...others.map(item => item.id), source.id])
  }
  function activate(item: TreeItem, extend: boolean, control: boolean, source: 'click' | 'keyboard') {
    if (extend && !control) {
      extendSelection(item.id)
      return
    }
    selectionAnchor.current = item.id
    select(item, control ? 'toggle' : source)
  }
  function showContext(item: TreeItem, at: Anchor) {
    if (!selectedIds.has(item.id)) selectionAnchor.current = item.id
    context(item, at)
  }
  function clearHover() {
    if (hover.current) clearTimeout(hover.current.timer)
    hover.current = null
  }
  const { dragging, isDragging, start, events, onScroll } = useTreeDrag(updateDrag, clearDrag)
  useEffect(() => {
    const unlisten = listenToTreeWheel(list.current!, isDragging)
    return () => {
      unlisten()
      clearHover()
    }
  }, [])

  function dropZone(hit: Element, y: number): Pick<Drop, 'target' | 'mode'> {
    // At a rounded corner Chromium can hit the node behind its row.
    const row = hit.matches('.tree-node') ? hit.firstElementChild : hit.closest('.tree-row')
    const id = row?.getAttribute('data-id')
    const target = id ? items.find(node => node.id === id) : undefined
    if (!row || !target) return { mode: 'inside' }

    const box = row.getBoundingClientRect()
    const ratio = (y - box.top) / box.height
    if (target.kind === 'page') return { target, mode: ratio < 0.5 ? 'above' : 'below' }
    if (ratio <= 0.24) return { target, mode: 'above' }
    if (ratio < 0.76) return { target, mode: 'inside' }
    if (!openNotebooks.has(target.id)) return { target, mode: 'below' }

    // An open header shares its lower edge with the first child. If the
    // start is scrolled away or clipped by an ancestor, keep the header.
    const group = row.nextElementSibling
    if (group?.scrollTop === 0 && group.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom + 1))) {
      return { target: childrenByParent.get(target.id)![0], mode: 'above' }
    }
    return { target, mode: 'inside' }
  }
  function destination(hit: Element, y: number, ids: string[]): Drop {
    const { target: item, mode } = dropZone(hit, y)
    const dest = mode === 'inside' ? (item?.id ?? null) : item!.parentId
    const children = (childrenByParent.get(dest) ?? []).filter((i) => !ids.includes(i.id))
    const index =
      mode === 'inside'
        ? children.length
        : children.findIndex((i) => i.id === item!.id) + Number(mode === 'below')
    const reason =
      item && ids.includes(item.id) ? t('Escolha outro item.') : validateMoveMany(items, ids, dest)
    return {
      target: item,
      mode,
      parent: dest,
      index,
      reason,
      depth: trail(items, dest).length,
    }
  }
  function preview(next: Drop | null, allowExpand = true) {
    if (!next) {
      setDrop(null)
      clearHover()
      return
    }
    setDrop(previous => previous && previous.target === next.target && previous.mode === next.mode &&
      previous.reason === next.reason && previous.index === next.index ? previous : next)
    const { target: item, mode, reason } = next
    const pending =
      allowExpand && mode === 'inside' && !reason && item && childrenByParent.has(item.id) && !openNotebooks.has(item.id)
        ? item.id
        : undefined
    if (hover.current?.id !== pending) {
      clearHover()
      if (pending) hover.current = { id: pending, timer: setTimeout(() => expand(pending, true), 600) }
    }
  }
  function leaveFavorites() {
    favoritesTarget.current?.dispatchEvent(new DragEvent('dragleave', { bubbles: true }))
    favoritesTarget.current = null
  }
  function clearDrag() {
    leaveFavorites()
    preview(null)
  }
  function dropItems(hit: Element, ids: string[], { parent, index, mode }: Drop) {
    // Removing an offscreen source above the first visible row can trigger
    // Chromium's scroll anchoring. Restore only if this exact move commits.
    const roots = selectionRoots(items, ids)
    const atDestination = (rows?: TreeItem[]) => roots.every((row, i) => rows?.[index + i]?.id === row.id)
    if (atDestination(childrenByParent.get(parent))) return
    const ports = treeScrollPorts(list.current!, hit).map(port => ({ port, top: port.scrollTop }))
    pendingDrop.current = groups => {
      if (!atDestination(groups.get(parent))) return
      for (const { port, top } of ports) if (port.isConnected) port.scrollTop = top
    }
    move(ids, parent, index, mode)
  }
  function updateDrag(hit: Element | null, { x, y }: { x: number; y: number }, ids: string[], phase: DragPhase) {
    const tree = list.current!
    const release = phase === 'release'
    if (hit && tree.contains(hit)) {
      leaveFavorites()
      const next = destination(hit, y, ids)
      if (release) {
        if (!next.reason) dropItems(hit, ids, next)
        return
      }
      preview(next, phase === 'hover')
      return
    }
    preview(null)
    // Favorites also accepts native drags between its own rows. Reuse its
    // existing drop zones and payload, confined to this sidebar.
    if (!hit || !tree.closest('.library')?.contains(hit)) return leaveFavorites()
    const favorites = hit.closest('.favorites-tree')
    if (favorites) {
      favoritesTarget.current = favorites
      const dataTransfer = new DataTransfer()
      dataTransfer.setData('application/x-folio-items', JSON.stringify(ids))
      hit.dispatchEvent(new DragEvent(release ? 'drop' : 'dragover', {
        dataTransfer, clientX: x, clientY: y, bubbles: true, cancelable: true,
      }))
    } else {
      leaveFavorites()
      if (release && hit.closest('.favorites-toggle')) dropOnFavorites(ids)
    }
  }
  function render(parentId: string | null, depth: number): React.ReactNode {
    return (childrenByParent.get(parentId) ?? []).map((item, i) => {
      const notebook = item.kind === 'notebook'
      const children = childrenByParent.get(item.id)
      const longBranch = (children?.length ?? 0) > visibleBranchRows
      const open = openNotebooks.has(item.id)
      const selectedHere = selectedIds.has(item.id)
      const inGroup = multiple && selectedHere
      const naming = nameField?.id === item.id
      const label = labels.get(item.id)
      const marker = dragging && drop?.target?.id === item.id ? (drop.reason ? 'invalid' : drop.mode) : ''
      const book = depth === 0 && prefs.treeIconStyle === 'classic'
      return (
        <div key={item.id} role="none" className="tree-node"
          style={{ '--tree-indent': `${10 + depth * 15}px` } as CSSProperties}>
          <div
            role="treeitem"
            data-id={item.id}
            data-kind={item.kind}
            aria-label={item.name}
            aria-description={label}
            aria-selected={selectedHere}
            aria-current={item.id === pageId ? 'page' : undefined}
            aria-owns={open ? 'tree-group-' + item.id : undefined}
            aria-level={depth + 1}
            aria-expanded={children ? open : undefined}
            aria-keyshortcuts={notebook ? rowShortcuts : noteShortcuts}
            tabIndex={tabStop === item.id ? 0 : -1}
            onFocus={() => setFocusedId(item.id)}
            className={'tree-row ' + (inGroup ? 'group-selected ' : '') + (marker || '')}
            onPointerDown={naming ? undefined : (e) => {
              const ids = selectedHere ? selected : [item.id]
              start(e, ids, ids.length === 1 ? label ?? item.name : t('{0} itens', ids.length))
            }}
            onContextMenu={(e) => {
              if (e.target instanceof HTMLInputElement) return
              e.preventDefault()
              showContext(item, { x: e.clientX, y: e.clientY })
            }}
            onMouseDown={(e) => {
              // Keep focus in the editor and suppress autoscroll on middle click.
              if (e.button === 1 && !notebook && !naming) e.preventDefault()
            }}
            onMouseUp={(e) => {
              // On Linux, canceling auxclick alone still pastes the primary selection in the editor.
              if (e.button === 1 && !naming) e.preventDefault()
            }}
            onAuxClick={(e) => {
              if (e.button !== 1 || notebook || naming) return
              e.preventDefault()
              openBackground(item.id)
            }}
            onClick={(e) => {
              if (e.target instanceof HTMLInputElement) return
              // A click doesn't always give the row keyboard focus. Set it
              // before opening the item, which may resume editing the note.
              e.currentTarget.focus({ preventScroll: true })
              activate(item, e.shiftKey, e.ctrlKey || e.metaKey, 'click')
            }}
            onKeyDown={(e) => {
              if (e.target instanceof HTMLInputElement) return
              const action = keyboardAction(e.nativeEvent, prefs.shortcuts, 'library')
              if (action === 'treeRename') {
                e.preventDefault()
                e.stopPropagation()
                if (!e.repeat) rename(item)
                return
              }
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                e.preventDefault()
                showContext(item, anchorAt(e.currentTarget))
                return
              }
              if (e.target !== e.currentTarget) return
              if (action === 'treeNewTab' || action === 'treeToggle') {
                e.preventDefault()
                if (action === 'treeNewTab' && !notebook) {
                  selectionAnchor.current = item.id
                  select(item, 'newTab')
                } else if (action === 'treeToggle') activate(item, false, true, 'keyboard')
                return
              }
              if (e.ctrlKey || e.metaKey || e.altKey) {
                if (!e.key.startsWith('Arrow') || isWorkspaceShortcut(e.nativeEvent, prefs.shortcuts)) return
              }
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                activate(item, e.shiftKey, false, 'keyboard')
              } else if (e.key === 'ArrowRight' && children) {
                e.preventDefault()
                if (open) focusRow(visibleRows().find((row) => row.dataset.id === children[0].id))
                else expand(item.id, true)
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault()
                if (open) expand(item.id, false)
                else if (item.parentId) focusRow(visibleRows().find((row) => row.dataset.id === item.parentId))
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                const rows = visibleRows()
                e.preventDefault()
                const next = rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]
                if (next) {
                  if (e.shiftKey) extendSelection(next.dataset.id!, item.id)
                  focusRow(next)
                }
              }
            }}
          >
            {children ? (
              <button
                type="button"
                className="tree-arrow"
                tabIndex={tabStop === item.id ? 0 : -1}
                aria-label={(open ? (t('Recolher') + ' ') : (t('Expandir') + ' ')) + item.name}
                aria-description={label}
                title={(open ? (t('Recolher') + ' ') : (t('Expandir') + ' ')) + (label ?? item.name)}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation()
                  expand(item.id, !open)
                }}
              >
                {open ? <ChevronDown /> : <ChevronRight />}
              </button>
            ) : (
              <span className="tree-arrow-spacer" aria-hidden="true">
                {!notebook && inGroup && <Check className="tree-selection-check" />}
              </span>
            )}
            <LibraryIcon item={item} open={open}
              className={'tree-icon ' + (notebook ? (book ? 'book tone-' + (i % 3) : 'folder') : 'file')} />
            {naming ? nameField.field : <>
              <span className="tree-name" title={label ?? item.name}>{item.name}</span>
              {label && <span className="tree-namesake" title={label} aria-hidden="true">{label.slice(item.name.length)}</span>}
            </>}
            {notebook && inGroup && <Check className="tree-selection-check" aria-hidden="true" />}
            {!naming && item.id === pageId && <CurrentPageIcon />}
          </div>
          {open && (
            <div
              role="group"
              aria-label={t('Itens de {0}', item.name)}
              id={'tree-group-' + item.id}
              className={longBranch ? 'tree-branch-scroll' : undefined}
              tabIndex={longBranch ? -1 : undefined}
            >
              {render(item.id, depth + 1)}
            </div>
          )}
          {(marker === 'above' || marker === 'below') && (
            <span key={marker} aria-hidden="true" className={'tree-insertion ' + marker} />
          )}
        </div>
      )
    })
  }
  return (
    <aside ref={surfaceRef} aria-label={t('Cadernos')} className="library" onScrollCapture={() => {
      // A notebook passing under the pointer needs a fresh dwell after scrolling.
      clearHover()
      onScroll()
    }}>
      <div className="library-head">
        <LibraryBig size={17} />
        <h2>{t('Cadernos')}</h2>
        <span className="spacer" />
        <button type="button" className={'tool favorites-toggle' + (favoritesPanel ? ' active' : '')}
          aria-label={t('Favoritos')} title={t('Favoritos')} aria-expanded={!!favoritesPanel} aria-keyshortcuts="Shift+F10"
          onClick={toggleFavorites}
          onContextMenu={event => {
            event.preventDefault()
            favoritesContext({ x: event.clientX, y: event.clientY })
          }}
          onKeyDown={event => {
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
            event.preventDefault()
            favoritesContext(anchorAt(event.currentTarget))
          }}><Star aria-hidden="true" /></button>
        <RecentItems items={items} labels={labels} prefs={prefs} openRecent={openRecent} recentContext={recentContext}
          setRecentOptions={setRecentOptions} onRestoreLastSession={onRestoreLastSession} canRestoreLastSession={canRestoreLastSession} />
        <Tool label={t('Recolher painel')} onClick={collapse}>
          <PanelLeftClose />
        </Tool>
      </div>
      {favoritesPanel && <div ref={surfaceRef} className="library-favorites-panel">{favoritesPanel}</div>}
      <div className="library-actions">
        <button type="button" className="new-note" aria-label={t('Nova nota')} title={t('Criar nota {0}', creationLocation)}
          onClick={() => add('page')} onContextMenu={e => { e.preventDefault(); templates() }}>
          <FilePlus2 aria-hidden="true" />
        </button>
        <button type="button" aria-label={t('Novo caderno')} className="new-notebook" disabled={!canAddNotebook}
          title={canAddNotebook ? t('Criar caderno {0}', creationLocation) : notebookDepthLimitMessage}
          onClick={() => add('notebook')}>
          <FolderPlus aria-hidden="true" />
        </button>
        <button type="button" className="new-template" aria-label={t('Nova nota a partir de template')}
          title={t('Nova nota a partir de template {0}', creationLocation)} onClick={templates}>
          <LayoutTemplate aria-hidden="true" />
        </button>
      </div>
      <div className="tree-label">
        {multiple ? (
          <span className="tree-count" role="status" title={t('{0} selecionados', selected.length)}>
            {t('{0} selecionados', selected.length)}</span>
        ) : (
          <span title={libraryName}>{t('Conteúdo')}</span>
        )}
        <div className="tree-actions">
          <div className="tree-step-actions">
            <Tool label={t('Subir seleção')} hint={t('Subir uma posição dentro de cada caderno')}
              disabled={!stepEnabled.up} onClick={() => step('up')}><ArrowUp aria-hidden="true" /></Tool>
            <Tool label={t('Descer seleção')} hint={t('Descer uma posição dentro de cada caderno')}
              disabled={!stepEnabled.down} onClick={() => step('down')}><ArrowDown aria-hidden="true" /></Tool>
          </div>
          <button
            type="button"
            aria-label={allLabel}
            title={allLabel}
            disabled={notebookParents.length === 0}
            onClick={() => expandAll(allOpen ? [] : notebookParents, allOpen)}
          >
            {allOpen ? <ChevronsDownUp aria-hidden="true" /> : <ChevronsUpDown aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="tree-sort"
            style={{ '--level-hue': 265 - 35 * (sortTarget.level - 1) } as CSSProperties}
            aria-label={sortLabel}
            title={sortLabel}
            aria-haspopup="dialog"
            disabled={items.length === 0}
            onClick={() => sort(sortTarget)}
          >
            <ArrowDownAZ aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        className="tree-scroll"
        data-dragging={dragging ? '' : undefined}
        style={{ '--visible-branch-rows': visibleBranchRows } as CSSProperties}
        ref={list}
        role={items.length ? 'tree' : 'group'}
        tabIndex={-1}
        aria-multiselectable={items.length ? true : undefined}
        aria-keyshortcuts={ariaKey('treeSelectAll') || undefined}
        aria-description={items.length ? [
          t('Ctrl+clique{0} alterna um item. Shift seleciona um intervalo.', (toggleKey ? (' ' + t('ou {0}', toggleKey)) : '')),
          allKey && t('{0} seleciona as notas do mesmo nível no caderno.', allKey),
          newTabKey && t('{0} abre em nova aba.', newTabKey),
          t('O botão do meio abre em segundo plano. Esc limpa a seleção para criar na raiz.'),
        ].filter(Boolean).join(' ') : undefined}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            clearSelection()
            e.currentTarget.focus({ preventScroll: true })
          }
        }}
        onKeyDownCapture={(e) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
            (e.target instanceof HTMLElement && e.target.isContentEditable)) return
          const action = keyboardAction(e.nativeEvent, prefs.shortcuts, 'library')
          if (action === 'treeSelectAll') {
            e.preventDefault()
            e.stopPropagation()
            selectSiblingNotes()
            return
          }
          if (action && action !== 'favoriteRemove') return
          if (isWorkspaceShortcut(e.nativeEvent, prefs.shortcuts)) return
          if (e.key === 'Escape' || (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey)) {
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') clearSelection()
          } else if (e.target === e.currentTarget && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            focusRow(visibleRows().at(e.key === 'ArrowDown' ? 0 : -1))
          }
        }}
        aria-label={libraryName}
        {...events}
      >
        {render(null, 0)}
        {!items.length && (
          <button type="button" className="primary empty-add" onClick={() => add('notebook')}>
            <FolderPlus aria-hidden="true" />
            {t('Criar primeiro caderno')}
          </button>
        )}
        {dragging && (
          <div className={'root-drop ' + (drop && !drop.target ? 'inside' : '')}>{t('Raiz da biblioteca')}</div>
        )}
      </div>
      {panels.map(({ id, content }) => content && <div className="library-panel" key={id} id={id}>{content}</div>)}
      <div className="library-bottom">
        <button type="button" className="library-trash" onClick={openTrash} title={trashLabel} aria-label={trashLabel}>
          {trashItemCount > 0 ? <Trash2 aria-hidden="true" /> : (
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18M8 6V4q0-2 2-2h4q2 0 2 2v2M5 6v14q0 2 2 2h10q2 0 2-2V6" />
            </svg>
          )}
          <span className="library-trash-name">{t('Lixeira')}</span>
          {trashItemCount > 0 && <span className="library-trash-count" aria-hidden="true">{trashItemCount}</span>}
        </button>
        {panels.map(({ id, name, icon, toggle, content }) => (
          <button key={id} type="button" className={'tool' + (content ? ' active' : '')} id={id + '-toggle'}
            aria-label={name} aria-expanded={!!content} aria-controls={content ? id : undefined}
            title={(content ? (t('Recolher') + ' ') : (t('Mostrar') + ' ')) + name} onClick={toggle}>{icon}</button>
        ))}
      </div>
      <div className="library-foot">
        {dragging && drop ? (
          <div className={'drop-hint' + (drop.reason ? ' danger' : '')} role="status">
            {drop.reason || <>
              <span>{drop.target
                ? ({ above: (t('Antes de') + ' '), below: (t('Depois de') + ' '), inside: (t('Dentro de') + ' ') }[drop.mode]) + drop.target.name
                : t('Raiz da biblioteca')}</span>
              <small>{t('Nível')} {drop.depth + 1} {t('· posição')} {drop.index + 1}</small>
            </>}
          </div>
        ) : librarySwitcher}
      </div>
    </aside>
  )
}
