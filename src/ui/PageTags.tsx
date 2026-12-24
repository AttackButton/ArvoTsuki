import { getLanguage, t } from '../i18n'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowUpRight, FolderTree, List, Pencil, Pin, Plus, Search, Settings2, Trash2, X } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { canInsertTag, inlinePositions, insertTagAtCursor, visitInlineTag, type ResolvedTag } from '../editor/tag-entry'
import { MAX_TAG_DEPTH, TAG_COLORS, tagKey, tagPath, type Tag, type TagAction } from '../shared/tags'
import type { DesktopAPI, TagStyle, TreeItem } from '../shared/api'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { itemPathLabel } from './Library'
import { LibraryIcon } from './LibraryIcon'
import { Dialog, MenuItem, Popup, Tool, type Anchor } from './Controls'
import { AlphabeticalOrder } from './AlphabeticalOrder'
import { TagInput } from './TagInput'
import { TagGlyph } from './TagGlyph'
import { TagChip } from './TagChip'

export type TagForm =
  | { type: 'tagEntry'; pageId: string; path?: string }
  | { type: 'tagManager'; id?: string }
  | { type: 'tagNotes'; id: string }

type Run = (action: TagAction) => Promise<void>
type Show = (form: TagForm) => void
const order = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: 'base' })

const manual = (tag: Tag, pageId: string) => (tag.manualPageIds ?? tag.pageIds).includes(pageId)

export function PageTags({ tags, pageId, show, counts, tagStyle, assign, editor, shortcut, launcher = false, grip, headerOptions, readOnly }: {
  tagStyle: TagStyle
  grip?: React.ReactNode
  headerOptions?: React.ReactNode
  readOnly?: boolean
  tags: Tag[]; pageId: string; show: Show; counts: boolean; assign: (id: string, assigned: boolean) => void; editor: Editor
  shortcut?: string; launcher?: boolean
}) {
  const [menu, setMenu] = useState<{ at: Anchor; id?: string; occurrence?: HTMLElement }>()
  const attached = useMemo(() => tags.filter(tag => tag.pageIds.includes(pageId)), [tags, pageId])
  const open = (id: string) => show({ type: 'tagNotes', id })
  function context(e: MouseEvent, id?: string) {
    e.preventDefault()
    if (!readOnly && !editor.isEditable) return
    const rect = e.currentTarget.getBoundingClientRect()
    setMenu({ at: { x: e.clientX || rect.left, y: e.clientY || rect.bottom }, id })
  }
  useEffect(() => {
    if (!launcher || editor.isDestroyed) return
    const dom = editor.view.dom
    function handle(event: globalThis.MouseEvent) {
      const el = event.target instanceof Element && event.target.closest<HTMLElement>('.inline-tag')
      if (!el || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
      const id = el.dataset.notariumTag
      const tag = id && tags.find(t => t.id === id || t.aliases?.includes(id))
      if (!tag) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'contextmenu')
        setMenu({ id: tag.id, occurrence: el, at: { x: event.clientX, y: event.clientY } })
      else show({ type: 'tagNotes', id: tag.id })
    }
    dom.addEventListener('contextmenu', handle, true)
    dom.addEventListener('click', handle, true)
    return () => {
      dom.removeEventListener('contextmenu', handle, true)
      dom.removeEventListener('click', handle, true)
    }
  }, [editor, launcher, tags, show])
  const current = menu?.id ? tags.find(tag => tag.id === menu.id) : attached.length === 1 ? attached[0] : undefined
  const path = current && tagPath(tags, current.id)
  const occurrences = menu && current ? inlinePositions(editor.state.doc, current) : []
  function removeOccurrence() {
    if (!menu?.occurrence || !editor.isEditable || editor.isDestroyed) return
    const { view, state } = editor
    const pos = occurrences.find(pos => view.nodeDOM(pos) === menu.occurrence)
    if (pos === undefined) return
    view.dispatch(closeHistory(state.tr).delete(pos, pos + 1).scrollIntoView())
    view.focus()
  }
  const add = () => {
    if (editor.isEditable) show({ type: 'tagEntry', pageId })
  }
  const label = readOnly ? t('Ver tags da nota') : t('Adicionar tag')
  const hint = label + (!readOnly && shortcut ? ' · ' + shortcut : '')
  if (!attached.length && (!launcher || readOnly)) return null
  return <>
    {launcher ? <button type="button" className="tool tag-launcher" aria-label={label} title={hint}
      onClick={readOnly ? e => context(e) : add} onContextMenu={e => context(e)}><TagGlyph /></button> :
      <div className="page-tags" role="group" aria-label={t('Tags da nota')}>
        {grip}
        {attached.map(tag => {
          const full = tagPath(tags, tag.id)
          return <TagChip key={tag.id} tagStyle={tagStyle} color={tag.color} label={full}
            aria-label={full} aria-description={counts ? t('Notas com esta tag: {0}', tag.pageIds.length) : undefined}
            title={t('{0} · Ver notas com esta tag', full)} onClick={() => open(tag.id)}
            onContextMenu={e => context(e, tag.id)}>
            {counts && <sup>{tag.pageIds.length}</sup>}
          </TagChip>
        })}
        {!readOnly && <button type="button" className="page-tags-add" data-tag-style={tagStyle} title={hint} aria-label={t('Adicionar outra tag')} onClick={add}><Plus size={14} /></button>}
      </div>}
    {menu && <Popup label={t('Opções da tag')} at={menu.at} close={() => setMenu(undefined)} focusFirst>
      <div className="tag-menu" onClick={() => setMenu(undefined)}>
        {current && path ? <>
          <h3>{path}</h3>
          <MenuItem label={t('Ver notas com esta tag')} icon={<List />} onClick={() => open(current.id)} />
          {!!occurrences.length && <MenuItem label={t('Localizar no texto ({0})', occurrences.length)} icon={<Search />}
            onClick={() => visitInlineTag(editor, current)} />}
          {!readOnly && <>
            {menu.occurrence && <MenuItem label={t('Remover esta ocorrência')} icon={<X />} onClick={removeOccurrence} />}
            <MenuItem label={t('Editar tag…')} icon={<Pencil />} onClick={() => show({ type: 'tagManager', id: current.id })} />
            {path.split('/').length < MAX_TAG_DEPTH && <MenuItem label={t('Criar subtag…')} icon={<FolderTree />}
              onClick={() => show({ type: 'tagEntry', pageId, path: path + '/' })} />}
            {manual(current, pageId)
              ? <MenuItem label={occurrences.length ? t('Manter só enquanto estiver no texto') : t('Remover desta nota')}
                icon={<X />} onClick={() => assign(current.id, false)} />
              : <MenuItem label={t('Manter no cabeçalho')} icon={<Pin />} onClick={() => assign(current.id, true)} />}
          </>}
        </> : attached.length > 0 && <>
          <h3>{t('Ver notas com esta tag')}</h3>
          {attached.map(tag => <MenuItem key={tag.id} label={tagPath(tags, tag.id)}
            icon={<TagGlyph style={{ color: tag.color }} />} onClick={() => open(tag.id)} />)}
        </>}
        {!readOnly && <>
          {!!attached.length && <hr />}
          <MenuItem label={t('Adicionar tag…')} icon={<Plus />} onClick={add} />
          <MenuItem label={t('Gerenciar tags…')} icon={<Settings2 />} onClick={() => show({ type: 'tagManager' })} />
          {headerOptions && <><hr />{headerOptions}</>}
        </>}
      </div>
    </Popup>}
  </>
}

