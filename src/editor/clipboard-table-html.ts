import { defaultColumnWidth, TABLE_LIMITS, validTableSize } from '../shared/table'
import { normalizeLegacyTableColor, normalizeTableColor } from '../shared/cell-color'
import { isCellVerticalAlign } from '../shared/table-appearance'

// CSS physical units use 96 pixels per inch, independent of screen DPI or zoom.
const pixels: Record<string, number> = { '': 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 }
type Measure = { value: number; percent: boolean }

function dimension(source: string | null, reference: number): Measure | undefined {
  const match = /^(\d*\.?\d+)\s*(%|px|pt|pc|in|cm|mm|q)?$/i.exec(source?.trim() ?? '')
  if (!match) return
  const unit = (match[2] ?? '').toLowerCase()
  const value = Number(match[1]) * (unit === '%' ? reference / 100 : pixels[unit])
  if (Number.isFinite(value) && value > 0) return { value: Math.min(value, TABLE_LIMITS.maxSize * TABLE_LIMITS.rows), percent: unit === '%' }
}

function size(element: HTMLElement, axis: 'width' | 'height', reference: number) {
  return dimension(element.style[axis], reference) ||
    dimension(element.style[axis === 'width' ? 'inlineSize' : 'blockSize'], reference) ||
    dimension(element.getAttribute(axis), reference)
}

function modelSize(source: string | null) {
  return source && /^\d+$/.test(source) && Number(source) <= TABLE_LIMITS.maxSize ? Number(source) : 0
}

function setSpan(cell: HTMLTableCellElement, name: 'rowspan' | 'colspan', value: number) {
  if (value > 1) cell.setAttribute(name, String(value))
  else cell.removeAttribute(name)
}

interface PastedCell {
  cell: HTMLTableCellElement
  row: number
  column: number
  widths?: number[]
  width?: Measure
  height: number
}

function collectGrid(rows: HTMLTableRowElement[], width: number, height: number) {
  const occupiedUntil: number[] = []
  const cells: PastedCell[] = []
  let columns = 0
  for (const [r, row] of rows.entries()) {
    const section = row.parentElement as HTMLTableSectionElement
    const rowsLeft = Math.min(section.rows.length - row.sectionRowIndex, rows.length - r)
    let c = 0
    for (const cell of row.cells) {
      while (occupiedUntil[c] > r) c++
      const colspan = cell.colSpan
      const rowspan = Math.min(cell.rowSpan || rowsLeft, rowsLeft)
      if (!validTableSize(rows.length, c + colspan)) return
      for (let j = c; j < c + colspan; j++) {
        if (occupiedUntil[j] > r) return
        occupiedUntil[j] = r + rowspan
      }
      setSpan(cell, 'colspan', colspan)
      setSpan(cell, 'rowspan', rowspan)
      const explicit = cell.getAttribute('data-colwidth')?.split(',', TABLE_LIMITS.columns + 1)
      const widths = explicit?.length === colspan && explicit.every(w => /^\d+$/.test(w) && Number(w) <= TABLE_LIMITS.maxSize)
        ? explicit.map(Number) : undefined
      cells.push({ cell, row: r, column: c, widths, width: size(cell, 'width', width), height: size(cell, 'height', height)?.value ?? 0 })
      const align = (cell.style.textAlign || cell.getAttribute('align') || row.style.textAlign || row.getAttribute('align') || '').toLowerCase()
      if (['left', 'center', 'right'].includes(align)) cell.setAttribute('align', align)
      else cell.removeAttribute('align')
      const vertical = [cell.dataset.valign, cell.style.verticalAlign, cell.getAttribute('valign'),
        row.style.verticalAlign, row.getAttribute('valign'), section.style.verticalAlign, section.getAttribute('valign')]
        .map(value => value?.toLowerCase()).find(isCellVerticalAlign)
      if (vertical) cell.dataset.valign = vertical
      else cell.removeAttribute('data-valign')
      c += colspan
    }
    columns = Math.max(columns, c)
  }
  return columns ? { columns, cells } : undefined
}

// A merged cell contributes only the width/height still unaccounted for by its
// individual columns/rows. Never overwrite more specific measurements.
function shareMissing(values: number[], start: number, span: number, total: number) {
  if (!total) return
  const group = values.slice(start, start + span)
  const missing = group.filter(v => !v).length
  const remaining = total - group.reduce((sum, v) => sum + v, 0)
  if (!missing || remaining <= 0) return
  for (let i = start; i < start + span; i++) {
    if (!values[i]) values[i] = remaining / missing
  }
}

function background(element: HTMLElement) {
  const css = element.style.backgroundColor || (element.style.background ? 'transparent' : '')
  return css ? normalizeTableColor(css) : normalizeLegacyTableColor(element.getAttribute('bgcolor'))
}

