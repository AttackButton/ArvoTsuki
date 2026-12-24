import { t } from '../i18n'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import type { Preferences, TreeItem } from '../shared/api'
import type { Tag } from '../shared/tags'
import type { HeaderIndex } from '../shared/header-index'
import { searchable } from '../shared/search-text'
import { isItemName } from '../shared/tree'
import { libraryDestination, noteLink } from '../shared/note-link'
import { linkNoteParent } from '../shared/link-note-folder'
import { safeLink } from '../editor/schema'
import { convertWebLinksToText } from '../editor/selection-web-links'
import { webAddress } from '../shared/web-links'
import { editingLinkRange, finishBracketLink, insertLabeledLinks, type EntryRange, type LinkQuery } from '../editor/link-entry'
import { Dialog } from './Controls'
import { useFloatingRef } from './motion'
import { LinkRows, LinkScopes, itemHref, useMatches, useLinkChoices, useLinkScope, type LinkChoice, type ScopeOptions } from './LinkPicker'
import { hasChoice, linkQuery, matchedChoices } from './link-search'
import { ensureHeadingLinks, listPageHeadings } from './heading-links'
import type { PageEditContext } from './page-edit'
import { useTypingLink } from './useTypingLink'
import { SuggestionCycle } from './SuggestionCycle'
import './link-composer.css'

export type LinkForm = { type: 'link'; aliasAt?: number }
interface Props {
  editor: Editor
  page: TreeItem
  items: TreeItem[]
  tags: Tag[]
  headers?: HeaderIndex
  prefs: Preferences
  form?: LinkForm
  blocked: boolean
  context: PageEditContext
  createNote: (name: string, parent: string | null) => Promise<TreeItem>
  reserveNoteLink: (name: string) => Promise<{ id: string; name: string }>
  notify: (error: unknown) => void
  changeAlias: (id: string, name: string, remove: boolean) => Promise<void>
  operation: (delta: 1 | -1) => void
  isCurrent: () => boolean
  checkTargets: (ids: string[]) => Promise<void>
  closeForm: () => void
}
export function LinkComposer(props: Props) {
  const choices = useLinkChoices(props.items, props.prefs.linkTargetAliases, props.tags, props.headers)
  const fields = useLinkScope(choices, props.headers)
  function finish(query: LinkQuery) {
    const name = query.term.trim()
    if (!name || safeLink(name)) return true
    const search = linkQuery(name, fields.scope)
    if (name.includes('#') || !fields.scope.name || search.explicitHeaders)
      return !matchedChoices(choices, search).length
    if (!isItemName(name)) return true
    const term = searchable(name)
    const exact = choices.filter(choice => choice.names.includes(term))
    // A tag or header value can refer to more than one note, even after ]].
    if (exact.length > 1 || (!exact.length && hasChoice(choices, name, { ...fields.scope, name: false }))) return false
    props.operation(1)
    void finishBracketLink(props.editor, query, async () => {
      if (exact.length) {
        await props.checkTargets([exact[0].item.id])
        return props.isCurrent() ? itemHref(exact[0].item) : null
      }
      const target = await props.reserveNoteLink(name)
      return props.isCurrent() ? noteLink(target.id) : null
    }).catch(props.notify).finally(() => props.operation(-1))
    return true
  }
  const { query, dismiss } = useTypingLink(props.editor, choices, fields.scope, props.prefs.linkSuggestionsExplicit,
    props.prefs.linkSuggestionsProse, props.blocked || !!props.form, finish, props.prefs.enableMath)
  if (props.blocked || (!props.form && !query)) return null
  return <Composer key={props.form ? 'dialog-' + props.form.aliasAt : 'typing-' + query!.from + '-' + query!.explicit}
    {...props} fields={fields} choices={choices} typing={props.form ? undefined : query} close={props.form ? props.closeForm : dismiss} />
}