export function TagEntry({ tags, page, tagStyle, initialPath, show, run, close, editor, ensure }: {
  tagStyle: TagStyle
  tags: Tag[]; page: TreeItem; initialPath?: string; show: Show; run: Run; close: () => void
  editor?: Editor; ensure(path: string, pageId: string, color?: string): Promise<ResolvedTag>
}) {
  const [path, setPath] = useState(initialPath ?? '')
  const [color, setColor] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [inText, setInText] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const current = tags.filter(t => t.pageIds.includes(page.id))
  const pathKey = tagKey(path)
  const matching = tags.find(t => tagKey(tagPath(tags, t.id)) === pathKey)
  const already = !inText && matching && manual(matching, page.id)
  const levels = path.split('/').length
  const proposed = matching?.color ?? color ?? TAG_COLORS[(tags.length + levels - 1) % TAG_COLORS.length]
  useEffect(() => {
    if (initialPath) form.current?.querySelector('input')?.setSelectionRange(initialPath.length, initialPath.length)
  }, [initialPath])
  async function save(action: TagAction) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (action.type === 'create') {
        const resolved = await ensure(action.path, page.id, action.color)
        if (editor && inText) insertTagAtCursor(editor, resolved)
        setPath('')
        setColor(undefined)
      } else await run(action)
      form.current?.querySelector('input')?.focus()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  function apply(value: string) {
    if (value.trim() && !value.trim().endsWith('/'))
      void save({ type: 'create', path: value, pageId: page.id, color: color ?? proposed })
  }
  return <Dialog title={t('Adicionar tag')} close={() => { if (!busy) close() }} dismissOnBackdrop>
    <form className="tag-entry" ref={form} onSubmit={e => { e.preventDefault(); if (!already) apply(path) }}>
      <strong title={page.name}>{page.name}</strong>
      {!!current.length && <div className="tag-entry-assigned" aria-label={t('Tags vinculadas')}>
        {current.map(tag => {
          const pinned = manual(tag, page.id)
          const label = (!pinned ? t('Manter no cabeçalho') : tag.inlinePageIds?.includes(page.id) ?
            t('Manter só enquanto estiver no texto') : t('Remover desta nota')) + ' · ' + tagPath(tags, tag.id)
          return <TagChip key={tag.id} tagStyle={tagStyle} color={tag.color} label={tagPath(tags, tag.id)} disabled={busy}
            aria-label={label} title={label}
            onClick={() => void save({ type: 'assign', id: tag.id, pageId: page.id, assigned: !pinned })}>
            {pinned ? <X size={13} /> : <Pin size={13} />}
          </TagChip>
        })}
      </div>}
      <TagInput tags={tags} label={t('Nome ou caminho da tag')} value={path} busy={busy}
        change={value => { setError(''); setPath(value) }} choose={apply} />
      {editor && <label className="tag-entry-inline" title={t('O vínculo manual permanece mesmo se apagar a ocorrência no texto.')}>
        <input type="checkbox" checked={inText} disabled={busy || !canInsertTag(editor.state)}
          onChange={event => setInText(event.target.checked)} />{t('Inserir também no texto')}</label>}
      <div className="tag-entry-action">
        <label title={matching ? t('Cor da tag existente') : t('Escolher cor da nova tag')}>
          <input type="color" aria-label={t('Cor da nova tag')} value={proposed} disabled={!!matching || busy}
            onChange={e => setColor(e.target.value)} />{t('Cor')}</label>
        <button type="submit" className="primary" disabled={busy || !path.trim() || path.trim().endsWith('/') || already}>
          {already ? t('Já adicionada') : matching ? t('Adicionar à nota') : t('Criar e adicionar')}
        </button>
      </div>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={() => show({ type: 'tagManager' })} disabled={busy}>{t('Gerenciar tags…')}</button>
        <button type="button" onClick={close} disabled={busy}>{t('Concluir')}</button>
      </div>
    </form>
  </Dialog>
}

