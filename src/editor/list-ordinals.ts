import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { AllSelection, type Transaction } from '@tiptap/pm/state'
import type { NumberStyle } from '../shared/list-format'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from './line-selection'
import { visitMarkerLines, type OutlineMarker } from './list-depth'
import { markerLineBreaks } from './marker-lines'

export function consecutiveLists(left: PMNode | null, right: PMNode | null): boolean {
  if (!left || !right || left.type !== right.type || left.attrs.listFormat !== right.attrs.listFormat) return false
  return left.type.name !== 'orderedList' || (left.attrs.type === right.attrs.type &&
    right.attrs.start === left.attrs.start + left.childCount)
}

function numberedLine(doc: PMNode, line: number) {
  const $line = doc.resolve(line)
  if ($line.parent.type.name !== 'listItem' || $line.index() !== 0) return null
  const list = $line.node(-1)
  if (list.type.name !== 'orderedList') return null
  return { line, listPos: $line.before(-1), ordinal: Number(list.attrs.start) + $line.index(-1) }
}
type NumberedLine = NonNullable<ReturnType<typeof numberedLine>>

function caretLine(editor: Editor) {
  const { $from, empty } = editor.state.selection
  return empty && $from.parent.isTextblock && !markerLineBreaks(editor.state).hasContinuation
    ? numberedLine(editor.state.doc, $from.before()) : null
}

export function markerOrdinal(editor: Editor): number | null {
  return caretLine(editor)?.ordinal ?? null
}

function numberedLines(doc: PMNode, lines: readonly number[]) {
  return lines.map(line => numberedLine(doc, line)).filter(row => row !== null)
}

function pickedNumbers(editor: Editor) {
  const { state } = editor
  return hasPickedMarkers(state) ? numberedLines(state.doc, pickedLinePositions(state).toSorted((a, b) => a - b)) : []
}

export function groupNumbering(editor: Editor) {
  const rows = pickedNumbers(editor)
  if (!rows.length) return null
  const start = rows[0].ordinal
  return { start, count: rows.length, discontinuous: rows.some((row, index) => row.ordinal !== start + index) }
}

export function renumberMarkerGroup(editor: Editor): boolean {
  const rows = pickedNumbers(editor)
  return rows.length > 0 && renumber(editor, rows, rows[0].ordinal)
}

/** Each edited marker starts a run at its visible level. Descendant runs
 * have independent counters and end when the outline returns to a parent. */
export function renumberFollowing(tr: Transaction, lines: readonly number[], styleAt: StyleAt,
  followingStyle?: NumberStyle) {
  if (!lines.length) return lines
  const targets = new Set(lines)
  const active = new Map<number, { style: NumberStyle; ordinal: number; shifted: boolean }>()
  const numbers = new Map<number, number>(), lists = new Set<number>()
  const from = lines.reduce((a, b) => Math.min(a, b))
  const last = lines.reduce((a, b) => Math.max(a, b))
  const doc = tr.doc
  visitMarkerLines(doc, from, doc.content.size, (pos, level, marker) => {
    for (const depth of active.keys()) if (depth > level) active.delete(depth)
    if (pos > last && !active.size) return false
    const previous = active.get(level)
    const target = targets.has(pos)
    if (!target && !previous) return
    if (marker?.list.type.name !== 'orderedList') {
      // An explicit format change skips other markers without counting them.
      if (!followingStyle || !marker) active.delete(level)
      return
    }
    const style = followingStyle ?? styleAt(marker, level)
    if (!target && style !== previous?.style) {
      active.delete(level)
      return
    }
    const saved = Number(marker.list.attrs.start) + marker.index
    // A selected row can retain its own explicit restart. If an intervening
    // successor just shifted, count the next selected row from its new value.
    const ordinal = previous?.style === style && (!target || previous.shifted) ? previous.ordinal + 1 : saved
    if (!Number.isSafeInteger(ordinal)) {
      active.delete(level)
      return
    }
    numbers.set(pos, ordinal)
    lists.add(marker.listPos)
    active.set(level, { style, ordinal, shifted: saved !== ordinal })
  }, () => active.clear(), true)
  return applyNumbering(tr, numbers, lists, lines, followingStyle)
}

function applyNumbering(tr: Transaction, numbers: Map<number, number>, lists: Set<number>, lines: readonly number[],
  followingStyle?: NumberStyle) {
  const firstStep = tr.steps.length
  const selection = tr.selection, marks = tr.storedMarks
  const picks = pickedLinePositions(tr)
  writeOrdinals(tr, numbers, lists, followingStyle)
  if (tr.steps.length === firstStep) return lines
  const mapping = tr.mapping.slice(firstStep)
  if (picks.length) setPickedLines(tr, picks.map(line => mapping.map(line)), hasPickedMarkers({ selection }))
  if (marks) tr.setStoredMarks(marks)
  return lines.map(line => mapping.map(line))
}

