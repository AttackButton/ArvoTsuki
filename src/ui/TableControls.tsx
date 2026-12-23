import { getLanguage, t } from '../i18n'
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { Editor } from '@tiptap/core'
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, splitCell } from '@tiptap/pm/tables'
import { groupCells, groupingOptions, toggleTableDividers } from '../editor/cell-appearance'
import { mergedCellCount } from '../editor/table-split'
import { Grid3x3, Link2 } from 'lucide-react'
import { canDuplicateAxis, duplicateAxis, insertAxis, tableAt, tableReference, type TableAxis, type TableReference, type TableWhere } from '../editor/table-structure'
import { clickedCell, deletionShortcutTarget, invertTableSelection, requestTableTool, selectTableObject, tableArea, tablePick, type TableTool } from '../editor/table-ranges'
import { insertionReference, replaceTableCells, tableDeletion } from '../editor/table-batch'
import { tableSizeActions } from '../editor/table-size-actions'
import type { TableExpansion } from '../editor/table-expand'
import { mergedTableSize, mergeSelectedTables, type MergeDirection } from '../editor/merge-tables'
import { selectedTablePositions } from '../editor/table-group-selection'
import { insertTableParagraph } from '../editor/table-paragraph'
import { tableLabels } from '../editor/table-shortcuts'
import { editorBindings, shortcutLabel } from '../editor/shortcut-map'
import { ArrowDownAZ, ArrowDownFromLine, ArrowRightLeft, ArrowUpFromLine, BetweenHorizontalStart, ChevronLeft, ChevronRight, Combine, CopyPlus, Grid2x2, IndentDecrease, IndentIncrease,
  Eraser, ListPlus, MoveHorizontal, MoveVertical, Pencil, RotateCcw, Scaling, Search, Split, TableCellsSplit, Columns3, PaintBucket, Rows3, Table2, Trash2 } from 'lucide-react'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { clearNoteSelection, clickedMarker, pickedLinePositions, selectedLines } from '../editor/line-selection'
import { DisjointTextSelection } from '../editor/disjoint-text-selection'
import { listKindAt } from '../editor/lists'
import { pageImageElement } from '../editor/sized-image-view'
import { Dialog, MenuItem, type Anchor } from './Controls'
import { alignmentControls, AlignmentMenu } from './AlignmentControls'
import { indentControls } from './indent-controls'
import { TaskCheckboxAction } from './TaskCheckboxAction'
import './table-controls.css'

