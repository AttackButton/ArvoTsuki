import type { Node as PMNode } from '@tiptap/pm/model'
import { FIND_LIMITS, type FindApplyQuery, type FindFilter, type FindOccurrence } from '../shared/find-apply'
import { decodeListFormat, STANDARD_LIST_FORMAT, type ListFormat } from '../shared/list-format'
import { branchOffset, headBase, isList, isMediaHead } from './list-depth'
import { effectiveMarker } from './lists'
import { manualReason } from './find-apply-edit'

export { applyOccurrences } from './find-apply-edit'

const words = new Intl.Segmenter('pt-BR', { granularity: 'word' })
const graphemes = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
interface Piece { text: string; pos: number }
interface Passage { text: string; starts: { offset: number; pos: number }[] }
interface HitOffset { from: number; to: number; termIndex: number }

// A null entry is a search barrier. Carrying the list context while walking
// avoids resolving each item from the beginning of a long sibling list.
function* blocks(doc: PMNode, filter: FindFilter, format: ListFormat, byLevel: boolean) {
  const byMarker = filter.kind === 'number' || filter.kind === 'bullet'
  function* visit(parent: PMNode, start: number, depth: number, inherited: ListFormat,
    itemMatches: boolean): Generator<{ node: PMNode; pos: number } | null> {
    const inList = isList(parent.type.name)
    const level = depth + Number(inList) + branchOffset(parent, depth)
    const current = byMarker && parent.attrs.listFormat ? decodeListFormat(parent.attrs.listFormat) ?? inherited : inherited
    let pos = start
    for (let index = 0; index < parent.childCount; index++) {
      const node = parent.child(index)
      if (node.isTextblock) {
        const eligible = filter.kind === 'all' || (byMarker && index === 0 && itemMatches) ||
          (filter.kind === 'heading' && node.type.name === 'heading' && (!filter.level || node.attrs.level === filter.level))
        yield eligible && !(index === 0 && isMediaHead(parent, 1)) ? { node, pos } : null
      } else if (node.isAtom) yield null
      else {
        let matched = false
        if (byMarker && inList) {
          const itemLevel = byLevel ? Math.max(0, headBase(node, level) + Number(node.attrs.lineIndent ?? 0)) : 0
          const marker = effectiveMarker(parent, node, itemLevel, current)
          matched = marker?.kind === filter.kind && (!filter.style || marker.style === filter.style)
        }
        yield* visit(node, pos + 1, level, current, matched)
      }
      pos += node.nodeSize
    }
  }
  yield* visit(doc, 0, 0, format, false)
}

function* pieces(rows: ReturnType<typeof blocks>): Generator<Piece | null> {
  for (const block of rows) {
    if (!block) { yield null; continue }
    let pos = block.pos + 1, start = pos, text = ''
    for (const child of block.node.content.content) {
      if (child.isText) text += child.text
      else if (child.type.name === 'hardBreak') text += '\n'
      else {
        yield { text, pos: start }
        yield null
        text = ''
        start = pos + child.nodeSize
      }
      pos += child.nodeSize
    }
    yield { text, pos: start }
  }
}

function* passages(rows: ReturnType<typeof blocks>): Generator<Passage> {
  let starts: Passage['starts'] = [], lines: string[] = [], offset = 0
  for (const piece of pieces(rows)) {
    if (piece) {
      starts.push({ offset, pos: piece.pos })
      lines.push(piece.text)
      offset += piece.text.length + 1
    } else if (starts.length) {
      yield { text: lines.join('\n'), starts }
      starts = []
      lines = []
      offset = 0
    }
  }
  if (starts.length) yield { text: lines.join('\n'), starts }
}

function positionAt(passage: Passage, offset: number) {
  const starts = passage.starts
  let left = 0, right = starts.length
  while (left + 1 < right) {
    const mid = (left + right) >>> 1
    if (starts[mid].offset > offset) right = mid
    else left = mid
  }
  return starts[left].pos + offset - starts[left].offset
}

function fold(value: string, query: FindApplyQuery) {
  let result = query.accentSensitive ? value.normalize('NFC') : value.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC')
  if (!query.caseSensitive) result = result.toLowerCase().replace(/ς/g, 'σ')
  return result
}

