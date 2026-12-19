import { t } from '../i18n'
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import {
  ChevronDown, ChevronRight, ClipboardPaste, Ellipsis, FolderHeart, FolderInput, FolderPlus,
  ListChecks, PanelLeftOpen, Pencil, Search, StarOff,
} from 'lucide-react'
import type { TreeItem } from '../shared/api'
import { isWorkspaceShortcut, keyboardAction, shortcutLabel, type Bindings } from '../editor/shortcut-map'
import {
  addFavoriteTargets, createFavoriteFolder, favoriteFolderPaths, favoritesInTreeOrder, moveFavorites,
  removeFavorites, renameFavoriteFolder, type FavoriteEntry,
} from '../shared/favorites'
import { searchable } from '../shared/search-text'
import { namesakeLabels, notesInNotebook } from '../shared/tree'
import { anchorAt, Dialog, MenuItem, Popup, Tool, type Anchor } from './Controls'
import { itemPathLabel } from './Library'
import { LibraryIcon } from './LibraryIcon'
import './favorites.css'

export interface FavoritesProps {
  shortcuts: Bindings
  entries: FavoriteEntry[]
  items: TreeItem[]
  change: (edit: (current: FavoriteEntry[]) => FavoriteEntry[]) => Promise<void>
  openItem: (item: TreeItem, newTab: boolean) => void
  openPages: (ids: string[]) => void
  revealItem: (id: string) => void
  pasteTargets: () => Promise<string[]>
  location: { entryId?: string; serial: number }
  close: () => void
  notify: (error: unknown) => void
}

const libraryMime = 'application/x-folio-items'
const favoritesMime = 'application/x-folio-favorites'
type FavoriteRow = { entry: FavoriteEntry; depth: number; name: string; target?: TreeItem }
type Folder = Extract<FavoriteEntry, { kind: 'folder' }>
type Prompt =
  | { kind: 'create'; parentId: string | null }
  | { kind: 'rename'; folder: Folder }
  | { kind: 'move' | 'remove' | 'choose'; ids: string[] }
type DropTarget = { id: string | null; zone: 'inside' | 'before' | 'after' }

function favoriteRows(entries: FavoriteEntry[], library: Map<string, TreeItem>) {
  const result: FavoriteRow[] = []
  const depths = new Map<string, number>()
  for (const entry of favoritesInTreeOrder(entries)) {
    const depth = entry.parentId ? depths.get(entry.parentId)! + 1 : 0
    if (entry.kind === 'folder') {
      depths.set(entry.id, depth)
      result.push({ entry, depth, name: entry.name })
    } else {
      const target = library.get(entry.targetId)
      if (target) result.push({ entry, depth, target, name: target.name })
    }
  }
  return result
}

// Rows are in tree order, so a selected folder marks its whole branch in one pass.
function branchIds(rows: FavoriteRow[], roots: string[]) {
  const result = new Set(roots)
  for (const { entry } of rows)
    if (entry.parentId && result.has(entry.parentId)) result.add(entry.id)
  return result
}

function visibleRows(rows: FavoriteRow[], term: string, expanded: Set<string>, searchClosed: Set<string>) {
  const included = term ? branchIds(rows, rows.filter(row => searchable(row.name).includes(term)).map(row => row.entry.id)) : null
  if (included) {
    for (let i = rows.length - 1; i >= 0; i--) {
      const entry = rows[i].entry
      if (entry.parentId && included.has(entry.id)) included.add(entry.parentId)
    }
  }
  const visible = new Set<string>()
  return rows.filter(({ entry }) => {
    if (included && !included.has(entry.id)) return false
    if (entry.parentId && !visible.has(entry.parentId)) return false
    if (term ? !searchClosed.has(entry.id) : expanded.has(entry.id)) visible.add(entry.id)
    return true
  })
}

