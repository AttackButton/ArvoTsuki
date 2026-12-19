import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, Selection, SelectionRange, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const type = 'folio-table-group'

// Keep the exact block boundaries and click order. A single range between
// two tables would also select any paragraphs or other tables in between.
export class TableGroupSelection extends Selection {
  visible = false

  private constructor(doc: PMNode, readonly positions: readonly number[]) {
    const ranges = positions.map(pos => new SelectionRange(doc.resolve(pos), doc.resolve(pos + doc.nodeAt(pos)!.nodeSize)))
    super(ranges[0].$from, ranges[0].$to, ranges)
  }

  static create(doc: PMNode, positions: readonly number[]) {
    let end = 0
    for (const pos of positions.toSorted((a, b) => a - b)) {
      // A nested table cannot be merged with its own ancestor.
      if (pos < end || pos >= doc.content.size) return
      const node = doc.nodeAt(pos)
      if (node?.type.spec.tableRole !== 'table') return
      end = pos + node.nodeSize
    }
    if (positions.length > 1) return new TableGroupSelection(doc, positions)
  }

  eq(other: Selection) {
    return other instanceof TableGroupSelection && this.positions.length === other.positions.length &&
      this.positions.every((pos, i) => pos === other.positions[i])
  }

  content() {
    return new Slice(Fragment.fromArray(this.ranges.map(range => range.$from.nodeAfter!)), 0, 0)
  }

  getBookmark() { return new TableGroupBookmark(this.positions) }
  map(doc: PMNode, mapping: Mappable) { return this.getBookmark().map(mapping).resolve(doc) }
  toJSON() { return { type, positions: this.positions } }
  static fromJSON(doc: PMNode, json: { positions: number[] }) {
    return new TableGroupBookmark(json.positions).resolve(doc)
  }
}
Selection.jsonID(type, TableGroupSelection)

class TableGroupBookmark {
  constructor(private positions: readonly number[]) {}
  map(mapping: Mappable) {
    // A deleted table's old position may now hold an unselected neighbour.
    const mapped = this.positions.map(pos => mapping.mapResult(pos))
    return new TableGroupBookmark(mapped.some(result => result.deleted) ? [mapped[0].pos] : mapped.map(result => result.pos))
  }
  resolve(doc: PMNode): Selection {
    return TableGroupSelection.create(doc, this.positions) ??
      Selection.near(doc.resolve(Math.min(this.positions[0] ?? 0, doc.content.size)))
  }
}

export function tableGroupDecorations(selection: TableGroupSelection) {
  const decorations: Decoration[] = []
  selection.ranges.forEach(({ $from, $to }, index) => {
    decorations.push(Decoration.node($from.pos, $to.pos, { 'data-table-order': String(index + 1) }))
    $from.nodeAfter!.descendants((node, offset) => {
      if (node.type.spec.tableRole === 'row') return true
      const pos = $from.pos + 1 + offset
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'selectedCell' }))
      return false
    })
  })
  return DecorationSet.create(selection.$from.doc, decorations)
}

/** A continuous selection can also cover entire tables. Ignore partial
 * endpoints, and follow the direction in which the range was extended. */
export function selectedTablePositions(selection: Selection): readonly number[] {
  if (selection instanceof TableGroupSelection) return selection.positions
  if (selection.empty || !(selection instanceof TextSelection || selection instanceof AllSelection)) return []
  const positions: number[] = []
  selection.$from.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.spec.tableRole !== 'table') return !node.isTextblock
    if (pos < selection.from || pos + node.nodeSize > selection.to) return true
    positions.push(pos)
    return false
  })
  return selection.head < selection.anchor ? positions.reverse() : positions
}