interface NumberedPeer extends NumberedLine {
  level: number
  style: NumberStyle
  list: PMNode
  index: number
  previous?: NumberedPeer
  nextOrdinal?: number
  moved?: boolean
}

type StyleAt = (marker: OutlineMarker, level: number) => NumberStyle

function numberedPeers(doc: PMNode, styleAt: StyleAt, end = doc.content.size) {
  const rows: NumberedPeer[] = []
  const peers = new Map<number, NumberedPeer>()
  visitMarkerLines(doc, 0, end, (line, level, marker) => {
    for (const depth of peers.keys()) if (depth > level) peers.delete(depth)
    if (marker?.list.type.name !== 'orderedList') {
      peers.delete(level)
      return
    }
    const style = styleAt(marker, level)
    const previous = peers.get(level)
    const ordinal = Number(marker.list.attrs.start) + marker.index
    const row = { line, level, ordinal, listPos: marker.listPos, list: marker.list, index: marker.index, style,
      previous: previous?.style === style ? previous : undefined }
    rows.push(row)
    peers.set(level, row)
  }, () => peers.clear(), true)
  return rows
}

export type PastedNumber = (list: PMNode, index: number, previous?: PMNode) => boolean
export type NumberSlot = { level: number; occupied: boolean }

// A saved start can continue a previous list across an indented paragraph.
// An Enter preview has no number of its own. An existing blank item does.
export function renumberPasted(tr: Transaction, end: number, styleAt: StyleAt,
  automatic: PastedNumber, slot?: NumberSlot) {
  const numbers = new Map<number, number>(), lists = new Set<number>()
  for (const row of numberedPeers(tr.doc, styleAt, slot ? undefined : end)) {
    const previous = row.previous
    const continues = previous && Number(previous.list.attrs.start) + previous.index + 1 === row.ordinal
    const inserted = automatic(row.list, row.index, continues ? previous.list : undefined)
    const expected = previous?.nextOrdinal
    if (!inserted && (row.line < end || row.ordinal !== expected)) continue
    const value = (previous?.ordinal ?? 0) + 1
    if (row.level === slot?.level)
      row.nextOrdinal = inserted ? expected ?? value + Number(slot.occupied) : row.ordinal + 1
    if (!Number.isSafeInteger(value) || value === row.ordinal) continue
    numbers.set(row.line, value)
    lists.add(row.listPos)
    row.ordinal = value
  }
  if (numbers.size) applyNumbering(tr, numbers, lists, [])
}

/** Indenting and unmarking preserve the order of the surviving numbers.
 * Follow the original sequence across wrapper changes, including removals
 * that leave an ordinary paragraph or a checkbox between two siblings. */
export function reconcileNumbering(tr: Transaction, before: PMNode, styleAt: StyleAt, auto: boolean,
  removed: ReadonlySet<number>) {
  const original = numberedPeers(before, styleAt)
  const current = numberedPeers(tr.doc, styleAt)
  const numbers = new Map<number, number>(), lists = new Set<number>()
  let index = 0
  for (const old of original) {
    // A separate list with a different start is a deliberate restart.
    const previous = old.previous
    const continues = previous && (previous.listPos === old.listPos || previous.ordinal + 1 === old.ordinal)
    const slot = continues ? previous.nextOrdinal ?? old.ordinal : old.ordinal
    if (removed.has(old.line)) {
      if (auto) old.nextOrdinal = slot
      continue
    }
    const row = current[index++]
    if (!row) return
    const peer = row.previous
    row.moved = row.level !== old.level
    let value = slot
    if (row.moved) {
      // At the new level, continue an existing run or start a sublist.
      // Preserve a custom start on the first item of an independent run.
      const customStart = !continues && old.line === old.listPos + 2 && old.ordinal > 1
      value = customStart ? old.ordinal : (peer?.ordinal ?? 0) + 1
      // Tab vacates the old slot. After promotion the remaining children
      // belong to the promoted item and start their own sublist.
      if (auto) old.nextOrdinal = row.level > old.level ? slot : 1
    } else if (auto) {
      if (peer?.moved && (continues || peer.ordinal === old.ordinal)) value = peer.ordinal + 1
      if (value !== old.ordinal) old.nextOrdinal = value + 1
    }
    if (!Number.isSafeInteger(value)) continue
    if (value !== row.ordinal) {
      numbers.set(row.line, value)
      lists.add(row.listPos)
      if (peer && (peer.moved || row.moved)) numbers.set(peer.line, peer.ordinal)
      row.ordinal = value
    }
  }
  if (numbers.size && index === current.length) applyNumbering(tr, numbers, lists, [])
}

/** Number visual siblings even when indent offsets place them in different
 * Markdown lists, or put several visual levels in the same list. */
