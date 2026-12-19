import { t } from '../i18n'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { rowIsHeader, TableMap } from '@tiptap/pm/tables'

export type TableTextMode = 'tabs' | 'dash' | 'lines' | 'list' | 'labels' | 'custom'

export type TableTextOptions = {
  mode: TableTextMode
  columnSeparator: string
  rowSeparator: string
  byColumn: boolean
  includeHeader: boolean
  skipEmpty: boolean
  keepFormatting: boolean
}

export function tableTextDefaults(mode: TableTextMode): TableTextOptions {
  const lines = mode === 'lines' || mode === 'labels'
  return {
    mode,
    columnSeparator: lines ? '\n' : mode === 'dash' ? ' — ' : '\t',
    rowSeparator: lines ? '\n\n' : '\n',
    byColumn: false,
    includeHeader: mode !== 'list' && mode !== 'labels',
    skipEmpty: false,
    keepFormatting: false,
  }
}

type Field = PMNode[]
type RecordFields = Field[]

// A break inside a cell stays inside its field. Only a separator can create
// a new paragraph. Build literal text nodes even for Markdown-like input.
function readField(cell: PMNode, keepFormatting: boolean): Field {
  const schema = cell.type.schema
  const hardBreak = schema.nodes.hardBreak.create()
  const field: Field = []
  let firstBlock = true
  cell.descendants((node, _pos, parent, index) => {
    if (node.isTextblock || node.isBlock && node.isLeaf) {
      if (!firstBlock) field.push(hardBreak)
      firstBlock = false
      const checked = parent?.type.name === 'taskItem' ? parent.attrs.checked : parent?.attrs.taskChecked
      if (!index && typeof checked === 'boolean') field.push(schema.text(checked ? '☑ ' : '☐ '))
    }
    if (!node.isLeaf) return
    if (node.type === schema.nodes.hardBreak) {
      field.push(keepFormatting ? node : hardBreak)
      return
    }
    const a = node.attrs
    const value: string = node.text ?? (a.alt || a.title || a.name || a.text || a.source || a.src || '')
    for (const [i, part] of value.split(/\r\n?|\n/).entries()) {
      if (i) field.push(hardBreak)
      if (part) field.push(schema.text(part, keepFormatting ? node.marks : []))
    }
  })
  return field
}

function filled(field: Field) {
  return field.some(node => node.text?.trim())
}

function asList(schema: Schema, records: RecordFields[]) {
  const { paragraph, bulletList, listItem } = schema.nodes
  const items = records.map(([first, ...rest]) => {
    const blocks = [paragraph.create(null, first)]
    if (rest.length) blocks.push(bulletList.create(null,
      rest.map(field => listItem.create(null, paragraph.create(null, field)))))
    return listItem.create(null, blocks)
  })
  return [bulletList.create(null, items)]
}

export function tableTextBlocks(table: PMNode, options: TableTextOptions): PMNode[] {
  const settings = options.mode === 'custom' ? options : tableTextDefaults(options.mode)
  const schema = table.type.schema
  const map = TableMap.get(table)
  const seen = new Set<number>()
  const rows = Array.from({ length: map.height }, (_, r) =>
    Array.from({ length: map.width }, (_, c) => {
      // Keep covered slots empty, including when a header spans a body row.
      const pos = map.map[r * map.width + c]
      if (!pos || seen.has(pos)) return []
      seen.add(pos)
      return readField(table.nodeAt(pos)!, settings.keepFormatting)
    }))
  const header = !settings.includeHeader && rowIsHeader(map, table, 0) ? rows.shift() : undefined
  if (!rows.some(row => row.some(filled))) return []
  if (settings.mode === 'list') return asList(schema, rows)

  const labels = settings.mode === 'labels' && rows[0].map((_, column) => {
    const title = header?.[column].map(node => node.text ?? ' ').join('').trim() || t('Coluna') + ' ' + (column + 1)
    return schema.text(title.endsWith(':') ? title : title + ':', [schema.mark('bold')])
  })
  const records = settings.byColumn
    ? Array.from({ length: map.width }, (_, c) => rows.map(row => row[c])) : rows
  const blocks: PMNode[] = []
  let inline: PMNode[] = []
  function finishParagraph() {
    blocks.push(schema.nodes.paragraph.create(null, inline))
    inline = []
  }
  function separate(separator: string) {
    for (const [i, part] of separator.split(/\r\n?|\n/).entries()) {
      if (i) finishParagraph()
      if (part) inline.push(schema.text(part))
    }
  }
  let first = true
  for (const record of records) {
    const fields = settings.skipEmpty ? record.filter(filled) : record
    if (!fields.length) continue
    if (!first) separate(settings.rowSeparator)
    first = false
    for (const [column, field] of fields.entries()) {
      if (column) separate(settings.columnSeparator)
      if (labels) {
        inline.push(labels[column])
        if (field.length) inline.push(schema.text(' '))
      }
      for (const node of field) inline.push(node)
    }
  }
  finishParagraph()
  return blocks
}
