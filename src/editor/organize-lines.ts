import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { CellSelection } from '@tiptap/pm/tables'
import { encodeListFormat } from '../shared/list-format'
import { DisjointTextSelection } from './disjoint-text-selection'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from './line-selection'
import { sortLines, type LineSortCriterion } from './line-sort-criteria'
import { getListFormat } from './lists'
import { markerLineBreaks, splitMarkerLines } from './marker-lines'
import { MediaRangeSelection } from './media-range-selection'
import { absolutePosition, replaceOutline, rowEnd, textRangeRows, type OutlineRow } from './moved-outline-blocks'
import { canOrganizeInlineLines, organizeInlineLines } from './organize-inline-lines'
import { outlineAt, type OutlineLine } from './outline-movement'

type Family = Map<OutlineLine | null, OutlineLine[]>

function rowMargin(row: OutlineLine) {
  return row.level - Number(!!row.list)
}

// The Markdown tree owns list children. Ordinary paragraphs may form another
// branch solely through their visual indentation within the same container.
function families(lines: OutlineLine[]) {
  const children: Family = new Map()
  const paths: Family = new Map()
  for (const line of lines) {
    const path = paths.get(line.owner) ?? []
    while (path.length && (rowMargin(path.at(-1)!) >= rowMargin(line) ||
      path.at(-1)!.quotes.at(-1) !== line.quotes.at(-1))) path.pop()
    const parent = path.at(-1) ?? line.owner
    const siblings = children.get(parent) ?? []
    siblings.push(line)
    children.set(parent, siblings)
    const head = line.headCount ? line.node.firstChild! : line.node
    if (line.headCount < 2 && head.isTextblock && !head.content.size) path.length = 0
    else path.push(line)
    paths.set(line.owner, path)
  }
  return children
}

function sortScope(state: Pick<EditorState, 'doc' | 'selection'>, wholePage: boolean) {
  const doc = state.doc
  const selection = wholePage ? new AllSelection(doc) : state.selection
  const picks = pickedLinePositions({ selection })
  const positions = new Set(picks)
  let inspected = selection
  if (picks.length) {
    const ordered = picks.toSorted((a, b) => a - b)
    const end = ordered.at(-1)!
    inspected = MediaRangeSelection.create(doc, ordered[0] + 1, end + doc.nodeAt(end)!.nodeSize - 1)
  }
  const outline = outlineAt(inspected, undefined, 'sort')
  if (!outline) return
  const { lines, a, b } = outline
  const children = families(lines)
  const chosen = new Set<OutlineLine>()
  if (picks.length) {
    for (const line of lines) {
      if (positions.has(line.pos + Number(line.headCount > 0))) chosen.add(line)
    }
  } else if (selection.empty) {
    const parent = lines[a]
    for (const child of children.get(parent) ?? []) chosen.add(child)
    // A list immediately following a caption can start at the left margin.
    // It is a child group for this command even without a wrapper in Markdown.
    if (!chosen.size && !parent.headCount && parent.node.isTextblock && parent.node.content.size) {
      for (let i = a + 1; i < lines.length;) {
        const row = lines[i]
        if (!row.list || row.owner !== parent.owner || rowMargin(row) !== rowMargin(parent)) break
        chosen.add(row)
        i = row.end + 1
      }
    }
  } else if (selection instanceof DisjointTextSelection) {
    for (const span of textRangeRows(lines, selection))
      for (let i = span.first; i <= span.last; i++) chosen.add(lines[i])
  } else {
    for (let i = a; i <= b; i++) chosen.add(lines[i])
  }

  const groups: OutlineLine[][] = []
  for (const siblings of children.values()) {
    // Independent quotes and structural parents keep their own ordering.
    const byOwner = new Map<OutlineLine | null, Map<PMNode | undefined, OutlineLine[]>>()
    for (const row of siblings) {
      if (!chosen.has(row)) continue
      const quoted = byOwner.get(row.owner) ?? new Map<PMNode | undefined, OutlineLine[]>()
      byOwner.set(row.owner, quoted)
      const quote = row.quotes.at(-1)
      const group = quoted.get(quote) ?? []
      quoted.set(quote, group)
      group.push(row)
      if (group.length === 2) groups.push(group)
    }
  }
  return { outline, children, groups, chosen }
}

