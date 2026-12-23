import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { Selection, SelectionRange, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'

export type MarkerParts = { marker: boolean; task: boolean; indent?: boolean }
export interface TextSpan {
  from: number; to: number; fromParts?: MarkerParts; toParts?: MarkerParts
  /** A marker pick can span an empty head and its attached block media. */
  wholeBlock?: boolean
}
export function sameMarkerParts(a?: MarkerParts, b?: MarkerParts) {
  return a?.marker === b?.marker && a?.task === b?.task && a?.indent === b?.indent
}

export function startsTextLine(pos: ResolvedPos) {
  if (!pos.parentOffset) return true
  const before = pos.nodeBefore
  return before?.type.name === 'hardBreak' || !!before?.text?.match(/[\r\n]$/)
}

function includeParts(a: MarkerParts | undefined, b: MarkerParts) {
  return { marker: !!a?.marker || b.marker, task: !!a?.task || b.task,
    ...(a?.indent !== undefined || b.indent !== undefined ? { indent: !!a?.indent || !!b.indent } : {}) }
}
type MapPosition = (pos: number, assoc: -1 | 1) => number
const selectionID = 'folio-text-ranges'

/** Chromium displays a single native range. Keep the active one as the main
 * range for the caret, and expose every range to ProseMirror's mark commands. */
export class DisjointTextSelection extends Selection {
  private constructor(doc: PMNode, readonly spans: readonly TextSpan[], main: number, forward: boolean) {
    const ranges = [spans[main], ...spans.filter((_, index) => index !== main)]
      .map(({ from, to }) => new SelectionRange(doc.resolve(from), doc.resolve(to)))
    const { $from, $to } = ranges[0]
    super(forward ? $from : $to, forward ? $to : $from, ranges)
  }

  static create(doc: PMNode, spans: readonly TextSpan[], head: number, forward: boolean): Selection {
    const united: TextSpan[] = []
    for (const span of spans.filter(s => s.from < s.to).toSorted((a, b) => a.from - b.from)) {
      const last = united.at(-1)
      if (!last || span.from > last.to) { united.push({ ...span }); continue }
      if (span.wholeBlock) last.wholeBlock = true
      if (span.from === last.from && span.fromParts) last.fromParts = includeParts(last.fromParts, span.fromParts)
      if (span.to > last.to) {
        last.to = span.to
        last.toParts = span.toParts
      } else if (span.to === last.to && span.toParts) last.toParts = includeParts(last.toParts, span.toParts)
    }
    if (!united.length) return Selection.near(doc.resolve(head))
    const main = united.findIndex(span => span.from <= head && head <= span.to)
    return new DisjointTextSelection(doc, united, Math.max(0, main), forward)
  }

  eq(other: Selection) {
    return other instanceof DisjointTextSelection && this.anchor === other.anchor && this.head === other.head &&
      this.spans.length === other.spans.length && this.spans.every((s, i) =>
        s.from === other.spans[i].from && s.to === other.spans[i].to && !!s.wholeBlock === !!other.spans[i].wholeBlock &&
        sameMarkerParts(s.fromParts, other.spans[i].fromParts) && sameMarkerParts(s.toParts, other.spans[i].toParts))
  }

  /** A list rearrangement can keep a text offset even when the standard
   * ReplaceStep mapping reports that its whole enclosing list was replaced. */
  mapPositions(doc: PMNode, map: MapPosition): Selection {
    return this.getBookmark().mapPositions(map).resolve(doc)
  }

  map(doc: PMNode, mapping: Mappable): Selection { return this.getBookmark().map(mapping).resolve(doc) }
  getBookmark() { return new TextRangesBookmark(this.spans, this.head, this.anchor <= this.head) }
  toJSON() { return { type: selectionID, spans: this.spans, head: this.head, forward: this.anchor <= this.head } }
  static fromJSON(doc: PMNode, json: { spans: TextSpan[]; head: number; forward: boolean }) {
    return DisjointTextSelection.create(doc, json.spans, json.head, json.forward)
  }

  content(): Slice {
    const doc = this.$anchor.doc
    const parts = this.spans.map(({ from, to }) => doc.slice(from, to, true))
    return new Slice(parts.reduce((content, part) => content.append(part.content), Fragment.empty),
      parts[0].openStart, parts.at(-1)!.openEnd)
  }
}
Selection.jsonID(selectionID, DisjointTextSelection)

class TextRangesBookmark {
  constructor(private spans: readonly TextSpan[], private head: number, private forward: boolean) {}
  mapPositions(map: MapPosition) {
    return new TextRangesBookmark(this.spans.map(s => ({ ...s, from: map(s.from, -1), to: map(s.to, 1) })),
      map(this.head, this.forward ? 1 : -1), this.forward)
  }
  map(mapping: Mappable) { return this.mapPositions((pos, assoc) => mapping.map(pos, assoc)) }
  resolve(doc: PMNode): Selection {
    // Deleting a complete paragraph may map an old endpoint to a block
    // boundary. Seek an editable position just as for a native text range.
    const spans = this.spans.flatMap(({ from, to, fromParts, toParts, wholeBlock }): TextSpan[] => {
      if (from >= to) return []
      if (wholeBlock && (!doc.resolve(from).parent.isTextblock || !doc.resolve(to).parent.isTextblock))
        return [{ from, to, fromParts, toParts, wholeBlock }]
      const range = TextSelection.between(doc.resolve(from), doc.resolve(to))
      return range instanceof TextSelection && !range.empty ? [{ from: range.from, to: range.to,
        ...(fromParts && startsTextLine(range.$from) && { fromParts }),
        ...(toParts && (startsTextLine(range.$to) || !range.$from.sameParent(range.$to)) && { toParts }),
      }] : []
    })
    return DisjointTextSelection.create(doc, spans, this.head, this.forward)
  }
}
