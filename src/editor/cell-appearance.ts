import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { hasValue, type TableArea } from './table-batch'
import { tableArea } from './table-ranges'
import { tableReference } from './table-structure'

export type Vertical = 'top' | 'middle' | 'bottom'
export type Rotation = 0 | 90 | 270
export type BorderOptions = {
  top: boolean; right: boolean; bottom: boolean; left: boolean; horizontal: boolean; vertical: boolean
}

export function appearanceArea(state: EditorState) {
  const ref = tableReference(state)
  if (ref) return tableArea(state, ref)
}

export function commonCellValue(area: TableArea, attribute: 'rotation' | 'verticalAlign') {
  const values = new Set([...area.cells].map(offset => area.table.nodeAt(offset)!.attrs[attribute]))
  return values.size > 1 ? 'mixed' : values.values().next().value
}

function commit(view: EditorView, area: TableArea, edit: (tr: Transaction) => void) {
  if (view.isDestroyed || !view.editable || area.tablePos > view.state.doc.content.size ||
      view.state.doc.nodeAt(area.tablePos) !== area.table) return false
  const tr = view.state.tr
  edit(tr)
  if (tr.docChanged) {
    if (view.state.storedMarks) tr.setStoredMarks(view.state.storedMarks)
    view.dispatch(closeHistory(tr))
    view.dispatch(closeHistory(view.state.tr))
  }
  return true
}

function setAttribute(tr: Transaction, area: TableArea, offset: number, attribute: string, value: unknown) {
  if (area.table.nodeAt(offset)!.attrs[attribute] !== value)
    tr.setNodeAttribute(area.tablePos + 1 + offset, attribute, value)
}

// The table-wide switch must leave individual cell borders and groups intact.
export function toggleTableDividers(view: EditorView, area: TableArea, axis: 'rows' | 'columns') {
  const current = area.table.attrs.hiddenDividers
  const other = axis === 'rows' ? 'columns' : 'rows'
  const next = current === 'both' ? other : current === axis ? null : current === other ? 'both' : axis
  return commit(view, area, tr => tr.setNodeAttribute(area.tablePos, 'hiddenDividers', next))
}

const edges = [
  { name: 'top', bit: 1, opposite: 4, inside: 'horizontal', dr: -1, dc: 0 },
  { name: 'right', bit: 2, opposite: 8, inside: 'vertical', dr: 0, dc: 1 },
  { name: 'bottom', bit: 4, opposite: 1, inside: 'horizontal', dr: 1, dc: 0 },
  { name: 'left', bit: 8, opposite: 2, inside: 'vertical', dr: 0, dc: -1 },
] as const

function setBorders(tr: Transaction, area: TableArea, borders: BorderOptions) {
  const { map, cells, table } = area
  const masks = new Map<number, number>()
  const mask = (offset: number) => masks.get(offset) ?? table.nodeAt(offset)!.attrs.hiddenBorders
  for (const offset of cells) masks.set(offset, 0)
  map.map.forEach((offset, i) => {
    if (!cells.has(offset)) return
    for (const edge of edges) {
      const col = i % map.width + edge.dc
      const neighbor = col < 0 || col >= map.width ? undefined : map.map[i + edge.dr * map.width + edge.dc]
      if (neighbor === offset) continue
      const internal = neighbor !== undefined && cells.has(neighbor)
      if (!borders[internal ? edge.inside : edge.name]) masks.set(offset, mask(offset) | edge.bit)
      // A hidden border on either side wins in collapsed HTML tables.
      // Restoring a shared edge must also reveal it on its other side.
      else if (!internal && neighbor !== undefined && (mask(neighbor) & edge.opposite))
        masks.set(neighbor, mask(neighbor) & ~edge.opposite)
    }
  })
  for (const [offset, mask] of masks) setAttribute(tr, area, offset, 'hiddenBorders', mask)
}

export function formatCells(view: EditorView, area: TableArea, options: {
  vertical?: Vertical; rotation?: Rotation; borders?: BorderOptions
}) {
  return commit(view, area, tr => {
    for (const offset of area.cells) {
      if (options.vertical) setAttribute(tr, area, offset, 'verticalAlign', options.vertical === 'top' ? null : options.vertical)
      if (options.rotation !== undefined) setAttribute(tr, area, offset, 'rotation', options.rotation || null)
    }
    if (options.borders) setBorders(tr, area, options.borders)
  })
}

export function supportsGroupTitle(cell: PMNode) {
  let supported = true
  cell.descendants(node => {
    if (node.type.spec.tableRole || node.isAtom && !node.isText && node.type.name !== 'hardBreak') supported = false
    return supported
  })
  return supported
}

export function groupingOptions({ table, cells, rows, columns }: TableArea) {
  const groups = new Set<string>()
  let occupied = 0, merged = false, supported = true
  for (const pos of cells) {
    const cell = table.nodeAt(pos)!
    if (cell.attrs.visualGroup) groups.add(cell.attrs.visualGroup)
    if (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1) merged = true
    if (hasValue(cell)) occupied++
    if (supported && !supportsGroupTitle(cell)) supported = false
  }
  const line = rows.length === 1 ? columns : columns.length === 1 ? rows : []
  const consecutive = line.length > 1 && line.length === cells.size && line.at(-1)! - line[0] + 1 === line.length
  const reason = groups.size ? t('Desagrupe as células antes de formar outro grupo.') :
    merged ? t('Converta as células mescladas em uma grade regular primeiro.') :
    !consecutive ? t('Selecione células vizinhas em uma única linha ou coluna.') :
    !supported ? t('O grupo aceita apenas texto. Selecione células sem tabelas internas nem objetos.') :
    occupied > 1 ? t('Um grupo pode ter conteúdo em apenas uma célula.') : ''
  return { reason, groups, horizontal: rows.length === 1 }
}

export function groupCells(view: EditorView, area: TableArea, ungroup = false) {
  const { reason, groups, horizontal } = groupingOptions(area)
  if (ungroup ? !groups.size : !!reason) return false
  return commit(view, area, tr => {
    if (!ungroup) {
      const id = (horizontal ? 'h-' : 'v-') + crypto.randomUUID()
      for (const offset of area.cells) setAttribute(tr, area, offset, 'visualGroup', id)
      return
    }
    for (const offset of new Set(area.map.map)) {
      if (groups.has(area.table.nodeAt(offset)!.attrs.visualGroup))
        setAttribute(tr, area, offset, 'visualGroup', null)
    }
  })
}
