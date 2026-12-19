import { t } from '../i18n'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { ArrowDown, ArrowUp, CornerDownLeft, Puzzle, Search, Settings2 } from 'lucide-react'
import type { TreeItem } from '../shared/api'
import { namesakeLabels } from '../shared/tree'
import type { Plugin } from '../plugins/registry'
import { Dialog } from './Controls'
import { itemPathLabel } from './Library'
import { LibraryIcon } from './LibraryIcon'
import { PluginCommands, pluginCommands, type PluginCommandId } from './PluginCommands'
import { palettePreferences } from './palette-preferences'
import { indexPalette, paletteGroups, searchPalette, type PaletteGroup, type PaletteItem } from './palette-search'
import './command-palette.css'

export type PaletteAction = Omit<PaletteItem, 'kind'> & { icon: React.ReactNode; run(): void }
type Entry = PaletteItem & (
  | ({ kind: 'action' } & PaletteAction)
  | { kind: 'page' | 'notebook'; item: TreeItem }
  | { kind: 'plugin'; command: PluginCommandId }
  | { kind: 'preference'; query: string }
)

type Props = {
  items: TreeItem[]
  recent: string[]
  plugins: Plugin[]
  editor: Editor | null
  title: string
  actions: PaletteAction[]
  current(): boolean
  open(item: TreeItem, newTab: boolean): void
  preferences(query: string): void
  manage(): void
  close(): void
  execute(run: () => void): void
}

const groups = Object.keys(paletteGroups) as PaletteGroup[]
const kinds = { action: t('Comando'), page: t('Nota'), notebook: t('Caderno'), preference: t('Preferência'), plugin: 'Plugin' }
const rowHeight = 50
const windowSize = 40

function libraryEntries(items: TreeItem[], recent: string[]) {
  const byId = new Map(items.map(item => [item.id, item]))
  const labels = namesakeLabels(items)
  const paths = new Map<string, string>()
  const entries: Entry[] = []
  for (const id of new Set([...recent, ...byId.keys()])) {
    const item = byId.get(id)
    if (!item) continue
    const parent = item.parentId && byId.get(item.parentId)
    let detail = t('Raiz da biblioteca')
    if (parent) {
      detail = paths.get(parent.id) ?? itemPathLabel(parent, byId, labels, ' › ')
      paths.set(parent.id, detail)
    }
    entries.push({ kind: item.kind, item, label: labels.get(id) ?? item.name, detail })
  }
  return entries
}

