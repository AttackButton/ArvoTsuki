import { t } from '../i18n'
import { editorBindings, shortcutLabel } from '../editor/shortcut-map'
import { ArrowDownToLine, ArrowRightToLine, ChevronLeft, Columns3, ListTree, Minus, Rows3, Settings2, Table2, TableProperties, Tags } from 'lucide-react'
import type { EditorView } from '@tiptap/pm/view'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { DesktopAPI } from '../shared/api'
import { clipboardTable, insertNestedTable, insertTableText } from '../editor/table-clipboard'
import { webAutoLinkEnabled } from '../editor/plain-web-links'
import { pasteTableAxis } from '../editor/table-match-clipboard'
import { tableTextBlocks, tableTextDefaults, type TableTextMode } from '../editor/table-to-text'
import { MenuItem } from './Controls'

export function TablePasteMenu({ api, view, close, back, backLabel, manual, customize, notify }: {
  api: DesktopAPI; view: EditorView; close: () => void; back: () => void; backLabel: string
  manual: (text?: string) => void; customize: (table: PMNode) => void; notify: (error: unknown) => void
}) {
  function paste(mode: TableTextMode | 'table' | 'row' | 'column' | 'nested') {
    close()
    if (view.isDestroyed || !view.editable) return
    view.focus()
    const { doc, selection } = view.state
    // Use the app's existing user-initiated native paste. The one-shot
    // listener expires before any new gesture, especially a later Ctrl+V.
    const controller = new AbortController()
    const { signal } = controller
    const timeout = window.setTimeout(() => {
      controller.abort()
      notify(t('Nenhuma tabela disponível para colar.'))
    }, 2000)
    signal.addEventListener('abort', () => window.clearTimeout(timeout))
    const stop = () => controller.abort()
    view.dom.addEventListener('blur', stop, { signal })
    view.dom.addEventListener('keydown', stop, { signal, capture: true })
    view.dom.ownerDocument.addEventListener('pointerdown', stop, { signal, capture: true })
    view.dom.addEventListener('paste', event => {
      stop()
      const data = event.clipboardData
      const valid = data && !view.isDestroyed && view.editable && doc === view.state.doc && selection.eq(view.state.selection)
      // Keep normal paste in charge of tables, including media and pasting
      // into an existing grid. Plain aligned text can use the PDF converter.
      if (valid && mode === 'table' && /<table\b/i.test(data.getData('text/html'))) return
      try {
        const table = valid && clipboardTable(data, selection.$from, mode !== 'table', webAutoLinkEnabled(view.state))
        if (table && mode === 'table') return
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!valid) return
        if (mode === 'table') return manual(data.getData('text/plain'))
        if (!table) return notify(t('Copie uma única tabela para usar esta opção.'))
        if (mode === 'nested') {
          if (!insertNestedTable(view, table)) notify(t('Posicione o cursor dentro de uma célula para colar a tabela interna.'))
          return
        }
        if (mode === 'row' || mode === 'column') {
          if (!pasteTableAxis(view, table, mode, event)) notify(t('Não há células para colar nesta posição.'))
          return
        }
        if (mode === 'custom') return customize(table)
        // A search result uses empty cells only to pad its shorter rows.
        const lines = mode === 'lines' && data.getData('text/html').includes('data-notarium-matches=')
        const blocks = tableTextBlocks(table, lines ? {
          ...tableTextDefaults('custom'), columnSeparator: '\n', rowSeparator: '\n', skipEmpty: true, keepFormatting: true,
        } : tableTextDefaults(mode))
        if (!insertTableText(view, blocks)) notify(t('Não há texto para colar nesta posição.'))
      } catch (error) {
        event.preventDefault()
        event.stopImmediatePropagation()
        notify(error)
      }
    }, { signal, capture: true })
    void api.pasteInNote().catch(error => { stop(); notify(error) })
  }
  // CellSelection.replace clears the remaining cells of a rectangle. Text
  // belongs at a caret, whereas the native paste can fill an entire grid.
  const cells = view.state.selection instanceof CellSelection
  return <div data-menu-step="forward" onKeyDown={event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); back() }
  }}>
    <MenuItem label={t('Colar como tabela')} shortcut={shortcutLabel('paste', view && editorBindings(view.state)) || undefined} icon={<Table2 />} onClick={() => paste('table')} />
    <MenuItem label={t('Colar como coluna')} icon={<Columns3 />} onClick={() => paste('column')} />
    <MenuItem label={t('Colar como linha')} icon={<Rows3 />} onClick={() => paste('row')} />
    {cellAround(view.state.selection.$from) && <MenuItem label={t('Colar como tabela interna')} icon={<TableProperties />}
      disabled={!view.state.selection.empty} title={t('Acrescentar a tabela copiada ao final desta célula.')}
      onClick={() => paste('nested')} />}
    <hr />
    <h3>{t('Colar como texto')}</h3>
    {cells && <h3>{t('Posicione o cursor em uma célula ou na nota.')}</h3>}
    <MenuItem disabled={cells} label={t('Separar por tabulação')} icon={<ArrowRightToLine />} onClick={() => paste('tabs')} />
    <MenuItem disabled={cells} label={t('Separar por travessão')} icon={<Minus />} onClick={() => paste('dash')} />
    <MenuItem disabled={cells} label={t('Uma célula por linha')} icon={<ArrowDownToLine />} onClick={() => paste('lines')} />
    <MenuItem disabled={cells} label={t('Lista hierárquica')} icon={<ListTree />} onClick={() => paste('list')} />
    <MenuItem disabled={cells} label={t('Usar cabeçalho como rótulo')} icon={<Tags />} onClick={() => paste('labels')} />
    <MenuItem disabled={cells} label={t('Personalizar…')} icon={<Settings2 />} onClick={() => paste('custom')} />
    <hr />
    <MenuItem label={t('Converter texto em tabela…')} icon={<TableProperties />} onClick={() => manual()} />
    <MenuItem label={backLabel} icon={<ChevronLeft />} onClick={back} />
  </div>
}
