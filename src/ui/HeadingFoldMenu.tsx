import { useLayoutEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import { setHeadingFolds, type HeadingFoldLevel } from '../editor/heading-fold'
import { t } from '../i18n'
import './heading-fold-menu.css'

export function HeadingFoldMenu({ editor, levels }: { editor: Editor; levels: HeadingFoldLevel[] }) {
  const collapseAll = useRef<HTMLButtonElement>(null)
  const expandAll = useRef<HTMLButtonElement>(null)
  const nextFocus = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    // The command just invoked becomes disabled. Keep arrow keys and Escape
    // working inside the popup, including when the editor is read-only.
    nextFocus.current?.focus({ preventScroll: true })
    nextFocus.current = null
  }, [levels])
  const setAll = (collapse: boolean) => {
    nextFocus.current = collapse ? expandAll.current : collapseAll.current
    setHeadingFolds(editor.view, 'all', collapse)
  }
  return <div className="heading-fold-menu">
    <h3>{t('Títulos da nota')}</h3>
    <div className="heading-fold-actions">
      <button type="button" ref={collapseAll} disabled={levels.every(row => row.closed === row.total)}
        onClick={() => setAll(true)}>
        <ChevronsDownUp aria-hidden="true" />{t('Recolher todos')}
      </button>
      <button type="button" ref={expandAll} disabled={levels.every(row => !row.closed)}
        onClick={() => setAll(false)}>
        <ChevronsUpDown aria-hidden="true" />{t('Expandir todos')}
      </button>
    </div>
    <div className="heading-fold-row heading-fold-labels" aria-hidden="true">
      <span>{t('Nível')}</span><span>{t('Recolhidos')}</span><span>{t('Ação')}</span>
    </div>
    {levels.map(({ level, total, closed }) => {
      const collapse = closed < total
      const Icon = collapse ? ChevronsDownUp : ChevronsUpDown
      return <button type="button" key={level} className="heading-fold-row"
        aria-label={collapse ? t('Recolher H{0}', level) : t('Expandir H{0}', level)}
        aria-description={t('Recolhidos') + ' ' + closed + ' / ' + total}
        onClick={() => setHeadingFolds(editor.view, level, collapse)}>
        <strong>H{level}</strong>
        <span>{closed} / {total}</span>
        <span className="heading-fold-action">
          <Icon aria-hidden="true" />
          <span className="stable-tool-label" data-labels={[t('Recolher'), t('Expandir')].join('\n')}>
            {collapse ? t('Recolher') : t('Expandir')}
          </span>
        </span>
      </button>
    })}
    <p>{t('Alterar um nível mantém os outros como estão, inclusive dentro de seções recolhidas.')}</p>
  </div>
}