function toggleId(previous: Set<string>, id: string) {
  const next = new Set(previous)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

function folderAncestors(byId: Map<string, FavoriteRow>, parent: string | null) {
  const result: string[] = []
  for (let id = parent; id; id = byId.get(id)?.entry.parentId ?? null) result.push(id)
  return result
}

export function Favorites({ entries, items, shortcuts, change, openItem, openPages, revealItem, pasteTargets, location, close, notify }: FavoritesProps) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [searchClosed, setSearchClosed] = useState<Set<string>>(() => new Set())
  const [selected, setSelected] = useState<string[]>([])
  const [focused, setFocused] = useState<string>()
  const [menu, setMenu] = useState<{ id?: string; at: Anchor }>()
  const [prompt, setPrompt] = useState<Prompt>()
  const [saving, setSaving] = useState(false)
  const [promptError, setPromptError] = useState('')
  const [value, setValue] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [drop, setDrop] = useState<DropTarget>()
  const elements = useRef(new Map<string, HTMLDivElement>())
  const rangeStart = useRef<string>(undefined)
  const handledLocation = useRef<number>(undefined)
  const library = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const labels = useMemo(() => namesakeLabels(items), [items])
  const rows = useMemo(() => favoriteRows(entries, library), [entries, library])
  const folderPaths = useMemo(() => favoriteFolderPaths(entries), [entries])
  const byId = useMemo(() => new Map(rows.map(row => [row.entry.id, row])), [rows])
  const term = searchable(query.trim())
  const visible = useMemo(() => visibleRows(rows, term, expanded, searchClosed), [rows, term, expanded, searchClosed])
  const tabStop = visible.some(row => row.entry.id === focused) ? focused : visible[0]?.entry.id
  const context = menu?.id ? byId.get(menu.id) : undefined
  const contextIds = context ? selected.includes(context.entry.id) ? selected.filter(id => byId.has(id)) : [context.entry.id] : []
  const parentId = context?.entry.kind === 'folder' ? context.entry.id : context?.entry.parentId ?? null
  const libraryPath = (item: TreeItem) => itemPathLabel(item, library, labels, ' / ')

  useEffect(() => {
    if (!location.entryId || handledLocation.current === location.serial) return
    const row = byId.get(location.entryId)
    if (!row) return
    handledLocation.current = location.serial
    const parents = folderAncestors(byId, row.entry.parentId)
    setQuery('')
    setExpanded(previous => new Set([...previous, ...parents]))
    setSelected([row.entry.id])
    rangeStart.current = row.entry.id
    setFocused(row.entry.id)
    requestAnimationFrame(() => {
      const element = elements.current.get(row.entry.id)
      element?.focus({ preventScroll: true })
      element?.scrollIntoView({ block: 'nearest' })
    })
  }, [location.entryId, location.serial, byId])

  function expand(parent: string | null) {
    if (!parent) return
    const parents = folderAncestors(byId, parent)
    setExpanded(previous => new Set([...previous, ...parents]))
    setSearchClosed(previous => {
      const next = new Set(previous)
      for (const id of parents) next.delete(id)
      return next
    })
  }

  function selectRow(id: string, toggle = false, range = false) {
    setFocused(id)
    if (range && rangeStart.current) {
      const first = visible.findIndex(row => row.entry.id === rangeStart.current)
      const last = visible.findIndex(row => row.entry.id === id)
      if (first >= 0 && last >= 0) {
        const block = visible.slice(Math.min(first, last), Math.max(first, last) + 1).map(row => row.entry.id)
        setSelected(previous => toggle ? [...new Set([...previous, ...block])] : block)
        return
      }
    }
    rangeStart.current = id
    if (toggle) setSelected(previous => previous.includes(id) ? previous.filter(other => other !== id) : [...previous, id])
    else setSelected([id])
  }

  function toggleFolder(id: string) {
    const set = term ? setSearchClosed : setExpanded
    set(previous => toggleId(previous, id))
  }

  function activate(row: FavoriteRow) {
    if (row.target) openItem(row.target, false)
    else toggleFolder(row.entry.id)
  }

  function showMenu(at: Anchor, row?: FavoriteRow) {
    if (row) {
      if (!selected.includes(row.entry.id)) selectRow(row.entry.id)
      elements.current.get(row.entry.id)?.focus()
    }
    setMenu({ at, id: row?.entry.id })
  }

  function showPrompt(next: Prompt) {
    setMenu(undefined)
    setValue(next.kind === 'rename' ? next.folder.name : '')
    setChosen([])
    setPromptError('')
    setPrompt(next)
  }

  function notesFor(ids: string[]) {
    const branch = branchIds(rows, ids)
    const notes = new Map<string, TreeItem>()
    for (const { entry, target } of rows) {
      if (!target || !branch.has(entry.id)) continue
      if (target.kind === 'page') notes.set(target.id, target)
      else for (const note of notesInNotebook(items, target.id)) notes.set(note.id, note)
    }
    return [...notes.values()]
  }
  const contextNotes = menu && context ? notesFor(contextIds) : []
  const choices = prompt?.kind === 'choose' ? notesFor(prompt.ids) : []

  function selectContent(id: string) {
    const branch = branchIds(rows, [id])
    const targetIds = rows.filter(row => row.target && branch.has(row.entry.id)).map(row => row.entry.id)
    setExpanded(previous => new Set([...previous, ...folderAncestors(byId, id), ...branch]))
    setSearchClosed(new Set())
    setQuery('')
    setSelected(targetIds)
    setMenu(undefined)
    rangeStart.current = targetIds[0]
    if (targetIds.length) requestAnimationFrame(() => elements.current.get(targetIds[0])?.focus())
  }

  async function paste(parent: string | null) {
    setMenu(undefined)
    try {
      const ids = (await pasteTargets()).filter(id => library.has(id))
      if (!ids.length) throw new Error(t('Copie uma nota ou um caderno da biblioteca para colar aqui.'))
      await change(current => addFavoriteTargets(current, parent, ids))
      expand(parent)
    } catch (error) { notify(error) }
  }

  async function applyPrompt() {
    if (!prompt || saving) return
    setSaving(true)
    setPromptError('')
    try {
      if (prompt.kind === 'create') {
        await change(current => createFavoriteFolder(current, prompt.parentId, value.trim()))
        expand(prompt.parentId)
        setQuery('')
      } else if (prompt.kind === 'rename') {
        await change(current => renameFavoriteFolder(current, prompt.folder.id, value.trim()))
      } else if (prompt.kind === 'move') {
        await change(current => moveFavorites(current, prompt.ids, value || null))
        expand(value || null)
      } else if (prompt.kind === 'remove') {
        await change(current => removeFavorites(current, prompt.ids))
        setSelected([])
      } else {
        openPages(choices.filter(note => chosen.includes(note.id)).map(note => note.id))
      }
      setPrompt(undefined)
    } catch (error) {
      setPromptError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-favorite-id]')
    const id = element?.dataset.favoriteId
    const row = id ? byId.get(id) : undefined
    const command = event.ctrlKey || event.metaKey
    const action = keyboardAction(event.nativeEvent, shortcuts, 'library')
    const index = visible.findIndex(node => node === row)
    let next: FavoriteRow | undefined
    if (action === 'treeSelectAll') setSelected(visible.map(node => node.entry.id))
    else if (action === 'treeRename' && row?.entry.kind === 'folder') showPrompt({ kind: 'rename', folder: row.entry })
    else if (action === 'treeNewTab' && row?.target) openItem(row.target, true)
    else if (action === 'treeToggle' && id) selectRow(id, true)
    else if (action === 'favoriteRemove' && id) showPrompt({ kind: 'remove', ids: selected.length ? selected.filter(key => byId.has(key)) : [id] })
    else if (action === 'favoritePaste')
      void paste(row?.entry.kind === 'folder' ? id! : row?.entry.parentId ?? null)
    else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) showMenu(anchorAt(element ?? event.currentTarget), row)
    else if (isWorkspaceShortcut(event.nativeEvent, shortcuts)) return
    else if ((command || event.altKey) && (event.key === 'Enter' || event.key === ' ')) return
    else if (event.key === 'Escape') close()
    else if (event.key === 'Home') next = visible[0]
    else if (event.key === 'End') next = visible.at(-1)
    else if (event.key === 'ArrowDown') next = visible[Math.min(visible.length - 1, index + 1)]
    else if (event.key === 'ArrowUp') next = visible[Math.max(0, index - 1)]
    else if (!row || !id) return
    else if (event.key === 'Enter') activate(row)
    else if (event.key === ' ') selectRow(id, true, event.shiftKey)
    else if (event.key === 'ArrowRight' && row.entry.kind === 'folder') {
      if (term ? searchClosed.has(id) : !expanded.has(id)) toggleFolder(id)
      else if (visible[index + 1]?.entry.parentId === id) next = visible[index + 1]
    } else if (event.key === 'ArrowLeft') {
      if (row.entry.kind === 'folder' && (term ? !searchClosed.has(id) : expanded.has(id))) toggleFolder(id)
      else if (row.entry.parentId) next = byId.get(row.entry.parentId)
    } else return
    event.preventDefault()
    event.stopPropagation()
    if (next) {
      if (!command || event.shiftKey) selectRow(next.entry.id, false, event.shiftKey)
      elements.current.get(next.entry.id)?.focus()
    }
  }

  function destination(event: DragEvent<HTMLDivElement>, row?: FavoriteRow): DropTarget {
    if (!row) return { id: null, zone: 'inside' }
    const box = event.currentTarget.getBoundingClientRect()
    const part = (event.clientY - box.top) / box.height
    if (row.entry.kind === 'folder' && part >= 0.25 && part <= 0.75) return { id: row.entry.id, zone: 'inside' }
    return { id: row.entry.id, zone: part < 0.5 ? 'before' : 'after' }
  }

  async function drag(event: DragEvent<HTMLDivElement>, row?: FavoriteRow, finish = false) {
    const internal = event.dataTransfer.types.includes(favoritesMime)
    if (!internal && !event.dataTransfer.types.includes(libraryMime)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = internal ? 'move' : 'copy'
    const target = destination(event, row)
    if (!finish) {
      if (drop?.id !== target.id || drop?.zone !== target.zone) setDrop(target)
      return
    }
    setDrop(undefined)
    try {
      const payload: unknown = JSON.parse(event.dataTransfer.getData(internal ? favoritesMime : libraryMime))
      if (!Array.isArray(payload) || !payload.every(id => typeof id === 'string')) return
      const parent = target.zone === 'inside' ? target.id : row!.entry.parentId
      const siblings = rows.filter(node => node.entry.parentId === parent)
      const index = siblings.findIndex(node => node.entry.id === target.id)
      const before = target.zone === 'before' ? target.id : target.zone === 'after' ? siblings[index + 1]?.entry.id : undefined
      if (internal) {
        await change(current => moveFavorites(current, payload, parent, before))
      } else {
        const ids = payload.filter(id => library.has(id))
        await change(current => {
          const added = addFavoriteTargets(current, parent, ids)
          if (!before || added === current) return added
          const oldIds = new Set(current.map(entry => entry.id))
          const inserted = added.filter(entry => !oldIds.has(entry.id)).map(entry => entry.id)
          return moveFavorites(added, inserted, parent, before)
        })
      }
      expand(parent)
    } catch (error) { notify(error) }
  }

  const destinations = prompt?.kind === 'move' ? branchIds(rows, prompt.ids) : null
  const removeSubject = prompt?.kind === 'remove' && (prompt.ids.length === 1
    ? '“' + byId.get(prompt.ids[0])?.name + '”' : 'os ' + prompt.ids.length + ' ' + t('itens selecionados'))
  const promptTitle = prompt && ({
    create: t('Nova pasta de favoritos'), rename: t('Renomear pasta'), move: t('Mover favoritos'),
    remove: t('Remover dos favoritos'), choose: t('Escolher notas para abrir'),
  })[prompt.kind]

  return <section className="favorites-panel" aria-label={t('Favoritos')}>
    <div className="favorites-actions">
      <label className="favorites-search"><Search aria-hidden="true" />
        <input type="search" aria-label={t('Pesquisar favoritos')} placeholder={t('Pesquisar favoritos')} value={query}
          onChange={event => { setQuery(event.target.value); setSearchClosed(new Set()); setSelected([]) }} />
      </label>
      <Tool label={t('Nova pasta de favoritos')} onClick={() => showPrompt({ kind: 'create', parentId: null })}><FolderPlus /></Tool>
      <Tool label={t('Opções dos favoritos')} onClick={event => showMenu(anchorAt(event.currentTarget))}><Ellipsis /></Tool>
    </div>
    <div role="tree" aria-label={t('Árvore de favoritos')} aria-multiselectable="true"
      tabIndex={visible.length ? -1 : 0} className={'favorites-tree' + (drop?.id === null ? ' drop-root' : '')}
      onKeyDown={keyboard}
      onContextMenu={event => { event.preventDefault(); showMenu({ x: event.clientX, y: event.clientY }) }}
      onDragOver={event => drag(event)} onDrop={event => drag(event, undefined, true)}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrop(undefined) }}
      onClick={event => { if (event.target === event.currentTarget) { setSelected([]); event.currentTarget.focus() } }}>
      {!visible.length && <p className="favorites-empty">{query.trim() ? t('Nenhum favorito encontrado.') : t('Arraste notas e cadernos para os favoritos ou cole-os aqui.')}</p>}
      {visible.map(row => {
        const { entry, target, name, depth } = row
        const folder = entry.kind === 'folder'
        const opened = term ? !searchClosed.has(entry.id) : expanded.has(entry.id)
        return <div key={entry.id} role="treeitem" aria-label={name} aria-level={depth + 1}
          aria-description={target ? (target.kind === 'page' ? t('Atalho de nota') : t('Atalho de caderno')) : t('Pasta de favoritos')}
          aria-selected={selected.includes(entry.id)} aria-expanded={folder ? opened : undefined}
          data-favorite-id={entry.id} tabIndex={tabStop === entry.id ? 0 : -1}
          ref={element => { if (element) elements.current.set(entry.id, element); else elements.current.delete(entry.id) }}
          className={'favorite-row' + (drop?.id === entry.id ? ' drop-' + drop.zone : '')}
          title={target ? libraryPath(target) : folderPaths.get(entry.id)}
          style={{ paddingInlineStart: 6 + depth * 13 }}
          onFocus={() => setFocused(entry.id)}
          onClick={event => {
            const toggle = event.metaKey || event.ctrlKey
            selectRow(entry.id, toggle, event.shiftKey)
            if (!toggle && !event.shiftKey) activate(row)
          }}
          onAuxClick={event => { if (event.button === 1 && target) { event.preventDefault(); openItem(target, true) } }}
          onContextMenu={event => {
            event.preventDefault(); event.stopPropagation()
            showMenu({ x: event.clientX, y: event.clientY }, row)
          }}
          draggable onDragStart={event => {
            const ids = selected.includes(entry.id) ? selected : [entry.id]
            if (!selected.includes(entry.id)) selectRow(entry.id)
            event.dataTransfer.setData(favoritesMime, JSON.stringify(ids))
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragEnd={() => setDrop(undefined)}
          onDragOver={event => drag(event, row)} onDrop={event => drag(event, row, true)}>
          <span className="favorite-disclosure">{folder && (opened ? <ChevronDown /> : <ChevronRight />)}</span>
          {target ? <LibraryIcon item={target} /> : <FolderHeart className="favorite-folder-icon" />}
          <span className="favorite-name">{name}</span>
        </div>
      })}
    </div>
    {menu && <Popup at={menu.at} label={t('Ações dos favoritos')} close={() => setMenu(undefined)} focusFirst>
      <MenuItem icon={<FolderPlus />} label={t('Nova pasta de favoritos')} onClick={() => showPrompt({ kind: 'create', parentId })} />
      <MenuItem icon={<ClipboardPaste />} label={t('Colar aqui')} shortcut={shortcutLabel('favoritePaste', shortcuts) || undefined}
        onClick={() => void paste(parentId)} />
      {context && <>
        <hr />
        <MenuItem icon={<PanelLeftOpen />} label={t('Abrir todas as notas em abas')} disabled={!contextNotes.length}
          onClick={() => { setMenu(undefined); openPages(contextNotes.map(note => note.id)) }} />
        <MenuItem icon={<ListChecks />} label={t('Escolher notas para abrir…')} disabled={!contextNotes.length}
          onClick={() => showPrompt({ kind: 'choose', ids: contextIds })} />
        {context.entry.kind === 'folder' && <MenuItem label={t('Selecionar conteúdo')} onClick={() => selectContent(context.entry.id)} />}
        {context.target && <MenuItem label={t('Mostrar na biblioteca')} onClick={() => { setMenu(undefined); revealItem(context.target!.id) }} />}
        <hr />
        {context.entry.kind === 'folder' && contextIds.length === 1 && <MenuItem icon={<Pencil />} label={t('Renomear pasta')}
          shortcut={shortcutLabel('treeRename', shortcuts) || undefined}
          onClick={() => { if (context.entry.kind === 'folder') showPrompt({ kind: 'rename', folder: context.entry }) }} />}
        <MenuItem icon={<FolderInput />} label={t('Mover para…')} onClick={() => showPrompt({ kind: 'move', ids: contextIds })} />
        <MenuItem icon={<StarOff />} label={t('Remover dos favoritos')} shortcut={shortcutLabel('favoriteRemove', shortcuts) || undefined}
          onClick={() => showPrompt({ kind: 'remove', ids: contextIds })} />
      </>}
    </Popup>}
    {prompt && promptTitle && <Dialog title={promptTitle} close={() => { if (!saving) setPrompt(undefined) }}>
      <form aria-busy={saving} onSubmit={event => { event.preventDefault(); void applyPrompt() }}>
        {(prompt.kind === 'create' || prompt.kind === 'rename') && <label>{t('Nome da pasta')}
          <input required maxLength={200} disabled={saving} value={value} onChange={event => setValue(event.target.value)} /></label>}
        {prompt.kind === 'move' && <label>{t('Pasta de destino')}
          <select disabled={saving} value={value} onChange={event => setValue(event.target.value)}>
            <option value="">{t('Raiz dos favoritos')}</option>
            {rows.filter(row => row.entry.kind === 'folder' && !destinations!.has(row.entry.id)).map(row =>
              <option key={row.entry.id} value={row.entry.id}>{folderPaths.get(row.entry.id)}</option>)}
          </select></label>}
        {prompt.kind === 'remove' && <p>{t('Remover')} {removeSubject} {t('dos favoritos? A remoção inclui o conteúdo das pastas de favoritos selecionadas. As notas e os cadernos continuam na biblioteca.')}</p>}
        {prompt.kind === 'choose' && <div className="favorite-note-choices">{choices.map(note =>
          <label key={note.id}><input type="checkbox" checked={chosen.includes(note.id)} onChange={event =>
            setChosen(previous => event.target.checked ? [...previous, note.id] : previous.filter(id => id !== note.id))} />
            <span>{note.name}<small>{libraryPath(note)}</small></span></label>)}</div>}
        {promptError && <p className="danger" role="alert">{promptError}</p>}
        <div className="dialog-actions"><button type="button" className="cancel" disabled={saving} onClick={() => setPrompt(undefined)}>{t('Cancelar')}</button>
          <button type="submit" className={prompt.kind === 'remove' ? 'destructive' : 'primary'}
            disabled={saving || ((prompt.kind === 'create' || prompt.kind === 'rename') && !value.trim()) || (prompt.kind === 'choose' && !chosen.length)}>
            {({ create: t('Criar pasta'), rename: t('Salvar'), move: t('Mover'), remove: t('Remover'), choose: t('Abrir selecionadas') })[prompt.kind]}
          </button></div>
      </form>
    </Dialog>}
  </section>
}