function prepare(state: EditorState, wholePage: boolean, moveChildren: boolean) {
  const tr = state.tr
  let scope = sortScope(tr, wholePage)
  const selection = wholePage ? new AllSelection(tr.doc) : tr.selection
  if (scope && (!selection.empty || pickedLinePositions(tr).length)) {
    const { breaks, multiple } = markerLineBreaks({ doc: tr.doc, selection })
    if (multiple && breaks.length) {
      // Only promote selected plain text rows. A newline inside a table,
      // a multi-paragraph list item or a carried subtree belongs to its block.
      const heads = new Set<number>()
      const grouped = new Set(scope.groups.flat())
      const { children, chosen } = scope
      function visit(row: OutlineLine) {
        if (chosen.has(row) && !row.headCount && row.node.isTextblock) heads.add(row.pos)
        if (!moveChildren || !grouped.has(row))
          for (const child of children.get(row) ?? []) visit(child)
      }
      for (const row of children.get(null) ?? []) visit(row)
      const selectedBreaks = breaks.filter(pos => heads.has(tr.doc.resolve(pos).before()))
      if (selectedBreaks.length) {
        splitMarkerLines(tr, selectedBreaks, pickedLinePositions(tr))
        scope = sortScope(tr, wholePage)
      }
    }
  }
  return { tr, scope }
}

export function canOrganizeLines(state: EditorState, wholePage = false) {
  return canOrganizeInlineLines(state, wholePage) || !!prepare(state, wholePage, true).scope?.groups.length
}

function arrangeRows(scope: NonNullable<ReturnType<typeof sortScope>>, criterion: LineSortCriterion, moveChildren: boolean) {
  const { children, groups } = scope
  const incoming = new Map<OutlineLine, OutlineLine>()
  for (const group of groups) {
    const ordered = sortLines(group, criterion)
    group.forEach((slot, index) => incoming.set(slot, ordered[index]))
  }

  const roots: OutlineRow[] = []
  let changed = false
  const holders = new Map<OutlineLine, OutlineRow | null>()
  const orderedCounts = new Map<number, number>()
  function append(slot: OutlineLine, keepBranch: boolean) {
    const row = keepBranch ? slot : incoming.get(slot) ?? slot
    if (row !== slot) changed = true
    // If ordinary paragraphs split one numbered list into several runs,
    // count the items in their new order, preserving each list's own start.
    if (row.list?.type.name === 'orderedList') {
      row.index = orderedCounts.get(row.listPos) ?? 0
      orderedCounts.set(row.listPos, row.index + 1)
    }
    const owner = slot.owner ? holders.get(slot.owner) ?? null : null
    row.parent = owner
    if (owner) owner.children.push(row)
    else roots.push(row)

    const branch = moveChildren ? row : slot
    holders.set(branch, row.headCount ? row : owner)
    const preserve = keepBranch || (moveChildren && incoming.has(slot))
    for (const child of children.get(branch) ?? []) append(child, preserve)
  }
  for (const row of children.get(null) ?? []) append(row, false)
  return changed ? roots : null
}