function Composer({ editor, page, items, prefs, form, fields, choices, typing, close, createNote, reserveNoteLink, changeAlias, context, isCurrent, operation, checkTargets }:
  Props & { fields: ScopeOptions; choices: LinkChoice[]; typing?: LinkQuery; close: () => void }) {
  const [initial] = useState(() => editingLinkRange(editor.state, form?.aliasAt))
  const originalLabel = useMemo(() => typing ? '' : editor.state.doc.textBetween(initial.from, initial.to, '\n', '\uFFFC'),
    [editor, initial, !!typing])
  const image = !typing && initial.to === initial.from + 1 && editor.state.doc.nodeAt(initial.from)?.type.name === 'image'
  const aliasMode = form?.aliasAt !== undefined
  const [address, setAddress] = useState(initial.href ?? '')
  const [label, setLabel] = useState(image ? '' : originalLabel)
  const [search, setSearch] = useState('')
  const [marked, setMarked] = useState<LinkChoice[]>([])
  const [chosen, setChosen] = useState<LinkChoice>()
  const [saveName, setSaveName] = useState(false)
  const [showLabel, setShowLabel] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [parent, setParent] = useState(() => linkNoteParent(page, items, prefs.linkNoteFolder) ?? '')
  const created = useRef<TreeItem | undefined>(undefined)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [cursor, setCursor] = useState<{ term: string; index: number }>()
  const term = typing?.term ?? search
  const { rows, loading, explicitHeaders, error: searchError } = useMatches(choices, term, page.id, context, fields.scope)
  const newTarget = fields.scope.name && !explicitHeaders && (!!typing?.explicit || (!!form && !aliasMode)) && isItemName(term.trim()) && !term.includes('#') &&
    !rows.some(row => row.names.includes(searchable(term.trim())))
  const canCreate = newTarget && !!typing
  const canReserve = newTarget && !marked.length && !safeLink(term.trim())
  const [pagination, setPagination] = useState({ term: '', count: 40 })
  const count = pagination.term === term ? pagination.count : 40
  const visibleRows = rows.slice(0, count)
  const more = rows.length > count
  const createIndex = visibleRows.length + Number(more)
  const reserveIndex = createIndex + Number(canCreate)
  const max = reserveIndex + Number(canReserve)
  const autoSelect = typing?.explicit ? !typing.closed : canReserve && !address && !rows.length
  const highlight = cursor?.term === term ? Math.min(cursor.index, max - 1) : autoSelect && max ? 0 : -1
  const popupId = useId()
  const box = useRef<HTMLDivElement>(null)
  const attachBox = useFloatingRef(box)
  const [style, setStyle] = useState<CSSProperties>({})
  const currentRange: EntryRange = typing ?? initial
  const selected = marked.length ? marked : chosen ? [chosen] : []
  const currentItem = selected.length === 1 ? selected[0].item :
    !selected.length ? choices.find(choice => choice.item.id === libraryDestination(address)?.id)?.item : undefined
  const destination = libraryDestination(address)
  const pendingName = destination?.kind === 'note' && !selected.length && !currentItem ? prefs.pendingNoteLinks[destination.id] : undefined
  const maySaveAlias = currentItem && selected.length <= 1 && !selected[0]?.heading && !(destination && 'anchorId' in destination)
  const displayedError = error || searchError
  const cancel = () => { if (!locked.current) { close(); editor.view.focus() } }

  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    operation(1)
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { operation(-1); locked.current = false; if (mounted.current) setBusy(false) }
  }
  async function insert(selection: LinkChoice[], extra?: { created: TreeItem } | { reserve: string }) {
    // An anchor can be written in the origin itself while destinations resolve.
    let { from, to } = currentRange
    const before = editor.state.doc.slice(from, to)
    const track = ({ transaction: tr }: { transaction: Transaction }) => {
      if (tr.docChanged) {
        if (from === to) { from = to = tr.mapping.map(to) }
        else { from = tr.mapping.map(from, 1); to = tr.mapping.map(to, -1) }
      }
    }
    editor.on('transaction', track)
    try {
      const links = []
      const pending = !!pendingName || !!extra && 'reserve' in extra
      if (extra && 'reserve' in extra) {
        const target = await reserveNoteLink(extra.reserve)
        links.push({ href: noteLink(target.id), label: target.name })
      } else if (extra) links.push({ href: itemHref(extra.created), label: extra.created.name })
      else {
        const byPage = new Map<string, LinkChoice[]>()
        for (const choice of selection) if (choice.heading) {
          const group = byPage.get(choice.item.id) ?? []
          group.push(choice)
          byPage.set(choice.item.id, group)
        }
        const headingUrls = new Map<string, string>()
        for (const group of byPage.values()) {
          const urls = await ensureHeadingLinks(context, group[0].item, group.map(choice => choice.heading!))
          group.forEach((choice, index) => headingUrls.set(choice.key, urls[index]))
        }
        for (const choice of selection) links.push({ href: headingUrls.get(choice.key) ?? itemHref(choice.item), label: choice.name })
      }
      if (!links.length) {
        const href = address.trim()
        if (!safeLink(href)) throw Error(t('Informe um endereço HTTP, HTTPS, mailto ou um destino da biblioteca.'))
        let name = currentItem?.name ?? pendingName ?? href
        const target = libraryDestination(href)
        if (target?.kind === 'heading' && currentItem && !label.trim())
          name = (await listPageHeadings(context, currentItem)).find(h => h.anchorId === target.anchorId)?.label ?? name
        if (target?.kind === 'table' && currentItem) name = t('Tabela · {0}', currentItem.name)
        links.push({ href, label: name })
      }
      if (links.length === 1 && label.trim()) links[0].label = label
      if (!pending) await checkTargets(links.flatMap(link => {
        const target = libraryDestination(link.href)
        return target ? [target.id] : []
      }))
      if (!mounted.current || !isCurrent()) throw Error(t('A nota de origem já não está ativa.'))
      const aliasTarget = libraryDestination(links[0].href)
      if (!pending && links.length === 1 && saveName && label.trim() && aliasTarget && !('anchorId' in aliasTarget))
        await changeAlias(aliasTarget.id, label.trim(), false)
      if (!mounted.current || editor.isDestroyed || !isCurrent() || to < from || to > editor.state.doc.content.size ||
        !before.eq(editor.state.doc.slice(from, to))) throw Error(t('O trecho de origem mudou. Selecione-o novamente.'))
      const keepCursor = pending && !!typing && (!editor.state.selection.empty || editor.state.selection.from !== to)
      if (!insertLabeledLinks(editor, { from, to }, links, keepCursor)) throw Error(t('Não foi possível inserir o link nesse trecho.'))
      close()
    } finally { editor.off('transaction', track) }
  }
  function choose(choice: LinkChoice) {
    if (typing) void run(() => insert([choice]))
    else { setChosen(choice); setMarked([]); setAddress(choice.heading ? '' : itemHref(choice.item)); setError('') }
  }
  function toggle(choice: LinkChoice) {
    setMarked(current => current.some(row => row.key === choice.key)
      ? current.filter(row => row.key !== choice.key) : [...current, choice])
  }
  function startCreation() {
    setNewName(term.trim()); setCreating(true); setError('')
  }
  function insertPending() {
    void run(() => insert([], { reserve: term.trim() }))
  }
  function keyboard(event: KeyboardEvent) {
    if (event.isComposing || editor.view.composing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); return }
    if (locked.current) return
    if (event.key === 'Enter' && typing && highlight < 0) {
      close()
      return
    }
    if (event.key === 'Tab' && typing && (typing.explicit || highlight >= 0) && box.current && event.target === editor.view.dom) {
      event.preventDefault(); event.stopImmediatePropagation(); box.current.querySelector<HTMLElement>('input:enabled,select:enabled,button:enabled')?.focus(); return
    }
    if (!max || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && (event.key !== 'Enter' || highlight < 0))) return
    if (highlight < 0 && event.key === 'ArrowUp') return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Enter') {
      if (more && highlight === visibleRows.length) setPagination({ term, count: count + 40 })
      else if (canCreate && highlight === createIndex) startCreation()
      else if (canReserve && highlight === reserveIndex) insertPending()
      else if (visibleRows[highlight]) choose(visibleRows[highlight])
    } else setCursor({ term, index: (highlight + (event.key === 'ArrowDown' ? 1 : -1) + max) % max })
  }
  const events = useRef({ keyboard, cancel })
  events.current = { keyboard, cancel }
  useLayoutEffect(() => {
    if (!typing || creating) return
    const dom = editor.view.dom
    const key = (e: KeyboardEvent) => { if (e.target === dom) events.current.keyboard(e) }
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const blur = (e: FocusEvent) => {
      if (e.target !== dom && !box.current?.contains(e.target as Node)) close()
    }
    dom.setAttribute('aria-controls', popupId)
    dom.setAttribute('aria-autocomplete', 'list')
    const description = dom.getAttribute('aria-describedby')
    dom.setAttribute('aria-describedby', [description, popupId + '-keys'].filter(Boolean).join(' '))
    dom.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', blur)
    return () => {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-autocomplete')
      if (description) dom.setAttribute('aria-describedby', description)
      else dom.removeAttribute('aria-describedby')
      dom.removeEventListener('keydown', key, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', blur)
    }
  }, [editor, !!typing, creating, close, popupId])
  useLayoutEffect(() => {
    if (!typing || creating) return
    const place = () => {
      if (editor.isDestroyed) return
      const caret = editor.view.coordsAtPos(Math.min(typing.to, editor.state.doc.content.size))
      const below = window.innerHeight - caret.bottom - 12
      setStyle({ left: Math.max(6, Math.min(caret.left, window.innerWidth - 354)),
        top: below >= 200 ? caret.bottom + 5 : undefined,
        bottom: below < 200 ? Math.max(4, window.innerHeight - caret.top + 4) : undefined,
        maxHeight: Math.max(100, below < 200 ? caret.top - 12 : below) })
    }
    place()
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) place() }
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', place)
    return () => { document.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', place) }
  }, [editor, typing, creating])
  useEffect(() => { box.current?.querySelector('.highlighted')?.scrollIntoView({ block: 'nearest' }) }, [highlight, term])

  const activeChoice = visibleRows[highlight]
  const activeLabel = activeChoice
    ? (activeChoice.heading ? t('Título') : activeChoice.item.kind === 'notebook' ? t('Caderno') : t('Nota')) + ' · ' + activeChoice.path
    : more && highlight === count ? t('Mostrar mais destinos') : canCreate && highlight === createIndex ? t('Criar nota')
    : canReserve && highlight === reserveIndex ? t('Inserir link pendente') : ''
  const allowTypingName = marked.length ? marked.length === 1 && !marked[0].heading : activeChoice && !activeChoice.heading
  const results = <>
    <LinkScopes {...fields} explicitHeaders={explicitHeaders} refocus={typing ? () => editor.view.focus() : undefined} setScope={scope => {
      fields.setScope(scope); setCursor(undefined); setPagination({ term, count: 40 })
    }} />
    <span className="link-completion-sr" role="status" aria-atomic="true">{activeLabel}</span>
    <LinkRows keepFocus={!!typing} rows={visibleRows} marked={marked} highlight={highlight} toggle={toggle} choose={choose} />
    {more && <button type="button" className={highlight === count ? 'highlighted' : ''}
      onClick={() => setPagination({ term, count: count + 40 })}>{t('Mostrar mais destinos')}</button>}</>
  const pendingAction = canReserve && <button type="button" aria-label={t('Inserir link pendente')} disabled={busy}
    aria-description={t('A nota será criada ao abrir o link.')}
    className={'link-pending-action' + (highlight === reserveIndex ? ' highlighted' : '')} onClick={insertPending}>
    {t('Inserir link pendente')}<small>{t('A nota será criada ao abrir o link.')}</small>
  </button>
  const labelInput = <label>{t('Texto exibido')}<input value={label} placeholder={chosen?.name ?? currentItem?.name ?? pendingName ?? t('Nome do destino')}
    disabled={marked.length > 1} onChange={e => setLabel(e.target.value)} /></label>
  const remember = <label className="pref-check"><input type="checkbox" checked={saveName} disabled={!label.trim() || marked.length > 1}
    onChange={e => setSaveName(e.target.checked)} />{t('Usar também como nome alternativo nas buscas')}</label>
  const alert = displayedError && <p role="alert" className="danger">{displayedError}</p>
  if (creating) return <Dialog title={t('Criar nota e inserir link')} close={cancel}>
    <form onSubmit={e => {
      e.preventDefault()
      void run(async () => {
        if (!created.current) created.current = await createNote(newName.trim(), parent || null)
        await insert([], { created: created.current })
      })
    }}>
      <label>{t('Nome da nota')}<input required maxLength={200} value={newName} disabled={busy || !!created.current}
        onChange={e => setNewName(e.target.value)} /></label>
      <label>{t('Caderno')}<select value={parent} disabled={busy || !!created.current} onChange={e => setParent(e.target.value)}>
        <option value="">{t('Raiz da biblioteca')}</option>
        {choices.filter(choice => choice.item.kind === 'notebook').map(row => <option key={row.key} value={row.key}>{row.path}</option>)}
      </select></label>
      {alert}<div className="dialog-actions"><button type="button" className="cancel" disabled={busy} onClick={cancel}>{t('Cancelar')}</button>
        <button className="primary" disabled={busy || !isItemName(newName.trim())}>{created.current ? t('Inserir link') : t('Criar e inserir')}</button></div>
    </form>
  </Dialog>
  if (form) return <Dialog title={aliasMode ? t('Editar alias') : t('Inserir link')} close={cancel}>
    <form className="link-editor-form" onSubmit={e => { e.preventDefault(); void run(() => insert(selected)) }}>
      {!aliasMode && <>
        <label>{t('Endereço')}<input value={address} placeholder="https://…" onChange={e => {
          setAddress(e.target.value); setChosen(undefined); setMarked([])
        }} /></label>
        <label>{t('Pesquisar na biblioteca')}<input type="search" value={search}
          placeholder={fields.scope.headerKey !== undefined ? t('Campo ou valor do cabeçalho') :
            !fields.scope.name ? t('Tag ou caminho, como Estudos/Direito') :
            fields.scope.tags ? t('Nota, #tag, caderno ou Nota#Título') : t('Nota, caderno ou Nota#Título')}
          onKeyDown={e => keyboard(e.nativeEvent)} onChange={e => setSearch(e.target.value)} /></label>
        {results}
        {chosen?.heading && <p className="pref-note">{chosen.path}</p>}
        {!rows.length && <p className="pref-note">{loading ? t('Lendo títulos…') : t('Nenhum destino encontrado.')}</p>}
        {pendingAction}
      </>}
      {pendingName && <p className="pref-note">{t('Nota pendente · {0}', pendingName)}</p>}
      {!image && labelInput}
      {!image && maySaveAlias && remember}
      {currentItem && !!prefs.linkTargetAliases[currentItem.id]?.length && <details><summary>{t('Nomes alternativos nas buscas')}</summary>
        <ul className="link-names">{prefs.linkTargetAliases[currentItem.id].map(name => <li key={name}>
          <span>{name}</span><button type="button" disabled={busy} aria-label={t('Remover nome alternativo {0}', name)}
            onClick={() => void run(() => changeAlias(currentItem.id, name, true))}>{t('Remover')}</button>
        </li>)}</ul></details>}
      {alert}
      <div className="dialog-actions">
        {initial.href && !aliasMode && <button type="button" disabled={busy} onClick={() => {
          editor.chain().focus().setTextSelection(initial).run()
          if (!image && webAddress(initial.href!)) convertWebLinksToText(editor.state, editor.view.dispatch)
          else editor.commands.unsetLink()
          close()
        }}>{t('Remover link')}</button>}
        <button type="button" className="cancel" disabled={busy} onClick={cancel}>{t('Cancelar')}</button>
        <button className="primary" disabled={busy || (!selected.length && !address.trim())}>
          {marked.length ? t('Inserir links selecionados') : aliasMode ? t('Salvar') : t('Inserir')}
        </button>
      </div>
    </form>
  </Dialog>
  return <div ref={attachBox} id={popupId} className="link-completion" style={style} data-above={style.bottom != null ? '' : undefined}
    role="group" aria-label={t('Sugestões de links')}
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); cancel() } }}>
    <span className="link-completion-sr" id={popupId + '-keys'}>
      {typing?.explicit ? t('Use as setas para escolher e Enter para inserir.') : t('Seta para baixo seleciona uma sugestão. Enter insere a sugestão selecionada.')} {t('Esc fecha a lista.')}</span>
    {typing?.closed && <p className="pref-note">{fields.hasTags || explicitHeaders || fields.scope.headerKey !== undefined ?
      t('Escolha o destino do link.') : t('Há mais de um destino com este nome. Escolha pelo caminho.')}</p>}
    {results}
    {!rows.length && <p className="pref-note">{loading ? t('Lendo títulos…') : t('Nenhum destino encontrado.')}</p>}
    {canCreate && <button type="button" className={highlight === createIndex ? 'highlighted' : ''} disabled={busy}
      onClick={startCreation}>{t('Criar nota…')}</button>}
    {pendingAction}
    {typing?.explicit && !showLabel && <button type="button" onClick={() => setShowLabel(true)}>{t('Texto exibido…')}</button>}
    {showLabel && <>{labelInput}{allowTypingName && remember}</>}
    {!!marked.length && <button type="button" className="primary" disabled={busy} onClick={() => void run(() => insert(marked))}>
      {t('Inserir links selecionados ({0})', marked.length)}</button>}
    {alert}
    {typing?.explicit && !typing.closed && !busy && !marked.length && !label &&
      <SuggestionCycle editor={editor} query={typing} bindings={prefs.shortcuts}
        links tags={prefs.typedTags !== 'off'} math={prefs.enableMath} />}
  </div>
}
