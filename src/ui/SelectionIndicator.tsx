import { getLanguage, t } from '../i18n'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, Copy, Crosshair, FileInput, X } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import { revealHeadingPosition } from '../editor/heading-fold'
import { clearNoteSelection } from '../editor/line-selection'
import { objectKind } from '../editor/object-size'
import { selectionSummary, type SelectionSummary } from '../editor/selection-summary'
import type { TreeItem } from '../shared/api'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { anchorAt, Dialog, MenuItem, Popup, type Anchor } from './Controls'
import { ResizeMenu } from './ContextMediaActions'
import { itemPathLabel } from './Library'
import type { LibraryNotice } from './LibraryNotices'
import type { PageEditContext } from './page-edit'
import { DestinationSavedError, hasSelectedLines, transferSelection, type TransferMode } from './selection-transfer'
import { TableMergeActions } from './TableControls'
import './selection-indicator.css'

interface Props {
  editor: Editor
  source: TreeItem
  items: TreeItem[]
  context: PageEditContext
  notice: (notice: LibraryNotice) => void
}

type Draft = { mode: TransferMode; state: EditorState; count: number }

function TransferDialog({ source, items, context, draft, notice, close }: Omit<Props, 'editor'> & {
  draft: Draft; close: () => void
}) {
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error>()
  const mixed = useMemo(() => hasSelectedLines(draft.state), [draft])
  const [include, setInclude] = useState(mixed)
  const choices = useMemo(() => {
    const byId = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return items.filter(item => item.kind === 'page' && item.id !== source.id).map(item => {
      const path = itemPathLabel(item, byId, labels, ' › ')
      return { item, path, search: searchable(path).replaceAll('›', '/') }
    }).sort((a, b) => a.path.localeCompare(b.path, getLanguage(), { numeric: true }))
  }, [source.id, items])
  const term = searchable(query.trim()).replaceAll('›', '/')
  const visible = term ? choices.filter(page => page.search.includes(term)) : choices
  const selected = visible.find(page => page.item.id === target)
  const action = draft.mode === 'copy' ? t('Copiar') : t('Mover')
  const saved = error instanceof DestinationSavedError
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !selected || saved) return
    setBusy(true)
    setError(undefined)
    try {
      const count = await transferSelection(context, source, selected.item, draft.state, draft.mode, include)
      notice({ tone: 'move', message: t('{0} objetos {1} para “{2}”.', count, draft.mode === 'copy' ? t('copiados') : t('movidos'), selected.item.name) })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause : Error(String(cause)))
      setBusy(false)
    }
  }
  return <Dialog title={t('{0} objetos selecionados para nota', action)} close={() => { if (!busy) close() }} keepMarkerSelection>
    <form className="selection-transfer" onSubmit={submit} aria-busy={busy}>
      <p>{t('{0} {1} objetos para o final da nota escolhida.', action, draft.count)}</p>
      <input type="search" aria-label={t('Pesquisar notas de destino')} placeholder={t('Pesquisar notas de destino')}
        disabled={busy || saved} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="transfer-choices" role="radiogroup" aria-label={t('Notas de destino')}>
        {visible.map(({ item, path }) => <label key={item.id}>
          <input type="radio" name="destination" checked={target === item.id} disabled={busy || saved}
            onChange={() => setTarget(item.id)} />
          <span>{path}</span>
        </label>)}
        {!visible.length && <p>{choices.length ? t('Nenhuma nota encontrada.') : t('Nenhuma outra nota na biblioteca.')}</p>}
      </div>
      {mixed && <label className="pref-check">
        <input type="checkbox" checked={include} disabled={busy || saved} onChange={event => setInclude(event.target.checked)} />
        {t('Incluir também as linhas selecionadas')}</label>}
      {error && <p className="danger" role="alert">{error.message}</p>}
      <div className="dialog-actions">
        <button type="button" className={saved ? undefined : 'cancel'} disabled={busy} onClick={close}>{saved ? t('Fechar') : t('Cancelar')}</button>
        {!saved && <button type="submit" className="primary" disabled={!selected || busy}>{action}</button>}
      </div>
    </form>
  </Dialog>
}