export function InsertTableDialog({ editor, close }: { editor: Editor; close: () => void }) {
  const [rows, setRows] = useState('2')
  const [cols, setCols] = useState('2')
  const [header, setHeader] = useState(true)
  const [error, setError] = useState('')
  const valid = validTableSize(Number(rows), Number(cols))
  return (
    <Dialog title={t('Inserir tabela')} close={close}>
      <form onSubmit={event => {
        event.preventDefault()
        if (!valid) return
        if (editor.commands.insertTable({ rows: Number(rows), cols: Number(cols), withHeaderRow: header })) close()
        else setError(t('Não foi possível inserir a tabela nesta posição.'))
      }}>
        <div className="table-dimensions">
          <label>{t('Linhas')}<input type="number" min="1" max={TABLE_LIMITS.rows} step="1" required value={rows}
              onChange={event => { setRows(event.target.value); setError('') }} />
          </label>
          <label>{t('Colunas')}<input type="number" min="1" max={TABLE_LIMITS.columns} step="1" required value={cols}
              onChange={event => { setCols(event.target.value); setError('') }} />
          </label>
        </div>
        <label className="pref-check"><input type="checkbox" checked={header}
          onChange={event => setHeader(event.target.checked)} />{t('Usar a primeira linha como cabeçalho')}</label>
        {!valid && <p className="table-input-error" role="status">{t('Use de 1 a {0} linhas e de 1 a {1} colunas, com até', TABLE_LIMITS.rows, TABLE_LIMITS.columns)} {TABLE_LIMITS.cells.toLocaleString(getLanguage())} {t('células.')}</p>}
        {error && <p className="table-input-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
          <button type="button" onClick={() => {
            if (editor.commands.insertTable({ rows: 1, cols: 1, withHeaderRow: header })) close()
          }}>{t('Tabela rápida')}</button>
          <button type="submit" className="primary" disabled={!valid}>{t('Inserir')}</button>
        </div>
      </form>
    </Dialog>
  )
}

export function TableMergeActions({ editor, close, notify, standalone }: {
  editor: Editor; close: () => void; notify: (message: string) => void; standalone?: boolean
}) {
  const { state, view } = editor
  const positions = selectedTablePositions(state.selection)
  if (positions.length < 2) return null
  const tables = positions.map(pos => state.doc.nodeAt(pos)!)
  function action(direction: MergeDirection, label: string) {
    const { rows, columns } = mergedTableSize(tables, direction)
    const fits = validTableSize(rows, columns)
    const title = fits ? t('A tabela unida ficará no lugar da primeira selecionada.') :
      t('Limite de {0} linhas, {1} colunas e {2} células.', TABLE_LIMITS.rows, TABLE_LIMITS.columns, TABLE_LIMITS.cells.toLocaleString(getLanguage()))
    return <button type="button" className="menu-item" aria-label={label} title={title} disabled={!fits}
      onMouseDown={event => event.preventDefault()} onClick={() => {
        close()
        if (!mergeSelectedTables(view, state, direction)) notify(t('Não foi possível mesclar as tabelas selecionadas.'))
      }}>
      {direction === 'vertical' ? <Rows3 /> : <Columns3 />}{label}
      <span className="table-merge-size">{rows} × {columns}</span>
    </button>
  }
  return <>
    <h3>{t('{0} tabelas selecionadas', tables.length)}</h3>
    {action('vertical', t('Mesclar uma abaixo da outra'))}
    {action('horizontal', t('Mesclar lado a lado'))}
    <hr />
    {standalone &&
      <MenuItem label={t('Desmarcar tabelas')} icon={<Table2 />} onClick={() => { close(); clearNoteSelection(view); view.focus() }} />}
  </>
}

export function TableExpandActions({ target, close }: { target: TableExpansion; close: () => void }) {
  const row = target.axis === 'row'
  const icon = row ? <Rows3 /> : <Columns3 />
  const title = target.hasCursor ? undefined : t('Posicione o cursor em uma célula desta tabela.')
  function insert(where: TableWhere) {
    close()
    target.insert(where)
  }
  return <>
    <MenuItem label={row ? t('Adicionar linha ao final da tabela') : t('Adicionar coluna ao final da tabela')}
      icon={icon} hint={t('Clique')} onClick={() => insert('end')} />
    <MenuItem label={row ? t('Inserir linha abaixo') : t('Inserir coluna à direita')} icon={icon}
      hint={t('Shift+Clique')} title={title} disabled={!target.hasCursor} onClick={() => insert('after')} />
    <MenuItem label={row ? t('Inserir linha acima') : t('Inserir coluna à esquerda')} icon={icon}
      hint={t('Alt+Clique')} title={title} disabled={!target.hasCursor} onClick={() => insert('before')} />
  </>
}

type TableMenuProps = { editor: Editor; reference?: TableReference; close: () => void }

export function TableParagraphActions({ editor, reference, close }: TableMenuProps) {
  const { view, state } = editor
  const ref = reference ?? tableReference(state)
  const grid = ref && tableAt(state, ref)
  if (!ref || !grid) return null
  const { height, width } = grid.map
  const { tablePos } = ref
  const bindings = editorBindings(state)
  function insert(direction: -1 | 1) {
    close()
    insertTableParagraph(view, tablePos, direction)
    view.focus()
  }
  return <div className="table-menu">
    <h3 className="table-menu-size">
      <span>{t('Tabela')}</span>
      <span>{height} {height === 1 ? t('linha') : t('linhas')} × {width} {width === 1 ? t('coluna') : t('colunas')}</span>
    </h3>
    <MenuItem label={tableLabels.tableLeaveBefore} icon={<ArrowUpFromLine />}
      shortcut={shortcutLabel('tableLeaveBefore', bindings) || undefined} onClick={() => insert(-1)} />
    <MenuItem label={tableLabels.tableLeave} icon={<ArrowDownFromLine />}
      shortcut={shortcutLabel('tableLeave', bindings) || undefined} onClick={() => insert(1)} />
    <hr />
  </div>
}

export function TableActions({ editor, reference, pointer, openColors, openMatches, openTableLink, close, onIndent }: TableMenuProps & {
  pointer?: Anchor
  openColors: () => void
  openMatches: (tablePos: number) => void
  openTableLink: (tablePos: number) => void
  onIndent: (action: 'indent' | 'outdent') => void
}) {
  const [more, setMore] = useState<boolean | null>(null)
  const group = useRef<HTMLDivElement>(null)
  const previous = useRef(more)
  useLayoutEffect(() => {
    if (previous.current === more) return
    previous.current = more
    const action = group.current?.querySelector<HTMLButtonElement>(more ? 'button' : '[aria-expanded]')
    action?.focus()
    action?.scrollIntoView({ block: 'nearest' })
  }, [more])
  const ref = reference ?? tableReference(editor.state)
  const grid = ref && tableAt(editor.state, ref)
  if (!grid || !ref) return null
  const { view, state } = editor
  const bindings = editorBindings(state)
  const { indent, outdent, cell: inCell } = indentControls(state, bindings)
  function changeIndent(action: 'indent' | 'outdent') {
    close()
    onIndent(action)
    view.focus()
  }
  const { map } = grid
  const request = (tool: TableTool, axis?: TableAxis) => {
    close()
    requestTableTool(view, { tool, axis, reference: ref })
  }
  const insert = (axis: TableAxis, where: 'before' | 'after') => {
    close()
    insertAxis(view, axis, where, 1, true, insertionReference(map, ref, axis, where))
  }
  const remove = (axis: TableAxis) => {
    const { title, disabled } = tableDeletion(state, ref, axis)
    const shortcut = shortcutLabel(axis === 'row' ? 'tableDeleteCurrentRow' : 'tableDeleteCurrentColumn', bindings)
    return <MenuItem label={title} icon={axis === 'row' ? <Rows3 /> : <Columns3 />}
      shortcut={deletionShortcutTarget(state, ref, axis)?.[axis] === ref[axis] ? shortcut || undefined : undefined}
      disabled={disabled} title={disabled ? t('Para remover a última linha ou coluna, use Excluir tabela.') : undefined}
      onClick={() => request('delete', axis)} />
  }
  const canAddRow = validTableSize(map.height + 1, map.width)
  const canAddColumn = validTableSize(map.height, map.width + 1)
  const range = tablePick.getState(state)
  const selected = state.selection instanceof CellSelection && tableReference(state)?.tablePos === ref.tablePos
  const rectangle = !range || range.axis === 'table'
  const area = tableArea(state, ref)
  const grouping = groupingOptions(area)
  const hidden = area.table.attrs.hiddenDividers
  function changeDividers(axis: 'rows' | 'columns') {
    close()
    toggleTableDividers(view, area, axis)
    view.focus()
  }
  function changeGrouping(ungroup: boolean) {
    close()
    groupCells(view, area, ungroup)
    view.focus()
  }
  if (more) return <div ref={group} key="more" className="table-menu" data-menu-step="forward">
    <MenuItem label={t('Voltar à tabela')} icon={<ChevronLeft />} onClick={() => setMore(false)} />
    <hr />
    <MenuItem label={t('Redimensionar…')} icon={<Scaling />} onClick={() => request('size')} />
    <MenuItem label={t('Editar células…')} icon={<Pencil />} onClick={() => request('edit')} />
    <MenuItem label={t('Ordenar tabela…')} icon={<ArrowDownAZ />} onClick={() => request('sort')} />
    <MenuItem label={t('Alternar cabeçalho da tabela')} icon={<Table2 />}
      onClick={() => { close(); editor.chain().focus().toggleHeaderRow().run() }} />
    <hr />
    {mergedCellCount(grid.table) > 0 && <>
      <MenuItem label={t('Desmesclar célula')} icon={<Split />} disabled={!rectangle || !splitCell(state)}
        onClick={() => { close(); splitCell(state, view.dispatch); view.focus() }} />
      <MenuItem label={t('Converter em grade regular…')} icon={<Grid3x3 />} onClick={() => request('regular')} />
    </>}
    <MenuItem label={t('Subdividir…')} icon={<Grid2x2 />} disabled={!rectangle} onClick={() => request('divide')} />
    <MenuItem label={t('Dividir tabela aqui…')} icon={<Split />} disabled={ref.row === 0} onClick={() => request('split')} />
    <hr />
    <MenuItem label={t('Excluir tabela')} icon={<Trash2 />} danger onClick={() => request('delete')} />
  </div>
  const alignment = alignmentControls(editor)
  const sizes = tableSizeActions(view, ref, pointer)
  function resize(apply: () => void) {
    close()
    apply()
    view.focus()
  }
  return <div ref={group} className="table-menu" data-menu-step={more === false ? 'back' : undefined}>
    {alignment.scope && <AlignmentMenu editor={editor} alignment={alignment} close={close} compact />}
    <MenuItem label={t('Bordas e orientação…')} icon={<Grid3x3 />} onClick={() => request('appearance')} />
    <MenuItem label={hidden === 'rows' || hidden === 'both' ? t('Mostrar divisórias entre linhas') : t('Ocultar divisórias entre linhas')}
      icon={<Rows3 />} onClick={() => changeDividers('rows')} />
    <MenuItem label={hidden === 'columns' || hidden === 'both' ? t('Mostrar divisórias entre colunas') : t('Ocultar divisórias entre colunas')}
      icon={<Columns3 />} onClick={() => changeDividers('columns')} />
    {grouping.groups.size ?
      <MenuItem label={t('Desagrupar visualmente')} icon={<Split />} onClick={() => changeGrouping(true)} /> :
      <MenuItem label={t('Agrupar visualmente')} icon={<Combine />} disabled={!!grouping.reason}
        title={grouping.reason || t('Centralizar o título entre as células sem alterar a grade.')} onClick={() => changeGrouping(false)} />}
    {inCell && <>
      <MenuItem label={indent.label} shortcut={indent.shortcut} icon={<IndentIncrease />}
        onClick={() => changeIndent('indent')} />
      <MenuItem label={outdent.label} shortcut={outdent.shortcut} icon={<IndentDecrease />}
        onClick={() => changeIndent('outdent')} />
    </>}
    {(inCell || alignment.scope) && <hr />}
    {sizes && <>
      {sizes.column && <MenuItem icon={<MoveHorizontal />}
        label={sizes.column.partial ? t('Usar esta largura nas colunas selecionadas') : t('Usar esta largura em todas as colunas')}
        hint={sizes.column.value + ' px'} title={t('Usar a largura da coluna {0}.', sizes.column.index + 1)}
        onClick={() => resize(sizes.column!.apply)} />}
      {sizes.row && <MenuItem icon={<MoveVertical />}
        label={sizes.row.partial ? t('Usar esta altura nas linhas selecionadas') : t('Usar esta altura em todas as linhas')}
        hint={sizes.row.value + ' px'}
        title={t('Usar a altura da linha {0} como mínimo. O conteúdo pode exigir mais espaço.', sizes.row.index + 1)}
        onClick={() => resize(sizes.row!.apply)} />}
      <MenuItem label={t('Restaurar tamanho automático da tabela')} icon={<RotateCcw />}
        title={t('Ajustar todas as colunas e linhas ao conteúdo, inclusive fora da seleção.')}
        onClick={() => resize(sizes.reset)} />
      <hr />
    </>}
    <MenuItem label={t('Inserir linha acima')} icon={<Rows3 />} disabled={!canAddRow} onClick={() => insert('row','before')} />
    <MenuItem label={t('Inserir linha abaixo')} shortcut={shortcutLabel('tableInsertRow', bindings) || undefined} icon={<Rows3 />} disabled={!canAddRow} onClick={() => insert('row','after')} />
    <MenuItem label={t('Inserir linhas…')} icon={<ListPlus />} disabled={!canAddRow} onClick={() => request('insert', 'row')} />
    <hr />
    <MenuItem label={t('Inserir coluna à esquerda')} shortcut={shortcutLabel('tableInsertColumnLeft', bindings) || undefined} icon={<Columns3 />} disabled={!canAddColumn} onClick={() => insert('column','before')} />
    <MenuItem label={t('Inserir coluna à direita')} shortcut={shortcutLabel('tableInsertColumnRight', bindings) || undefined} icon={<Columns3 />} disabled={!canAddColumn} onClick={() => insert('column','after')} />
    <MenuItem label={t('Inserir colunas…')} icon={<BetweenHorizontalStart />} disabled={!canAddColumn} onClick={() => request('insert', 'column')} />
    <hr />
    <MenuItem label={t('Duplicar linha')} icon={<CopyPlus />} disabled={!canDuplicateAxis(state, 'row', ref)}
      onClick={() => { close(); duplicateAxis(view, 'row', ref) }} />
    <MenuItem label={t('Duplicar coluna')} icon={<CopyPlus />} disabled={!canDuplicateAxis(state, 'column', ref)}
      onClick={() => { close(); duplicateAxis(view, 'column', ref) }} />
    <hr />
    {selected && <MenuItem label={t('Apagar conteúdo das células')} icon={<Eraser />}
      shortcut={range?.axis === 'table' ? undefined : 'Delete'}
      title={t('Esvaziar as células selecionadas e manter a estrutura da tabela.')}
      onClick={() => {
        close()
        view.focus()
        if (state.doc === view.state.doc) replaceTableCells(view, tableArea(state, ref), '', true)
      }} />}
    {remove('row')}
    {remove('column')}
    <hr />
    <MenuItem label={t('Localizar células…')} icon={<Search />} onClick={() => openMatches(ref.tablePos)} />
    <MenuItem label={t('Copiar link da tabela')} icon={<Link2 />} onClick={() => { close(); openTableLink(ref.tablePos) }} />
    <MenuItem label={t('Selecionar linhas ou colunas…')} icon={<TableCellsSplit />} onClick={() => request('select')} />
    <MenuItem label={t('Selecionar tabela')} icon={<Table2 />} title={t('Use Ctrl+clique no canto superior esquerdo de outras tabelas para mesclá-las.')}
      onClick={() => { close(); selectTableObject(view, ref.tablePos) }} />
    <MenuItem label={tableLabels.tableInvertSelection} icon={<ArrowRightLeft />} disabled={!selected}
      shortcut={selected && shortcutLabel('tableInvertSelection', bindings) || undefined}
      title={t('Desmarcar as células selecionadas e selecionar todas as demais desta tabela.')}
      onClick={() => { close(); invertTableSelection(view) }} />
    <MenuItem label={t('Criar tabela a partir da seleção…')} icon={<CopyPlus />}
      disabled={!selected}
      onClick={() => request('copy')} />
    <MenuItem label={t('Fundo da tabela…')} icon={<PaintBucket />} onClick={() => { close(); openColors() }} />
    <button type="button" className="menu-item" aria-expanded="false" onClick={() => setMore(true)}>
      <ChevronRight />{t('Mais ações da tabela')}</button>
    <hr />
    {rectangle && <TaskCheckboxAction editor={editor} close={close} />}
    <MenuItem label={t('Excluir tabela')} icon={<Trash2 />} danger onClick={() => request('delete')} />
  </div>
}

/** Resolve the actual click before a popup takes keyboard focus. */
function selectContextTarget(editor: Editor, target: Selection, kind: 'text' | 'checkbox' | 'marker') {
  const { state, view } = editor
  const current = state.selection
  const picked = pickedLinePositions(state)
  const position = target.$from
  const multiple = current instanceof DisjointTextSelection && current.spans.length > 1
  if (picked.length || multiple || kind === 'checkbox' && !current.empty) {
    // A mixed pick can cover just a few letters of the clicked title.
    const lines = picked.length ? picked : selectedLines(state)
    if (position.parent.isTextblock && lines.includes(position.before())) return
  } else if (kind !== 'marker' && !current.empty && current.ranges.some(({ $from, $to }) =>
    $from.pos <= position.pos && position.pos <= $to.pos)) return
  if (picked.length || !target.eq(current)) view.dispatch(state.tr.setSelection(target))
}

export type ContextMarker = { kind: 'bulletList' | 'orderedList'; head: Element }
type EditorContextPoint = { x: number; y: number; pos: number; marker?: ContextMarker }

export function editorContextAt(editor: Editor, event: MouseEvent<HTMLElement>): EditorContextPoint | null {
  const target = event.target
  if (event.defaultPrevented || !editor.isEditable || !(target instanceof HTMLElement) ||
      !editor.view.dom.contains(target) || target.closest('.youtube-card') ||
      (target.closest('button') && !target.closest('.media-file, .animation-card, .document-file, .website-card'))) return null
  const { view, state } = editor
  const point = { x: event.clientX, y: event.clientY }
  const table = target.closest('table') ?? target.closest('.tableWrapper')?.querySelector('table')
  if (table && (point.x || point.y)) {
    const { left, right, top, bottom } = table.getBoundingClientRect()
    const distances = [point.x - left, right - point.x, point.y - top, bottom - point.y]
    if (Math.abs(Math.min(...distances)) <= 4) {
      const ref = clickedCell(view, table.querySelector('td,th') ?? target)
      if (ref) {
        selectTableObject(view, ref.tablePos)
        return { ...point, pos: view.state.selection.head }
      }
    }
  }
  const markerHead = clickedMarker(event.nativeEvent)
  if (markerHead) {
    const cursor = view.posAtDOM(markerHead, 0)
    const marker = listKindAt(state.doc.resolve(cursor))
    if (marker === 'bulletList' || marker === 'orderedList') {
      // A gutter hit belongs to the marker's head even when the browser maps
      // the point in the margin to a neighbouring paragraph.
      selectContextTarget(editor, TextSelection.create(state.doc, cursor), 'marker')
      return { ...point, pos: cursor, marker: { kind: marker, head: markerHead } }
    }
  }
  let pos = state.selection.head
  const task = target.closest('input[type=checkbox], label')?.closest('li[data-task-checked], li[data-checked]')
  const selectedCell = target.closest('.selectedCell')
  if (task && !selectedCell) {
    const selection = Selection.near(state.doc.resolve(view.posAtDOM(task, 0)), 1)
    pos = selection.head
    selectContextTarget(editor, selection, 'checkbox')
  } else if (!task && target.closest('input')) return null
  if (!point.x && !point.y) {
    const caret = view.coordsAtPos(view.state.selection.head)
    return { x: caret.left, y: caret.bottom, pos: view.state.selection.head }
  }
  // The resize handle that forwarded the event can lie outside the image.
  // Coordinates anchor the popup; the image itself identifies the selection.
  if (state.selection instanceof NodeSelection && state.selection.node.type.name === 'image' &&
      pageImageElement(view.nodeDOM(state.selection.from)) === target)
    return { ...point, pos: state.selection.to }
  if (!task || selectedCell) {
    const hit = view.posAtCoords({ left: point.x, top: point.y })
    const cell = target.closest('td,th')
    if (cell && !selectedCell) {
      // Chromium can open the menu before the last Shift+Arrow selectionchange.
      // Keep native text in this cell, leaving custom marker and grid picks alone.
      const range = view.dom.ownerDocument.getSelection()
      if (state.selection.constructor === TextSelection && range && !range.isCollapsed &&
          range.anchorNode && range.focusNode && cell.contains(range.anchorNode) && cell.contains(range.focusNode)) {
        const anchor = state.doc.resolve(view.posAtDOM(range.anchorNode, range.anchorOffset))
        const head = state.doc.resolve(view.posAtDOM(range.focusNode, range.focusOffset))
        const text = TextSelection.between(anchor, head)
        if (!text.eq(state.selection)) view.dispatch(state.tr.setSelection(text))
        // Keep the selection, but identify the clicked line even when the
        // selection ends on a different paragraph or heading in this cell.
        return { ...point, pos: hit?.pos ?? text.head }
      }
      // A hit in the padding below the last paragraph resolves to the end
      // of the cell. Searching forward there would leave the cell entirely.
      const nearby = hit && Selection.near(state.doc.resolve(hit.pos))
      if (!nearby || !cell.contains(view.domAtPos(nearby.head).node)) {
        const selection = Selection.near(state.doc.resolve(view.posAtDOM(cell, 0)))
        selectContextTarget(editor, selection, 'text')
        return { ...point, pos: selection.head }
      }
    }
    if (!hit && !selectedCell) return null
    if (hit) {
      pos = hit.pos
      if (!selectedCell) selectContextTarget(editor, Selection.near(state.doc.resolve(pos)), 'text')
    }
  }
  return { ...point, pos }
}
