import { Fragment, Slice, type Schema } from '@tiptap/pm/model'
import { linkPastedWebAddresses } from './pasted-web-links'

export function textTableSlice(rows: string[][], schema: Schema, autoLinkWebUrls = true) {
  const { paragraph, hardBreak, table, tableRow, tableCell } = schema.nodes
  const content = rows.map(row => tableRow.create(null, row.map(value => {
    const lines = value.split('\n')
    const inline = lines.flatMap((line, i) => [
      ...(i ? [hardBreak.create()] : []),
      ...(line ? [schema.text(line)] : []),
    ])
    return tableCell.create(null, paragraph.create(null, inline))
  })))
  return linkPastedWebAddresses(new Slice(Fragment.from(table.create(null, content)), 0, 0), schema.marks.link, false, autoLinkWebUrls)
}