// A logical line may share the same Markdown list node with hundreds of
// others. ReplaceStep reports the wrapper replaced, so restore the caret and
// selected positions using the offsets from the rebuilt outline instead.
function restoreSelection(tr: Transaction, selection: Selection, lines: OutlineLine[], start: number) {
  const { doc } = tr
  const picks = pickedLinePositions({ selection })
  const moved = (row: OutlineRow, pos: number) => absolutePosition(row, start) + pos - row.pos
  const rowAt = (pos: number) => lines.findLast(line => line.pos <= pos) ?? lines[0]
  if (selection instanceof AllSelection) {
    tr.setSelection(new AllSelection(doc))
  } else if (selection instanceof NodeSelection) {
    const pos = Math.max(0, Math.min(doc.content.size, moved(rowAt(selection.from), selection.from)))
    if (doc.nodeAt(pos)?.type === selection.node.type) tr.setSelection(NodeSelection.create(doc, pos))
    else tr.setSelection(TextSelection.near(doc.resolve(pos)))
  } else if (picks.length || selection.empty) {
    const pos = moved(rowAt(selection.head), selection.head)
    tr.setSelection(TextSelection.near(doc.resolve(pos)))
    if (picks.length) {
      const wanted = new Set(picks)
      const next = lines.flatMap(row => {
        const pos = row.pos + Number(row.headCount > 0)
        return wanted.has(pos) ? [moved(row, pos)] : []
      })
      setPickedLines(tr, next, hasPickedMarkers({ selection }))
    }
  } else if (selection instanceof CellSelection) {
    const anchor = selection.$anchorCell.pos
    const head = selection.$headCell.pos
    tr.setSelection(CellSelection.create(doc, moved(rowAt(anchor), anchor), moved(rowAt(head), head)))
  } else if (selection instanceof DisjointTextSelection) {
    const spans = []
    for (const range of textRangeRows(lines, selection)) {
      for (let i = range.first; i <= range.last; i++) {
        const row = lines[i]
        const head = row.headCount ? row.node.firstChild! : row.node
        if (!head.isTextblock) continue
        const from = row.pos + Number(row.headCount > 0) + 1
        const to = from + head.content.size
        const left = Math.max(range.from, from), right = Math.min(range.end, to)
        if (left < right) spans.push({ from: moved(row, left), to: moved(row, right) })
      }
    }
    tr.setSelection(DisjointTextSelection.create(doc, spans, moved(rowAt(selection.head), selection.head), selection.anchor <= selection.head))
  } else {
    // Keep the operation's selected area, including complete rows at the new
    // extremes when the old first and last rows have exchanged positions.
    const ranges = lines.flatMap(row => {
      const head = row.headCount ? row.node.firstChild! : row.node
      const first = row.pos + Number(row.headCount > 0) + Number(head.isTextblock)
      const last = rowEnd(row) - Number((row.headCount ? row.node.child(row.headCount - 1) : row.node).isTextblock)
      const from = Math.max(selection.from, first), to = Math.min(selection.to, last)
      return from < to || (from === to && first === last && selection.from <= first && first < selection.to)
        ? [{ from: moved(row, from), to: moved(row, to) }] : []
    })
    if (!ranges.length) return
    let from = ranges[0].from, to = ranges[0].to
    for (const range of ranges) { from = Math.min(from, range.from); to = Math.max(to, range.to) }
    const forward = selection.anchor <= selection.head
    if (selection instanceof MediaRangeSelection || !doc.resolve(from).parent.inlineContent || !doc.resolve(to).parent.inlineContent)
      tr.setSelection(MediaRangeSelection.create(doc, forward ? from : to, forward ? to : from))
    else tr.setSelection(TextSelection.between(doc.resolve(forward ? from : to), doc.resolve(forward ? to : from)))
  }
}

export function organizeLines(editor: Editor, criterion: LineSortCriterion, moveChildren = true, wholePage = false): boolean {
  const { state, view } = editor
  if (organizeInlineLines(state, criterion, tr => view.dispatch(tr), wholePage)) return true
  const { tr, scope } = prepare(state, wholePage, moveChildren)
  const selection = tr.selection
  if (!scope?.groups.length) return false
  const roots = arrangeRows(scope, criterion, moveChildren)
  if (!roots) return true
  const { outline } = scope
  const defaults = getListFormat(editor, state.doc.resolve(0))
  if (!replaceOutline(tr, outline, roots, encodeListFormat(defaults))) return false
  if (tr.docChanged) {
    restoreSelection(tr, selection, outline.lines, outline.start)
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return true
}