// Folding can remove a combining accent or change the length of a letter.
// Map only complete original graphemes when normalization changes offsets.
function foldedOffsets(text: string, folded: string, query: FindApplyQuery) {
  if (text === folded || /^[\u0000-\u00ff]*$/u.test(text)) return undefined
  const offsets = new Int32Array(folded.length + 1).fill(-1)
  let index = 0
  offsets[0] = 0
  for (const part of graphemes.segment(text)) {
    offsets[index] = part.index
    index += fold(part.segment, query).length
    offsets[index] = part.index + part.segment.length
  }
  return offsets
}

function wordInteriors(text: string) {
  const inside = new Uint8Array(text.length + 1)
  for (const part of words.segment(text)) {
    if (part.isWordLike) inside.fill(1, part.index + 1, part.index + part.segment.length)
  }
  return inside
}

// Keep one next candidate per term. This bounds intermediate work and memory
// even when thirty-two common needles occur thousands of times on one page.
function* literalHits(text: string, needles: string[], query: FindApplyQuery): Generator<HitOffset> {
  const folded = fold(text, query)
  const offsets = foldedOffsets(text, folded, query)
  const inside = query.wholeWord ? wordInteriors(text) : null
  const next = needles.map(() => -1)
  for (let cursor = 0; cursor < folded.length;) {
    let best = -1
    for (let i = 0; i < needles.length; i++) {
      const needle = needles[i]
      if (next[i] < cursor) {
        let at = needle ? folded.indexOf(needle, cursor) : -1
        while (at !== -1) {
          const end = at + needle.length, from = offsets ? offsets[at] : at, to = offsets ? offsets[end] : end
          if (from >= 0 && to >= 0 && !inside?.[from] && !inside?.[to]) break
          at = folded.indexOf(needle, at + 1)
        }
        next[i] = at < 0 ? Infinity : at
      }
      if (next[i] !== Infinity && (best < 0 || next[i] < next[best] ||
          (next[i] === next[best] && needle.length > needles[best].length))) best = i
    }
    if (best < 0) break
    const at = next[best]
    cursor = at + needles[best].length
    yield { from: offsets ? offsets[at] : at, to: offsets ? offsets[cursor] : cursor, termIndex: best }
  }
}

function occurrence(text: string, hit: HitOffset, from: number, to: number): FindOccurrence {
  return { from, to, termIndex: hit.termIndex, before: text.slice(hit.from, hit.to),
    prefix: text.slice(Math.max(0, hit.from - 40), hit.from), suffix: text.slice(hit.to, hit.to + 40) }
}

function* allHits(rows: ReturnType<typeof blocks>, query: FindApplyQuery): Generator<FindOccurrence> {
  const needles = query.terms.map(term => fold(term.find, query))
  if (query.position === 'any') {
    for (const passage of passages(rows)) {
      for (const hit of literalHits(passage.text, needles, query))
        yield occurrence(passage.text, hit, positionAt(passage, hit.from), positionAt(passage, hit.to))
    }
    return
  }
  for (const block of rows) {
    if (!block) continue
    const text = block.node.textBetween(0, block.node.content.size, '', child =>
      child.type.name === 'hardBreak' ? '\n' : '\uFFFC')
    for (const line of text.matchAll(/[^\n]+/g)) {
      let word: Intl.SegmentData | undefined
      for (const part of words.segment(line[0])) {
        if (!part.isWordLike) continue
        word = part
        if (query.position === 'first') break
      }
      if (!word) continue
      const termIndex = query.terms.length === 1 && !query.terms[0].find ? 0 : needles.indexOf(fold(word.segment, query))
      if (termIndex < 0) continue
      const from = line.index + word.index, to = from + word.segment.length
      yield occurrence(text, { from, to, termIndex }, block.pos + 1 + from, block.pos + 1 + to)
    }
  }
}

export function findOccurrences(doc: PMNode, query: FindApplyQuery, format: ListFormat = STANDARD_LIST_FORMAT,
  limit: number = FIND_LIMITS.pageHits, byLevel = true) {
  const hits: FindOccurrence[] = []
  const max = Math.min(limit, FIND_LIMITS.pageHits)
  for (const hit of allHits(blocks(doc, query.filter, format, byLevel), query)) {
    if (hits.length >= max) return { hits, truncated: true }
    const reason = manualReason(doc, query, hit)
    if (reason) hit.manual = reason
    hits.push(hit)
  }
  return { hits, truncated: false }
}