// CSS paints table, colgroup, column, row group, row and cell in this order.
// Collapse those layers into one solid or translucent fill per editable cell.
function paint(base: string | null, overlay: string | null) {
  if (!overlay) return base
  if (!base || overlay.length === 7) return overlay
  const alpha = parseInt(overlay.slice(7), 16) / 255
  if (!alpha) return base
  const below = base.length === 7 ? 1 : parseInt(base.slice(7), 16) / 255
  const combined = alpha + below * (1 - alpha)
  const hex = (value: number) => Math.round(value).toString(16).padStart(2, '0')
  let color = '#'
  for (const i of [1, 3, 5]) {
    const a = parseInt(overlay.slice(i, i + 2), 16)
    const b = parseInt(base.slice(i, i + 2), 16)
    color += hex((a * alpha + b * below * (1 - alpha)) / combined)
  }
  return color + (combined < 1 ? hex(combined * 255) : '')
}

function cellBackgrounds(table: HTMLTableElement, rows: HTMLTableRowElement[], columns: number, cells: PastedCell[]) {
  const base = background(table)
  const columnColors: (string | null)[] = []
  for (const group of table.querySelectorAll<HTMLTableColElement>(':scope > colgroup')) {
    const groupColor = paint(base, background(group))
    const cols = group.querySelectorAll<HTMLTableColElement>(':scope > col')
    for (const col of cols.length ? cols : [group]) {
      const color = col === group ? groupColor : paint(groupColor, background(col))
      for (let i = 0; i < col.span && columnColors.length < columns; i++) columnColors.push(color)
    }
  }
  const sections = new Map<HTMLElement, string | null>()
  const rowColors = rows.map(row => {
    const section = row.parentElement!
    if (!sections.has(section)) sections.set(section, background(section))
    return paint(sections.get(section)!, background(row))
  })
  for (const { cell, row, column } of cells) {
    const fill = paint(paint(columnColors[column] ?? base, rowColors[row]), background(cell))
    if (fill) cell.style.backgroundColor = fill
  }
}

function columnWidths(table: HTMLTableElement, columns: number, cells: PastedCell[], tableWidth: number, available: number, savedWidth: number) {
  const reference = tableWidth || available
  const measures: (Measure | undefined)[] = []
  for (const col of table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col, :scope > colgroup:not(:has(col))')) {
    if (measures.length + col.span > TABLE_LIMITS.columns) return
    const measure = size(col, 'width', reference) || (col.parentElement?.tagName === 'COLGROUP'
      ? size(col.parentElement, 'width', reference) : undefined)
    for (let i = 0; i < col.span; i++) measures.push(measure)
  }
  for (const { cell, column, widths, width } of cells) {
    if (cell.colSpan === 1) measures[column] ??= width
    widths?.forEach((value, i) => { if (value) measures[column + i] = { value, percent: false } })
  }
  const values = Array.from({ length: columns }, (_, i) => measures[i]?.value ?? 0)
  for (const { cell, column, width } of cells) {
    if (cell.colSpan > 1 && width) shareMissing(values, column, cell.colSpan, width.value)
  }
  // A table-wide size gives no information about the relative widths of its
  // columns. Let the browser distribute them according to their contents.
  if (columns > 1 && !values.some(Boolean)) return values
  // Some Joplin tables specify all columns as percentages that add up to
  // substantially less than 100%. Distribute the declared table width while
  // preserving those proportions and independently sized absolute columns.
  if (!savedWidth && tableWidth && values.every(Boolean)) {
    const fixed = values.reduce((sum, v, i) => sum + (measures[i]?.percent ? 0 : v), 0)
    const relative = values.reduce((sum, v, i) => sum + (measures[i]?.percent ? v : 0), 0)
    if (relative && tableWidth > fixed) {
      for (let i = 0; i < columns; i++) if (measures[i]?.percent) values[i] *= (tableWidth - fixed) / relative
    } else if (!relative && fixed < tableWidth) {
      for (let i = 0; i < columns; i++) values[i] *= tableWidth / fixed
    }
  } else if (!savedWidth) {
    // A declared percentage also establishes proportions in a table with no
    // explicit width. Use the remaining note space for its unspecified columns.
    const total = tableWidth || (measures.some(m => m?.percent) ? available : 0)
    shareMissing(values, 0, columns, total)
  }

  const missing = values.filter(v => !v).length
  const known = values.reduce((sum, v) => sum + v, 0)
  const rounded = values.reduce((sum, v) => sum + Math.round(v), 0)
  if (available && known && (known + missing * defaultColumnWidth > available || rounded + missing * defaultColumnWidth > available)) {
    const natural = values.map(v => v || defaultColumnWidth)
    const total = natural.reduce((sum, v) => sum + v, 0)
    // At least one pixel per column; zero denotes an automatic column in the model.
    const target = Math.max(columns, available)
    let previous = 0
    let edge = 0
    for (let i = 0; i < columns; i++) {
      edge += natural[i] / total * target
      const boundary = Math.min(target - (columns - i - 1), Math.max(previous + 1, Math.round(edge)))
      values[i] = boundary - previous
      previous = boundary
    }
  }
  return values.map(v => v > 0 ? Math.max(1, Math.min(TABLE_LIMITS.maxSize, Math.round(v))) : 0)
}

