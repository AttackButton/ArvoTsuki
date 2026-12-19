import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from './line-selection'
import { MediaRangeSelection } from './media-range-selection'

export const TEXT_CASE_LABELS = {
  upper: t('Todas em maiúsculas'),
  lower: t('Todas em minúsculas'),
  words: t('Inicial de cada palavra em maiúscula'),
  lines: t('Inicial de cada linha em maiúscula'),
}
export type TextCaseMode = keyof typeof TEXT_CASE_LABELS
type Scope = 'selection' | 'lines' | 'page'
const words = new Intl.Segmenter('pt-BR', { granularity: 'word' })

function initialLetters(text: string, mode: TextCaseMode) {
  const starts = new Set<number>()
  function add(segment: string, start: number) {
    const letter = segment.search(/\p{L}/u)
    if (letter >= 0) starts.add(start + letter)
  }
  if (mode === 'words') {
    for (const part of words.segment(text)) if (part.isWordLike) add(part.segment, part.index)
  } else if (mode === 'lines') {
    for (const line of text.matchAll(/[^\n\r\u2028\u2029]+/gu)) add(line[0], line.index)
  }
  return starts
}

// Use the full paragraph for word and line boundaries, including words split
// by inline marks. Offsets connect the original UTF-16 positions to the
// result even for characters such as ß → SS or İ → i + combining dot.
function convert(text: string, mode: TextCaseMode) {
  const starts = initialLetters(text, mode)
  const lower = mode === 'upper' ? '' : text.toLocaleLowerCase('pt-BR')
  let result = '', index = 0, lowerIndex = 0
  const offsets = [0]
  for (const char of text) {
    const lowerSize = mode === 'upper' ? 0 : char.toLowerCase().length
    const next = mode === 'upper' || starts.has(index)
      ? char.toLocaleUpperCase('pt-BR') : lower.slice(lowerIndex, lowerIndex + lowerSize)
    if (char.length === 2) offsets.push(result.length + 1)
    result += next
    offsets.push(result.length)
    index += char.length
    lowerIndex += lowerSize
  }
  return { result, offsets }
}

function sourceRanges(state: EditorState, scope: Scope): readonly TextSpan[] {
  const { doc, selection } = state
  if (scope === 'page') return [{ from: 0, to: doc.content.size }]
  if (selection instanceof DisjointTextSelection) return selection.spans
  const picks = pickedLinePositions(state)
  if (picks.length) {
    if (scope === 'selection' && hasPickedMarkers(state)) return []
    return picks.toSorted((a, b) => a - b).map(pos => ({ from: pos + 1, to: pos + 1 + doc.nodeAt(pos)!.content.size }))
  }
  if (scope === 'selection' && selection.empty) return []
  return selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }))
}

interface SelectedBlock { node: PMNode; spans: TextSpan[] }
function selectedBlocks(state: EditorState, scope: Scope) {
  const blocks = new Map<number, SelectedBlock>()
  for (const range of sourceRanges(state, scope)) {
    const add = (node: PMNode, pos: number) => {
      if (!node.isTextblock) return
      const from = Math.max(0, range.from - pos - 1)
      const to = Math.min(node.content.size, range.to - pos - 1)
      // A selection may contain just the paragraph break after this line.
      // At offset zero in the next paragraph, that next line is still outside.
      if (from < to || (scope === 'lines' && from === to && (range.from === range.to || range.to > pos + 1))) {
        const block = blocks.get(pos) ?? { node, spans: [] }
        block.spans.push({ from, to })
        blocks.set(pos, block)
      }
      return false
    }
    if (range.from === range.to) {
      const at = state.doc.resolve(range.from)
      if (at.parent.isTextblock) add(at.parent, at.before())
    } else state.doc.nodesBetween(range.from, range.to, add)
  }
  return blocks
}

// Expand to hard line boundaries for the separate “Linhas da seleção” scope.
function wholeLines(spans: TextSpan[], text: string) {
  const lines: TextSpan[] = []
  const normalized = text.replace(/[\r\u2028\u2029]/g, '\n')
  for (const span of spans) {
    const from = span.from ? normalized.lastIndexOf('\n', span.from - 1) + 1 : 0
    const end = normalized.indexOf('\n', Math.max(span.from, span.to - 1))
    const to = end < 0 ? text.length : end
    const previous = lines.at(-1)
    if (previous && previous.to >= from) previous.to = Math.max(previous.to, to)
    else lines.push({ from, to })
  }
  return lines
}

interface Edit extends TextSpan { text: string; marks: readonly Mark[] }

export function textCaseTransaction(state: EditorState, mode: TextCaseMode, scope: Scope): Transaction {
  const tr = state.tr
  const edits: Edit[] = []
  const lengthChanges: { end: number; delta: number }[] = []
  for (const [pos, { node, spans }] of selectedBlocks(state, scope)) {
    const text = node.textBetween(0, node.content.size, '', leaf => leaf.type.name === 'hardBreak' ? '\n' : '\uFFFC')
    const { result, offsets } = convert(text, mode)
    if (text === result) continue
    const ranges = scope === 'lines' ? wholeLines(spans, text) : spans
    let rangeIndex = 0
    node.forEach((child, offset) => {
      if (!child.isText) return
      const end = offset + child.nodeSize
      while (rangeIndex < ranges.length && ranges[rangeIndex].to <= offset) rangeIndex++
      for (let i = rangeIndex; i < ranges.length && ranges[i].from < end; i++) {
        const from = Math.max(offset, ranges[i].from), to = Math.min(end, ranges[i].to)
        const replacement = result.slice(offsets[from], offsets[to])
        if (replacement === text.slice(from, to)) continue
        edits.push({ from: pos + 1 + from, to: pos + 1 + to, text: replacement, marks: child.marks })
        for (let j = from + 1; j <= to; j++) {
          const delta = offsets[j] - offsets[j - 1] - 1
          if (delta) lengthChanges.push({ end: pos + 1 + j, delta })
        }
      }
    })
  }
  if (!edits.length) return tr
  for (const { from, to, text, marks } of edits.reverse()) tr.replaceWith(from, to, state.schema.text(text, marks))
  const map = (pos: number) => {
    let next = pos
    for (const change of lengthChanges) {
      if (change.end > pos) break
      next += change.delta
    }
    return next
  }
  const sel = state.selection
  if (sel instanceof DisjointTextSelection) tr.setSelection(sel.mapPositions(tr.doc, map))
  else if (sel instanceof MediaRangeSelection) tr.setSelection(MediaRangeSelection.create(tr.doc, map(sel.anchor), map(sel.head)))
  else if (sel instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, map(sel.anchor), map(sel.head)))
    const picks = pickedLinePositions(state)
    if (picks.length) setPickedLines(tr, picks.map(map), hasPickedMarkers(state))
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return closeHistory(tr)
}