function reveal(editor: Editor, summary: SelectionSummary, point: 'start' | 'end' | 'last') {
  const { view } = editor
  const pos = summary[point]
  revealHeadingPosition(view, pos)
  view.focus()
  const node = summary.kind !== 'lines' && view.nodeDOM(pos)
  if (node instanceof HTMLElement) {
    node.scrollIntoView({ block: 'center', inline: 'nearest' })
    return
  }
  const area = view.dom.closest<HTMLElement>('.paper-scroll')
  if (!area) return
  const caret = view.coordsAtPos(pos, point === 'end' ? -1 : 1)
  const box = area.getBoundingClientRect()
  area.scrollTop += (caret.top + caret.bottom - box.top - box.bottom) / 2
  const column = view.dom.getBoundingClientRect()
  if (caret.left < column.left || caret.right > column.right)
    view.dom.scrollLeft += (caret.left - column.left - column.width / 2) / (view.dom.currentCSSZoom || 1)
}

export function SelectionIndicator({ editor, notify, ...props }: Props & { notify: (message: string) => void }) {
  const subscribe = useCallback((change: () => void) => {
    editor.on('transaction', change)
    return () => { editor.off('transaction', change) }
  }, [editor])
  const selection = useSyncExternalStore(subscribe, () => editor.state.selection)
  const summary = useMemo(() => selectionSummary(editor.state), [editor, selection])
  const [menu, setMenu] = useState<Anchor>()
  const [draft, setDraft] = useState<Draft>()
  const arrow = useRef<HTMLButtonElement>(null)
  function jump(point: 'start' | 'end' | 'last') {
    setMenu(undefined)
    if (summary) reveal(editor, summary, point)
  }
  function transfer(mode: TransferMode) {
    setMenu(undefined)
    if (summary) setDraft({ mode, state: editor.state, count: summary.count })
  }
  function toggle() {
    setMenu(menu ? undefined : anchorAt(arrow.current!))
  }
  return <>
    {summary && <div className="selection-indicator" data-editor-toolbar-popup=""
      onMouseDown={event => event.preventDefault()} onContextMenu={event => { event.preventDefault(); toggle() }}>
      <button type="button" className="selection-count" onClick={() => jump('last')}
        aria-description={t('Ir ao último item selecionado')}>{summary.label}</button>
      <button type="button" ref={arrow} aria-label={t('Opções da seleção')} aria-expanded={!!menu}
        onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); toggle() } }}
        onClick={toggle}><ChevronDown aria-hidden size={14} /></button>
    </div>}
    {summary && menu && <Popup label={t('Opções da seleção')} at={menu} close={() => setMenu(undefined)}
      focusFirst trigger={arrow.current ?? undefined} keepMarkerSelection>
      {summary.kind === 'tables' && editor.isEditable && <TableMergeActions editor={editor} close={() => setMenu(undefined)} notify={notify} />}
      <MenuItem label={t('Ir ao início da seleção')} icon={<ArrowUpToLine />} onClick={() => jump('start')} />
      <MenuItem label={t('Ir ao final da seleção')} icon={<ArrowDownToLine />} onClick={() => jump('end')} />
      <MenuItem label={t('Ir ao último item selecionado')} icon={<Crosshair />} onClick={() => jump('last')} />
      {summary.kind === 'objects' && <>
        <hr />
        {editor.isEditable && summary.objects.filter(({ node }) => objectKind(node)).length >= 2 &&
          <ResizeMenu view={editor.view} close={() => setMenu(undefined)} />}
        <MenuItem label={t('Copiar objetos selecionados para nota…')} icon={<Copy />} onClick={() => transfer('copy')} />
        {editor.isEditable && <MenuItem label={t('Mover objetos selecionados para nota…')} icon={<FileInput />} onClick={() => transfer('move')} />}
      </>}
      <hr />
      <MenuItem label={t('Limpar seleção')} icon={<X />} shortcut="Esc" onClick={() => {
        setMenu(undefined)
        clearNoteSelection(editor.view)
        editor.view.focus()
      }} />
    </Popup>}
    {draft && <TransferDialog {...props} draft={draft} close={() => {
      setDraft(undefined)
      requestAnimationFrame(() => { if (!editor.isDestroyed && editor.view.dom.closest('.paper-scroll')) editor.view.focus() })
    }} />}
  </>
}