type Row = { item: TreeItem; name: string; path: string; trashId?: string }

export function TagNotes({ tag, tags, items, api, close, show, open, trash, search, readOnly }: {
  tag: Tag; tags: Tag[]; items: TreeItem[]; api: DesktopAPI; close(): void; show: Show
  readOnly?: boolean
  open(item: TreeItem): void; trash(id: string): void; search(id: string): void
}) {
  const [descending, setDescending] = useState(false)
  const [filter, setFilter] = useState('')
  const [archived, setArchived] = useState<Row[]>([])
  const [error, setError] = useState('')
  const { rows, missing } = useMemo(() => {
    const nodes = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    const rows: Row[] = [], missing: string[] = []
    for (const id of tag.pageIds) {
      const item = nodes.get(id)
      if (!item) { missing.push(id); continue }
      const parent = item.parentId && nodes.get(item.parentId)
      rows.push({ item, name: labels.get(id) ?? item.name,
        path: parent ? itemPathLabel(parent, nodes, labels, ' › ') : t('Raiz da biblioteca') })
    }
    return { rows, missing }
  }, [tag, items])
  useEffect(() => {
    let active = true
    setArchived([])
    setError('')
    async function lookup() {
      const list: Row[] = []
      for (const id of missing) {
        if (!active) return
        const info = await api.linkTargetInfo(id)
        if (info.state === 'trash') list.push({ item: info.item, name: info.item.name, path: info.path, trashId: info.entry.id })
      }
      if (active) setArchived(list)
    }
    void lookup().catch(err => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [api, missing])
  const term = searchable(filter.trim())
  const visible = [...rows, ...archived].filter(row => searchable(row.path + ' ' + row.name).includes(term))
    .sort((a, b) => (order.compare(a.name, b.name) || order.compare(a.path, b.path)) * (descending ? -1 : 1))
  return <Dialog title={tagPath(tags, tag.id)} close={close} dismissOnBackdrop>
    <div className="link-library tag-notes">
      <header>
        <h3><TagGlyph style={{ color: tag.color }} /> {t('Notas com esta tag ({0})', tag.pageIds.length)}</h3>
        <Tool label={t('Combinar tags na busca')} onClick={() => search(tag.id)}><ArrowUpRight /></Tool>
        {!readOnly && <>
          <Tool label={t('Editar tag')} onClick={() => show({ type: 'tagManager', id: tag.id })}><Pencil /></Tool>
          <Tool label={t('Gerenciar tags')} onClick={() => show({ type: 'tagManager' })}><Settings2 /></Tool>
        </>}
        <AlphabeticalOrder descending={descending} toggle={() => setDescending(!descending)} />
      </header>
      <input type="search" aria-label={t('Filtrar notas por título ou caminho')} placeholder={t('Filtrar por título ou caminho')}
        value={filter} onChange={e => setFilter(e.target.value)} />
      {error && <p role="alert">{error}</p>}
      {!visible.length && <p role="status">{tag.pageIds.length ? t('Nenhum resultado.') : t('Esta tag ainda não tem notas.')}</p>}
      <ul className="link-browser-list link-rows">
        {visible.map(row => <li key={row.item.id}>
          <button type="button" className="link-result" onClick={() => row.trashId ? trash(row.trashId) : open(row.item)}>
            {row.trashId ? <Trash2 /> : <LibraryIcon item={row.item} />}
            <span><strong>{row.name}</strong><small>{row.trashId && (t('Lixeira ·') + ' ')}{row.path}</small></span>
          </button>
        </li>)}
      </ul>
    </div>
  </Dialog>
}
