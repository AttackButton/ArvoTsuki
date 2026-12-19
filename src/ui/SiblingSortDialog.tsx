import { t } from '../i18n'
import { useMemo, useState } from 'react'
import { BookOpen } from 'lucide-react'
import type { SortGrouping, SortOptions, SortOrder, TreeItem } from '../shared/api'
import { sortSiblingItems } from '../shared/sorting'
import { Dialog } from './Controls'
import { LibraryIcon } from './LibraryIcon'

export interface SiblingSortTarget {
  parentId: string | null
  path: string
  level: number
  kind: TreeItem['kind']
  siblings: TreeItem[]
}

function OrderField({
  label,
  value,
  change,
}: {
  label: string
  value: SortOrder
  change: (order: SortOrder) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => change(event.target.value as SortOrder)}>
        <option value="keep">{t('Manter ordem atual')}</option>
        <option value="asc">A → Z</option>
        <option value="desc">Z → A</option>
      </select>
    </label>
  )
}

export function SiblingSortDialog({
  target,
  busy,
  error,
  submit,
  close,
}: {
  target: SiblingSortTarget
  busy: boolean
  error: string
  submit: (options: SortOptions) => void
  close: () => void
}) {
  const [notebooks, setNotebooks] = useState<SortOrder>(target.kind === 'notebook' ? 'asc' : 'keep')
  const [pages, setPages] = useState<SortOrder>(target.kind === 'page' ? 'asc' : 'keep')
  const [grouping, setGrouping] = useState<SortGrouping>('keep')
  const hasNotebooks = target.siblings.some((item) => item.kind === 'notebook')
  const hasPages = target.siblings.some((item) => item.kind === 'page')
  const preview = useMemo(
    () => sortSiblingItems(target.siblings, { notebooks, pages, grouping }),
    [target.siblings, notebooks, pages, grouping],
  )
  const unchanged = preview.every((item, index) => item.id === target.siblings[index].id)
  const visibleItems = preview.slice(0, 4)
  const remaining = preview.length - visibleItems.length
  return (
    <Dialog title={t('Ordenar irmãos')} close={close}>
      <form
        className="sort-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !unchanged) submit({ notebooks, pages, grouping })
        }}
      >
        <div className="sort-fields">
          <p className="sort-context">
            <strong>{target.path}</strong>
            <span>{t('Nível {0}', target.level)}</span>
          </p>
          <div className="sort-orders">
            {hasNotebooks && (
              <OrderField label={t('Ordem dos cadernos')} value={notebooks} change={setNotebooks} />
            )}
            {hasPages && (
              <OrderField label={t('Ordem das notas')} value={pages} change={setPages} />
            )}
          </div>
          {hasPages && hasNotebooks && (
            <label>
              {t('Posição dos cadernos e notas')}<select
                value={grouping}
                onChange={(event) => setGrouping(event.target.value as SortGrouping)}
              >
                <option value="keep">{t('Manter posições')}</option>
                <option value="notebooks-first">{t('Cadernos primeiro')}</option>
                <option value="pages-first">{t('Notas primeiro')}</option>
              </select>
            </label>
          )}
          <h3 className="sort-preview-heading">{t('Prévia da ordem')}</h3>
          <ol className="sort-preview" aria-label={t('Prévia da ordem')}>
            {visibleItems.map((item) => (
              <li key={item.id}>
                <LibraryIcon item={item} standard={BookOpen} label={item.kind === 'page' ? t('Nota') : t('Caderno')} />
                {item.name}
              </li>
            ))}
          </ol>
          {remaining > 0 && (
            <span className="sort-preview-more" role="img" aria-label={remaining === 1 ? t('Mais 1 item') : t('Mais {0} itens', remaining)}>⋮</span>
          )}
          {unchanged && <p className="pref-note sort-unchanged">{t('Os itens já estão nesta ordem.')}</p>}
          {error && <p role="alert" className="danger">{error}</p>}
        </div>
        <div className="dialog-actions">
          <button type="button" className="cancel" disabled={busy} onClick={close}>{t('Cancelar')}</button>
          <button type="submit" disabled={busy || unchanged} className="primary">{t('Ordenar')}</button>
        </div>
      </form>
    </Dialog>
  )
}