export function CommandPalette(props: Props) {
  const { editor, title, plugins, items, actions, recent, current, close, execute } = props
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<PaletteGroup>('all')
  const [index, setIndex] = useState(0)
  const [firstVisible, setFirstVisible] = useState(0)
  const [plugin, setPlugin] = useState<PluginCommandId>()
  const [error, setError] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const library = useMemo(() => libraryEntries(items, recent), [items, recent])
  const catalog = useMemo(() => {
    const commands = actions.map((action): Entry => ({ kind: 'action', ...action }))
    const active = editor ? pluginCommands(plugins).map(({ plugin, command }): Entry => ({
      kind: 'plugin', label: command.name, detail: plugin.manifest.name,
      command: { pluginId: plugin.manifest.id, commandId: command.id },
    })) : []
    const settings = palettePreferences.map((entry): Entry => ({ kind: 'preference', detail: t('Preferências'), ...entry }))
    const count = Math.min(3, recent.length)
    return indexPalette<Entry>([...commands.slice(0, 4), ...library.slice(0, count), ...commands.slice(4),
      ...active, ...library.slice(count), ...settings])
  }, [actions, library, plugins, editor, recent])
  const matches = useMemo(() => searchPalette(catalog, query, group), [catalog, query, group])
  const position = Math.min(index, matches.length - 1)
  const selected = matches[position]
  const libraryItem = selected && 'item' in selected
  // Render a bounded window even when ArrowUp wraps to the last item in a large library.
  const start = Math.max(0, Math.min(firstVisible - 10, matches.length - windowSize))
  const rows = matches.slice(start, start + windowSize)
  useLayoutEffect(() => {
    if (!plugin) search.current?.focus()
  }, [plugin])
  useLayoutEffect(() => {
    const box = list.current
    if (!box || position < 0) return
    const top = position * rowHeight
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + rowHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = top + rowHeight - box.clientHeight
    setFirstVisible(Math.floor(box.scrollTop / rowHeight))
  }, [position, query, group, plugin])

  function reset() {
    setIndex(0)
    setFirstVisible(0)
    setError('')
    if (list.current) list.current.scrollTop = 0
  }

  function select(entry: Entry, newTab = false) {
    if (!current()) {
      setError(t('A nota ou a seleção mudou. Reabra a paleta para continuar.'))
      return
    }
    if (entry.kind === 'plugin') return setPlugin(entry.command)
    if (entry.kind === 'action') execute(entry.run)
    else if (entry.kind === 'preference') execute(() => props.preferences(entry.query))
    else execute(() => props.open(entry.item, newTab))
  }

  if (plugin) return <PluginCommands editor={editor} title={title} plugins={plugins} current={current}
    initialCommand={plugin} back={() => setPlugin(undefined)} manage={props.manage} close={close} />

  return <Dialog title={t('Paleta de comandos')} close={close} keepMarkerSelection dismissOnBackdrop>
    <div className="command-palette">
      <div className="palette-search">
        <Search size={17} aria-hidden="true" />
        <input ref={search} type="text" role="combobox" aria-label={t('Buscar na paleta')} autoComplete="off"
          spellCheck={false} aria-autocomplete="list" aria-expanded="true" aria-controls={listId}
          aria-activedescendant={selected ? listId + '-' + position : undefined}
          placeholder={t('Buscar comandos, notas, cadernos e preferências')} value={query}
          onChange={e => { setQuery(e.target.value); reset() }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
            if (!selected) return
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (!e.repeat) select(selected, e.ctrlKey || e.metaKey)
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (position + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
              setIndex(next)
            } else if (e.key === 'PageDown' || e.key === 'PageUp') {
              e.preventDefault()
              const step = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / rowHeight))
              setIndex(Math.min(matches.length - 1, Math.max(0, position + (e.key === 'PageDown' ? step : -step))))
            }
          }} />
        <span role="status" aria-label={t('Resultados')}>{matches.length}</span>
      </div>
      <div className="palette-filters" role="group" aria-label={t('Filtrar resultados')}>
        {groups.map(key => <button type="button" key={key} aria-pressed={group === key} onClick={() => {
          setGroup(key)
          reset()
          search.current?.focus()
        }}>{paletteGroups[key]}</button>)}
      </div>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="palette-results" ref={list} id={listId} role="listbox" aria-label={t('Resultados da paleta')}
        onScroll={e => {
          const { scrollTop, clientHeight } = e.currentTarget
          const first = Math.floor(scrollTop / rowHeight)
          const last = Math.ceil((scrollTop + clientHeight) / rowHeight) - 1
          setFirstVisible(first)
          // Enter must never execute a command that has scrolled out of view.
          if (selected && position < first) setIndex(Math.ceil(scrollTop / rowHeight))
          else if (selected && position > last) setIndex(Math.max(0, Math.floor((scrollTop + clientHeight) / rowHeight) - 1))
        }}>
        {start > 0 && <div aria-hidden="true" style={{ height: start * rowHeight }} />}
        {rows.map((entry, row) => {
          const i = start + row
          return <div key={i} id={listId + '-' + i} role="option" aria-selected={i === position} style={{ height: rowHeight }}
            aria-posinset={i + 1} aria-setsize={matches.length}
            title={entry.label + ' · ' + entry.detail}
            onMouseDown={e => e.preventDefault()} onClick={e => select(entry, e.ctrlKey || e.metaKey)}>
            {'item' in entry ? <LibraryIcon item={entry.item} /> : entry.kind === 'plugin' ? <Puzzle /> :
              entry.kind === 'preference' ? <Settings2 /> : entry.icon}
            <span className="palette-entry">
              <span dir="auto">{entry.label}</span>
              {entry.kind !== 'preference' && <small>{entry.detail}</small>}
            </span>
            {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
            <span className="palette-kind">{kinds[entry.kind]}</span>
          </div>
        })}
        {start + rows.length < matches.length && <div aria-hidden="true"
          style={{ height: (matches.length - start - rows.length) * rowHeight }} />}
      </div>
      {!matches.length && <p className="palette-empty" role="status">{group === 'plugin' && !editor
        ? t('Abra uma nota para usar os comandos de plugins.') : t('Nenhum resultado. Tente outro termo ou filtro.')}</p>}
      <div className="palette-help" aria-hidden="true">
        <span><ArrowUp /><ArrowDown /> {t('Escolher')}</span>
        <span><CornerDownLeft /> {libraryItem ? t('Abrir') : t('Executar')}</span>
        {libraryItem && <span><kbd>Ctrl+Enter</kbd> {t('Nova aba')}</span>}
        <span><kbd>Esc</kbd> {t('Fechar')}</span>
      </div>
    </div>
  </Dialog>
}
