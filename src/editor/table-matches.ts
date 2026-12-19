import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { hasValue, removeTableAxes } from './table-batch'
import { tablePick } from './table-ranges'
import { removeTableAt, type TableAxis } from './table-structure'

export type CellMatch = { cell: PMNode; offset: number; row: number; column: number; text: string }
export type TableMatches = { table: PMNode; tablePos: number; number: number; map: TableMap; hits: CellMatch[] }
export type Correspondence = 'contains' | 'exact'
export type TableChange = 'clear' | TableAxis

export function hasTables(doc: PMNode) {
  let found = false
  doc.descendants(node => {
    if (node.type.spec.tableRole === 'table') found = true
    return !found
  })
  return found
}

export function normalizeCellText(text: string) {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

function cellText(cell: PMNode) {
  const blocks: string[] = []
  cell.descendants(node => {
    // Nested tables have their own entries. Their text cannot match an outer row.
    if (node.type.spec.tableRole === 'table') return false
    if (node.isTextblock) {
      blocks.push(node.textBetween(0, node.content.size, ' ', ' '))
      return false
    }
  })
  return normalizeCellText(blocks.join(' '))
}

export function indexTables(doc: PMNode) {
  const tables: TableMatches[] = []
  doc.descendants((table, tablePos) => {
    if (table.type.spec.tableRole !== 'table') return
    const map = TableMap.get(table)
    const seen = new Set<number>()
    const hits: CellMatch[] = []
    map.map.forEach((offset, i) => {
      if (seen.has(offset)) return
      seen.add(offset)
      const cell = table.nodeAt(offset)!
      hits.push({ cell, offset, row: Math.floor(i / map.width), column: i % map.width, text: cellText(cell) })
    })
    tables.push({ table, tablePos, map, number: tables.length + 1, hits })
  })
  return tables
}

export function findTableMatches(tables: TableMatches[], query: string, mode: Correspondence = 'contains', matchCase = false) {
  const fold = (value: string) => matchCase ? value : value.toLowerCase()
  const needle = fold(normalizeCellText(query))
  if (!needle) return []
  return tables.flatMap(table => {
    const hits = table.hits.filter(({ text }) => mode === 'exact' ? fold(text) === needle : fold(text).includes(needle))
    return hits.length ? [{ ...table, hits }] : []
  })
}

function planTable({ table, tablePos, number, map, hits }: TableMatches, action: TableChange) {
  const offsets = new Set(hits.map(hit => hit.offset))
  const indices = new Set<number>()
  const lost = new Set(action === 'clear' ? offsets : map.map)
  if (action !== 'clear') {
    const index = (i: number) => action === 'row' ? Math.floor(i / map.width) : i % map.width
    map.map.forEach((offset, i) => {
      if (offsets.has(offset)) indices.add(index(i))
    })
    // A merged cell keeps its contents if even one of its slots survives.
    map.map.forEach((offset, i) => {
      if (!indices.has(index(i))) lost.delete(offset)
    })
  }
  const whole = action !== 'clear' && indices.size === (action === 'row' ? map.height : map.width)
  let other = 0, nested = 0
  const examples: string[] = []
  for (const offset of lost) {
    const cell = table.nodeAt(offset)!
    cell.descendants(node => { if (node.type.spec.tableRole === 'table') nested++ })
    if (offsets.has(offset) || !hasValue(cell)) continue
    other++
    if (examples.length < 3) {
      const text = cellText(cell)
      if (text) examples.push(text.length > 45 ? text.slice(0, 44) + '…' : text)
    }
  }
  return { tablePos, number, offsets, indices, whole, other, examples, nested }
}

export function planTableChanges(doc: PMNode, matches: TableMatches[], action: TableChange) {
  const changes = matches.map(table => planTable(table, action))
  return { doc, action, changes }
}

export type TableChangePlan = ReturnType<typeof planTableChanges>

export function applyTableChanges(view: EditorView, { doc, action, changes }: TableChangePlan) {
  if (view.isDestroyed || !view.editable || view.state.doc !== doc) return false
  const { tr, schema } = view.state
  if (action === 'clear') {
    const positions = changes.flatMap(({ tablePos, offsets }) => [...offsets].map(offset => tablePos + 1 + offset))
    const paragraph = schema.nodes.paragraph.create()
    for (const pos of positions.sort((a, b) => b - a)) {
      const cell = tr.doc.nodeAt(pos)!
      tr.replaceWith(pos + 1, pos + 1 + cell.content.size, paragraph)
    }
  } else {
    // Inner tables and later siblings go first. Re-read sizes and offsets
    // because a nested edit may have changed an outer cell's content.
    for (const { tablePos, indices, whole } of changes.toReversed()) {
      const applied = whole ? removeTableAt(tr, tablePos) : removeTableAxes(tr, tablePos, action, indices)
      if (!applied) return false
    }
  }
  if (!tr.docChanged) return false
  view.dispatch(closeHistory(tr.setMeta(tablePick, null)))
  view.dispatch(closeHistory(view.state.tr))
  return true
}