export function continueSelectedNumbering(tr: Transaction, before: PMNode, original: readonly number[],
  lines: readonly number[]): readonly number[] {
  if (lines.length < 2) return lines
  const targets = new Map<number, NumberedLine | null>()
  let end = 0
  for (const [i, line] of lines.entries()) {
    targets.set(line, numberedLine(before, original[i]))
    end = Math.max(end, line + 1)
  }
  const wholeNote = tr.selection instanceof AllSelection
  const counts = new Map<number, { ordinal: number; lastSaved?: number }>()
  const changes = new Map<number, number>()
  const lists = new Set<number>()
  visitMarkerLines(tr.doc, 0, end, (line, level, marker) => {
    for (const depth of counts.keys()) if (depth > level) counts.delete(depth)
    if (marker?.list.type.name !== 'orderedList') return
    const current = Number(marker.list.attrs.start) + marker.index
    const old = targets.get(line)
    if (old === undefined) {
      counts.set(level, { ordinal: current, lastSaved: current })
      return
    }
    const previous = counts.get(level)
    // Compare against the old sequence to distinguish a deliberate start
    // from a saved continuation that needs to move when inserting a sibling.
    const lastSaved = previous?.lastSaved
    const startsList = old && old.line === old.listPos + 2
    const restart = startsList && old.ordinal !== (lastSaved ?? 0) + 1
    const keepStart = restart && (wholeNote || (old.ordinal !== 1 && old.ordinal !== lastSaved))
    const ordinal = keepStart ? old.ordinal : (previous?.ordinal ?? 0) + 1
    counts.set(level, { ordinal, lastSaved: old?.ordinal ?? lastSaved })
    if (ordinal !== current) {
      changes.set(line, ordinal)
      lists.add(marker.listPos)
    }
  }, () => counts.clear())
  if (!changes.size) return lines
  const firstStep = tr.steps.length
  writeOrdinals(tr, changes, lists)
  const mapping = tr.mapping.slice(firstStep)
  return lines.map(line => mapping.map(line))
}

function renumber(editor: Editor, rows: NumberedLine[], start: number, style?: NumberStyle) {
  if (!rows.length || !Number.isSafeInteger(start + (rows.length - 1))) return false
  const { state } = editor
  const { tr } = state
  writeSequence(tr, rows, start, style)
  if (!tr.docChanged) return true
  if (pickedLinePositions(state).length) {
    const mapped = pickedLinePositions(state).map(pos => tr.mapping.map(pos))
    setPickedLines(tr, mapped, hasPickedMarkers(state))
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  editor.view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

export function setTypedOrdinal(tr: Transaction, ordinal: number, style?: NumberStyle) {
  const row = numberedLine(tr.doc, tr.selection.$from.before())
  if (row) writeSequence(tr, [row], ordinal, style)
}

function writeSequence(tr: Transaction, rows: NumberedLine[], start: number, style?: NumberStyle) {
  const numbers = new Map(rows.map((row, index) => [row.line, start + index]))
  const lists = new Set(rows.map(row => row.listPos))
  writeOrdinals(tr, numbers, lists, style)
}

/** Split just before a new run, including untouched items whose original
 * ordinals must survive. All input positions refer to this transaction's doc. */
export function writeOrdinals(tr: Transaction, numbers: Map<number, number>, lists: Set<number>, style?: NumberStyle) {
  const doc = tr.doc
  const firstStep = tr.steps.length
  const splits: { pos: number; list: PMNode; start: number }[] = []
  const joins: number[] = []
  for (const listPos of lists) {
    const list = doc.nodeAt(listPos)!
    let next = Number(list.attrs.start)
    list.forEach((item, offset, index) => {
      const itemPos = listPos + 1 + offset
      const target = numbers.get(itemPos + 1)
      const ordinal = target ?? Number(list.attrs.start) + index
      if (ordinal !== next) {
        if (!index) tr.setNodeAttribute(listPos, 'start', ordinal)
        else splits.push({ pos: itemPos, list, start: ordinal })
      }
      if (target !== undefined && style && item.attrs.numberPrefix) tr.setNodeAttribute(itemPos, 'numberPrefix', null)
      if (target !== undefined && style && item.attrs.markerStyle !== style)
        tr.setNodeAttribute(itemPos, 'markerStyle', style)
      next = ordinal + 1
    })
    const previous = doc.resolve(listPos).nodeBefore
    if (previous?.type === list.type && numbers.has(listPos + 2) &&
      numbers.has(listPos - previous.lastChild!.nodeSize)) joins.push(listPos)
  }
  // Attribute steps keep positions stable. Apply structural splits backwards
  // so each boundary still refers to the original item in its original list.
  for (const split of splits.sort((a, b) => b.pos - a.pos)) {
    tr.split(split.pos, 1, [{ type: split.list.type, attrs: { ...split.list.attrs, start: split.start } }])
  }
  if (tr.steps.length === firstStep) return
  for (const join of joins) {
    const $join = tr.doc.resolve(tr.mapping.slice(firstStep).map(join))
    if (consecutiveLists($join.nodeBefore, $join.nodeAfter)) tr.join($join.pos)
  }
}
