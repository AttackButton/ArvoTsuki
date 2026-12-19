import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Mark, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { findTextLinks, plausibleAddress, textLinkCandidates, webAddress } from '../shared/web-links'
import { applyInlineBatch, type InlineEdit } from './find-apply-inline'
import { pickedLinePositions } from './line-selection'
import { findInlineLinks, plainLinksInRange } from './plain-web-links'
import { pickedTableArea, tablePick } from './table-ranges'

type Span = { from: number; to: number }

function selectedRanges(state: EditorState): Span[] {
  const lines = pickedLinePositions(state)
  if (lines.length) return lines.map(pos => ({ from: pos + 1, to: pos + 1 + state.doc.nodeAt(pos)!.content.size }))
  const area = pickedTableArea(state)
  if (area) return Array.from(area.cells, offset => {
    const from = area.tablePos + offset + 2
    return { from, to: from + area.table.nodeAt(offset)!.content.size }
  })
  return state.selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }))
}

export function canConvertWebLinksToText(state: EditorState) {
  return convertWebLinksToText(state)
}

/** Only unlink text. Image marks, embedded cards and library references keep their destinations. */
export function convertWebLinksToText(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { link, noAutoLink } = state.schema.marks
  const ranges = selectedRanges(state).filter(({ from, to }) => from < to)
  const tr = dispatch ? state.tr : undefined
  for (const { from, to } of ranges) {
    for (const literal of plainLinksInRange(state, from, to)) {
      if (!/^https?:\/\//i.test(literal.href)) continue
      if (!tr) return true
      // If only part of an address was selected, both untouched ends still
      // need to open the original address. Split it like an explicit link below.
      if (from > literal.from || to < literal.to)
        tr.addMark(literal.from, literal.to, link.create({ href: literal.href }))
      else tr.addMark(literal.from, literal.to, noAutoLink.create())
    }
  }

  const removed = new Map<number, Span[]>()
  for (const { from, to } of ranges) {
    const doc = tr?.doc ?? state.doc
    let found = false
    doc.nodesBetween(from, to, (node, pos) => {
      if (!tr && found) return false
      // A linked label may wrap a line break. Leaving its mark in place
      // would keep an invisible link in the note's list of destinations.
      if (!node.isText && node.type.name !== 'hardBreak') return !node.isAtom
      const mark = link.isInSet(node.marks)
      if (!mark || !(tr ? webAddress(mark.attrs.href) : plausibleAddress(mark.attrs.href))) return
      found = true
      if (!tr) return
      const span = { from: Math.max(from, pos), to: Math.min(to, pos + node.nodeSize) }
      tr.removeMark(span.from, span.to, mark)
      if (!node.isText) return
      const start = doc.resolve(pos).start()
      const spans = removed.get(start)
      if (spans) spans.push(span)
      else removed.set(start, [span])
    })
    if (!tr && found) return true
  }
  if (!tr?.docChanged || !dispatch) return false

  // An explicit label can itself contain a URL split across multiple marks.
  // Suppress only exposed addresses, even if automatic detection is currently
  // turned off. An ordinary alias needs no extra markup in the saved note.
  for (const [start, spans] of removed) {
    const content = tr.doc.resolve(start).parent.content
    spans.sort((a, b) => a.from - b.from)
    let first = 0
    for (const literal of findInlineLinks(content)) {
      if (!webAddress(literal.href)) continue
      const left = start + literal.from, right = start + literal.to
      while (first < spans.length && spans[first].to <= left) first++
      for (let i = first; i < spans.length && spans[i].from < right; i++)
        tr.addMark(Math.max(left, spans[i].from), Math.min(right, spans[i].to), noAutoLink.create())
    }
  }
  if (pickedLinePositions(state).length) tr.setSelection(state.selection.getBookmark().resolve(tr.doc))
  dispatch(closeHistory(tr))
  return true
}

type LinkEdit = InlineEdit & { mark: Mark }

/** Scan the selected text and the rest of its two boundary tokens. Clipping
 * first could turn a partial path or the domain of an email into a new URL. */
function selectedAddresses(state: EditorState, validate: boolean, edits?: LinkEdit[]) {
  const { link } = state.schema.marks
  let found = false
  for (const { from, to } of selectedRanges(state)) {
    if (from >= to) continue
    const active = plainLinksInRange(state, from, to)
    let next = 0
    state.doc.nodesBetween(from, to, (block, pos) => {
      if (found && !edits) return false
      if (!block.isTextblock) return !block.isAtom
      if (block.type.spec.code || !block.type.allowsMarkType(link)) return false
      const start = pos + 1
      let left = Math.max(from - start, 0), right = Math.min(to - start, block.content.size)
      if (left >= right) return false
      const text = block.textBetween(0, block.content.size, '', ' ')
      if (!/(?:https?:\/\/|www\.)/i.test(text.slice(left, right))) return false
      while (left && !/\s/.test(text[left - 1])) left--
      while (right < text.length && !/\s/.test(text[right])) right++
      const context = text.slice(left, right)
      const candidates = validate ? findTextLinks(context) : textLinkCandidates(context)
      let index = 0, offset = start
      candidate: for (const address of candidates) {
        const a = start + left + address.from, b = start + left + address.to
        if (a < from || b > to || !/^https?:\/\//i.test(address.href)) continue
        while (next < active.length && active[next].to <= a) next++
        if (next < active.length && active[next].from < b) continue
        // Walk each paragraph in order, even when an address crosses several
        // differently formatted runs. Reject the entire URL if any part is protected.
        while (offset + block.child(index).nodeSize <= a) offset += block.child(index++).nodeSize
        const parts: PMNode[] = []
        const mark = edits && link.create({ href: address.href })
        for (let i = index, cursor = offset; cursor < b; i++) {
          const node = block.child(i)
          if (!node.isText || node.marks.some(m => m.type === link || m.type.spec.code || m.type.excludes(link))) continue candidate
          const end = cursor + node.nodeSize
          if (mark) parts.push(node.cut(Math.max(0, a - cursor), Math.min(end, b) - cursor).mark(mark.addToSet(node.marks)))
          cursor = end
        }
        found = true
        if (!edits || !mark) return false
        edits.push({ from: a, to: b, mark, content: Fragment.fromArray(parts), changesText: false })
      }
      return false
    })
    if (found && !edits) break
  }
  return found
}

export function canConvertTextToWebLinks(state: EditorState): boolean {
  return selectedAddresses(state, false)
}

export function convertTextToWebLinks(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!dispatch) return selectedAddresses(state, true)
  const edits: LinkEdit[] = []
  if (!selectedAddresses(state, true, edits)) return false
  const tr = state.tr
  // Avoid retaining one intermediate copy of the document per URL in large selections.
  if (edits.length > 64) {
    applyInlineBatch(state, tr, edits.sort((a, b) => a.from - b.from))
    const pick = tablePick.getState(state)
    if (pick) tr.setMeta(tablePick, pick)
  } else {
    for (const { from, to, mark } of edits) tr.addMark(from, to, mark)
    if (pickedLinePositions(state).length) tr.setSelection(state.selection.getBookmark().resolve(tr.doc))
  }
  dispatch(closeHistory(tr))
  return true
}
