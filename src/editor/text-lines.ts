import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'

/** Soft Markdown breaks live in text; explicit breaks and pasted HTML
 * breaks are inline nodes. Offsets are relative to the textblock content. */
export function* inlineLineBreaks(block: PMNode): Generator<{ offset: number; width: number }> {
  let offset = 0
  for (const child of block.content.content) {
    if (child.type.name === 'hardBreak') yield { offset, width: child.nodeSize }
    else if (child.isText) {
      for (const match of child.text!.matchAll(/\r\n|[\r\n]/g))
        yield { offset: offset + match.index, width: match[0].length }
    }
    offset += child.nodeSize
  }
}

/** Offsets in the document, excluding the neighboring break(s). */
export function logicalLineAt(pos: ResolvedPos) {
  const start = pos.start()
  let from = start, to = pos.end()
  let before: number | undefined, after: number | undefined
  for (const { offset, width } of inlineLineBreaks(pos.parent)) {
    if (offset >= pos.parentOffset) {
      to = start + offset
      after = to + width
      break
    }
    before = start + offset
    from = before + width
  }
  return { from, to, before, after }
}

export const textOnly = { marker: false, task: false, indent: false }
const words = new Intl.Segmenter('pt-BR', { granularity: 'word' })

function wordAt(pos: ResolvedPos, line: ReturnType<typeof logicalLineAt>, affinity: number): TextSpan | undefined {
  const text = pos.parent.textBetween(line.from - pos.start(), line.to - pos.start(), '', '\uFFFC')
  // At a caret boundary the pointer can be over either neighboring glyph.
  const offset = pos.pos - line.from - Number(affinity < 0)
  const part = words.segment(text).containing(Math.max(0, Math.min(offset, text.length - 1)))
  if (!part?.isWordLike) return
  const from = line.from + part.index
  return { from, to: from + part.segment.length, fromParts: from === line.from ? textOnly : undefined }
}

/** Ctrl+click edits just the clicked word or line. A marker click provides
 * the line span including the prefix or attached media. A range spanning
 * several lines keeps its exact ends chosen by Shift or drag. */
export function toggleTextAt(pos: ResolvedPos, spans: readonly TextSpan[], wholeLine: boolean | TextSpan, affinity = 0) {
  const line = logicalLineAt(pos)
  const { doc } = pos
  const { from, to } = typeof wholeLine === 'object' ? wholeLine : line
  const hit = spans.find(s => s.from <= pos.pos && pos.pos <= s.to)
  const full = hit && hit.from <= from && hit.to >= to
  const isolated = full && hit.from === from && hit.to === to
  const word = wholeLine ? undefined : wordAt(pos, line, affinity)
  if (!wholeLine && !word && (!hit || (hit.from >= from && hit.to <= to))) return

  const remaining: TextSpan[] = []
  for (const span of spans) {
    if (wholeLine ? span.to <= from || span.from >= to : span !== hit) {
      remaining.push(span)
      continue
    }
    if (span.from < from) {
      const prior = line.before ?? TextSelection.findFrom(doc.resolve(from - 1), -1, true)?.head
      if (prior !== undefined) remaining.push({ from: span.from, to: prior, fromParts: span.fromParts })
    }
    if (span.to > to) {
      const next = line.after ?? TextSelection.findFrom(doc.resolve(to + 1), 1, true)?.head
      if (next !== undefined) remaining.push({ from: next, to: span.to, toParts: span.toParts })
    }
  }
  if (wholeLine && !full) remaining.push(wholeLine === true ? { from, to, fromParts: textOnly } : wholeLine)
  else if (word && (!hit || (isolated && (word.from !== from || word.to !== to)))) remaining.push(word)
  return DisjointTextSelection.create(doc, remaining, wholeLine ? to : word?.to ?? pos.pos, true)
}
