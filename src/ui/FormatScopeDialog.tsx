import { t } from '../i18n'
import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { TreeItem } from '../shared/api'
import { namesakeLabels, pagesInTabOrder } from '../shared/tree'
import { TEXT_CASE_LABELS } from '../editor/text-case'
import { sizeChoices, type SizeChoice } from '../editor/page-media-sizes'
import { Dialog } from './Controls'
import { LibraryLocations } from './LibraryLocations'
import { ObjectTypeFilters, sizeMenuTitle } from './ObjectTypeFilters'
import { itemPathLabel, notebookPath, trail } from './Library'
import type { FormatOperation, FormatScope } from './format-pages'

export function FormatScopeDialog({ operation, items, page, openPageIds, selected, editor, busy, progress, close, apply }: {
  operation: FormatOperation; items: TreeItem[]; page?: TreeItem; openPageIds: string[]; selected: string[]; editor: Editor | null
  busy: boolean; progress: string; close(): void; apply(operation: FormatOperation, scope: FormatScope, pages: TreeItem[]): void
}) {
  const cleanup = operation.kind === 'blankLines'
  const path = useMemo(() => trail(items, page?.parentId ?? null), [items, page?.parentId])
  const hasSelection = editor && !editor.state.selection.empty && editor.state.selection.ranges.some(range => range.$to.pos > range.$from.pos)
  const [scope, setScope] = useState<FormatScope>(!page ? 'custom' : cleanup ? 'page' :
    operation.kind === 'case' ? (hasSelection ? 'selection' : 'lines') : (page.parentId ? 'folder' : 'page'))
  const [choice, setChoice] = useState<SizeChoice>('choice' in operation ? operation.choice : 'minWidth')
  const [types, setTypes] = useState(typeof operation.kind === 'string' ? undefined : operation.kind)
  // The tree normally highlights the current page even without an explicit pick.
  const [ids, setIds] = useState(selected.length > 1 || (cleanup && selected[0] !== page?.id) ? selected : [])
  const title = cleanup ? t('Apagar linhas em branco') : operation.kind === 'case' ? TEXT_CASE_LABELS[operation.mode] :
    sizeMenuTitle(operation.kind)
  const selectedNotes = useMemo(() => {
    const picked = new Set(selected)
    return items.filter(item => item.kind === 'page' && picked.has(item.id))
  }, [items, selected])
  const pages = useMemo(() => {
    if (scope === 'page' || scope === 'lines' || scope === 'selection') return page ? [page] : []
    if (scope === 'selected') return selectedNotes
    const allPages = items.filter(item => item.kind === 'page')
    if (cleanup && scope === 'folder') return allPages.filter(item => item.parentId === page?.parentId)
    if (scope === 'tabs') return pagesInTabOrder(allPages, openPageIds)
    if (scope === 'library') return allPages
    const byId = new Map(items.map(item => [item.id, item]))
    const targets = new Set(scope === 'custom' ? ids : [scope === 'folder' ? page?.parentId : path[0]?.id])
    return allPages.filter(item => {
      let node: TreeItem | undefined = item
      while (node) {
        if (targets.has(node.id)) return true
        node = node.parentId ? byId.get(node.parentId) : undefined
      }
      return false
    })
  }, [scope, items, page, path, ids, openPageIds, cleanup, selectedNotes])
  const notePaths = useMemo(() => {
    if (scope !== 'selected') return []
    const byId = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return selectedNotes.map(note => itemPathLabel(note, byId, labels, ' › '))
  }, [scope, items, selectedNotes])
  return <Dialog title={title} close={close}>
    <form onSubmit={e => {
      e.preventDefault()
      if (pages.length && !busy && types?.length !== 0)
        apply('choice' in operation ? { kind: types ?? operation.kind, choice } : operation, scope, pages)
    }}>
      <fieldset disabled={busy} className="format-scope-fields">
        {'choice' in operation && <label>{t('Ajuste')}
          <select value={choice} onChange={e => setChoice(e.target.value as SizeChoice)}>
            {(Object.keys(sizeChoices) as SizeChoice[]).map(key => <option key={key} value={key}>{sizeChoices[key]}</option>)}
          </select>
        </label>}
        {types && <ObjectTypeFilters selected={types} change={setTypes} />}
        <label>{t('Aplicar em')}
          <select value={scope} onChange={e => setScope(e.target.value as FormatScope)}>
            {operation.kind === 'case' && <>
              <option value="selection" disabled={!hasSelection}>{t('Caracteres selecionados')}</option>
              <option value="lines">{t('Linhas da seleção ou linha atual')}</option>
            </>}
            <option value="page" disabled={!page}>{t('Nota atual')}</option>
            {cleanup ? <>
              <option value="folder" disabled={!page?.parentId}>{t('Caderno da nota atual')}</option>
              <option value="selected" disabled={!selectedNotes.length}>{t('Notas selecionadas')}</option>
            </> : <>
              <option value="tabs" disabled={!openPageIds.length}>{t('Abas abertas')}</option>
              <option value="folder" disabled={!page?.parentId}>{t('Pasta atual e subpastas')}</option>
              <option value="notebook" disabled={!page?.parentId}>{t('Caderno principal e subcadernos')}</option>
              <option value="library">{t('Biblioteca inteira')}</option>
            </>}
            <option value="custom">{t('Escolher notas e cadernos…')}</option>
          </select>
        </label>
        {cleanup && scope === 'page' && <p className="format-target-path">{page?.name}</p>}
        {cleanup && scope === 'custom' && <p className="format-target-path">{t('Marcar um caderno inclui todas as notas dos subcadernos.')}</p>}
        {scope === 'custom' && <LibraryLocations label={t('Notas e cadernos')} items={items} selected={ids} change={setIds} />}
        {scope === 'selected' && <ul className="format-target-path selected-note-paths">
          {notePaths.map((name, i) => <li key={selectedNotes[i].id}>{name}</li>)}
        </ul>}
        {(scope === 'folder' || scope === 'notebook') && <p className="format-target-path">
          {notebookPath(items, scope === 'folder' ? path : path.slice(0, 1), ' › ')}
          {cleanup && ' ' + t('(sem subcadernos)')}
        </p>}
        {cleanup && <p className="cleanup-description">{t('Apaga linhas vazias ou só com espaços, mesmo recuadas. Mantém linhas com marcadores e caixas de tarefa.')}</p>}
      </fieldset>
      <p role="status">{busy ? progress || t('Aplicando…') : pages.length + (pages.length === 1 ? ' ' + t('nota no alcance') : ' ' + t('notas no alcance'))}</p>
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close} disabled={busy}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy || !pages.length || types?.length === 0}>{cleanup ? t('Apagar') : t('Aplicar')}</button>
      </div>
    </form>
  </Dialog>
}