function normalizeTable(table: HTMLTableElement, available: number, internalSlice: boolean) {
  const rows = Array.from(table.rows)
  if (!rows.length || rows.length > TABLE_LIMITS.rows) return false
  const savedWidth = modelSize(table.getAttribute('data-table-width'))
  const tableWidth = savedWidth || size(table, 'width', available)?.value || 0
  const max = dimension(table.style.maxWidth || table.style.maxInlineSize, available)?.value
  const cap = !internalSlice && max && (!available || max < available) ? Math.max(1, Math.floor(max)) : 0
  if (cap) available = cap
  const tableHeight = size(table, 'height', 0)?.value ?? 0
  const grid = collectGrid(rows, tableWidth || available, tableHeight)
  if (!grid) return false
  const widths = columnWidths(table, grid.columns, grid.cells, tableWidth, available, savedWidth)
  if (!widths) return false
  cellBackgrounds(table, rows, grid.columns, grid.cells)
  const automaticWidth = !widths.some(Boolean) ? (grid.columns > 1 && tableWidth) || cap : 0
  if (savedWidth || automaticWidth) {
    const limit = !internalSlice && available ? Math.min(available, TABLE_LIMITS.maxSize) : TABLE_LIMITS.maxSize
    table.setAttribute('data-table-width', String(Math.max(1, Math.min(limit, Math.round(tableWidth || cap)))))
  } else table.removeAttribute('data-table-width')
  const keepWidths = internalSlice && (!tableWidth || savedWidth) && !table.querySelector(':scope > colgroup') && !grid.cells.some(c => c.width)
  const explicitHeight = rows.map(row => modelSize(row.getAttribute('data-row-height')) || size(row, 'height', tableHeight)?.value || 0)
  const heights = [...explicitHeight]
  for (const { cell, row, column, height, widths: internal } of grid.cells) {
    // An internal slice may deliberately leave some columns in auto layout.
    const local = keepWidths || (!available && internal) ? internal ?? [] : widths.slice(column, column + cell.colSpan)
    if (local.some(Boolean)) cell.setAttribute('data-colwidth', local.join(','))
    else cell.removeAttribute('data-colwidth')
    if (!explicitHeight[row] && cell.rowSpan === 1) heights[row] = Math.max(heights[row], height)
  }
  for (const { cell, row, height } of grid.cells) {
    if (cell.rowSpan > 1) shareMissing(heights, row, cell.rowSpan, height)
  }
  shareMissing(heights, 0, rows.length, tableHeight)
  for (const [r, row] of rows.entries()) {
    if (heights[r]) row.setAttribute('data-row-height', String(Math.max(1, Math.min(TABLE_LIMITS.maxSize, Math.round(heights[r])))))
    else row.removeAttribute('data-row-height')
  }
  // Cell widths now carry the geometry. ProseMirror stores no colgroup node.
  for (const group of table.querySelectorAll(':scope > colgroup')) group.remove()
  return true
}

export function normalizeClipboardTables(fragment: DocumentFragment, availableWidth?: number) {
  const available = availableWidth && Number.isFinite(availableWidth) && availableWidth > 0 ? Math.floor(availableWidth) : 0
  const internalSlice = !available && fragment.querySelector('[data-pm-slice]') !== null
  for (const table of fragment.querySelectorAll('table')) {
    if (!fragment.contains(table)) continue
    if (table.caption) {
      const label = table.ownerDocument.createElement('p')
      label.append(...table.caption.childNodes)
      table.before(label)
      table.caption.remove()
    }
    const parent = table.parentElement?.closest('td,th')
    const parentWidths = parent?.getAttribute('data-colwidth')?.split(',').map(Number)
    const room = parent && parentWidths?.every(Boolean) ? parentWidths.reduce((sum, w) => sum + w, 0) : available
    if (normalizeTable(table, room, internalSlice)) continue
    // Preserve the rows as tab-separated text without expanding an oversized grid.
    const text = table.ownerDocument.createElement('pre')
    text.textContent = Array.from(table.rows, row =>
      Array.from(row.cells, cell => cell.textContent?.trim() || cell.querySelector('img')?.alt || '').join('\t')).join('\n')
    table.replaceWith(text)
  }
}
