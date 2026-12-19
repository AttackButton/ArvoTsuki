import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { StepMap } from '@tiptap/pm/transform'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'
import { hasPickedMarkers, pickedLinePositions, selectedLines, setPickedLines } from './line-selection'
import { sortLines, type LineSortCriterion } from './line-sort-criteria'

export type HeadingSortCriterion = LineSortCriterion | 'heading-level'

interface Section {
  node: PMNode
  headCount: 0
  blocks: number[]
  children: Section[]
  selected: boolean
}

function headingScope(state: EditorState, wholePage: boolean) {
  const { doc, selection } = state
  const hasRange = !selection.empty || pickedLinePositions(state).length > 0
  const selected = !wholePage && hasRange ? new Set(selectedLines(state).filter(pos =>
    doc.nodeAt(pos)?.type.name === 'heading')) : undefined
  const cursorHeading = !wholePage && !hasRange && selection.$from.parent.type.name === 'heading'
    ? selection.$from.before() : undefined
  if (selected && selected.size < 2) return

  // Sections in the note consist of whole document blocks. Within a quote
  // or list item its own headings can be organized locally by the same rule.
  let depth = 0
  const positions = selected ? [...selected] : cursorHeading === undefined ? [] : [cursorHeading]
  const first = positions.length ? doc.resolve(positions[0]) : undefined
  if (first && positions.every(pos => doc.resolve(pos).start() === first.start())) depth = first.depth
  const container = first?.node(depth) ?? doc
  const start = first?.start(depth) ?? 0

  const roots: Section[] = [], stack: Section[] = [], prefix: number[] = []
  const offsets: number[] = []
  let current: Section | undefined
  let cursorSection: Section | undefined
  container.forEach((node, offset, index) => {
    const pos = start + offset
    offsets.push(pos)
    if (node.type.name === 'heading') {
      while (stack.length && stack.at(-1)!.node.attrs.level >= node.attrs.level) stack.pop()
      current = { node, headCount: 0, blocks: [], children: [], selected: selected ? selected.has(pos) :
        cursorHeading === undefined || (!!cursorSection && stack.includes(cursorSection)) }
      const siblings = stack.at(-1)?.children ?? roots
      siblings.push(current)
      stack.push(current)
      if (pos === cursorHeading) cursorSection = current
    }
    const blocks = current?.blocks ?? prefix
    blocks.push(index)
  })
  const hasPeers = (sections: Section[]): boolean =>
    sections.filter(section => section.selected).length >= 2 || sections.some(section => hasPeers(section.children))
  if (hasPeers(roots)) return { container, depth, start, offsets, roots, prefix }
}

export function canOrganizeHeadings(state: EditorState, wholePage = false): boolean {
  return !!headingScope(state, wholePage)
}

function sortedBlocks(roots: Section[], prefix: number[], criterion: HeadingSortCriterion) {
  const result = prefix.slice()
  function visit(siblings: Section[]) {
    const chosen = siblings.filter(section => section.selected)
    const ordered = criterion === 'heading-level'
      ? chosen.toSorted((a, b) => a.node.attrs.level - b.node.attrs.level)
      : sortLines(chosen, criterion)
    let next = 0
    for (const slot of siblings) {
      const section = slot.selected ? ordered[next++] : slot
      for (const block of section.blocks) result.push(block)
      visit(section.children)
    }
  }
  visit(roots)
  return result
}

type Scope = NonNullable<ReturnType<typeof headingScope>>

function restoreSelection(tr: Transaction, state: EditorState, scope: Scope, starts: number[]) {
  const { offsets, start, container, depth } = scope
  const end = start + container.content.size
  const map = (pos: number, assoc = 1) => {
    if (pos < start || pos > end) return pos
    const index = state.doc.resolve(pos).index(depth)
    const block = (pos === end || pos === offsets[index] && assoc < 0) ? index - 1 : index
    return block < 0 ? pos : starts[block] + pos - offsets[block]
  }
  const { selection } = state
  const picks = pickedLinePositions(state)
  if (picks.length) {
    tr.setSelection(TextSelection.create(tr.doc, map(selection.anchor), map(selection.head)))
    setPickedLines(tr, picks.map(pos => map(pos)), hasPickedMarkers(state))
  } else if ((selection instanceof DisjointTextSelection || selection instanceof TextSelection) && !selection.empty) {
    const spans = selection instanceof DisjointTextSelection ? selection.spans : [selection]
    const moved: TextSpan[] = []
    for (const { from, to } of spans) {
      if (from < start) moved.push({ from, to: Math.min(start, to) })
      if (from < end && to > start) {
        const first = state.doc.resolve(Math.max(from, start)).index(depth)
        for (let i = first; i < offsets.length && offsets[i] < to; i++) {
          const a = Math.max(from, offsets[i]), b = Math.min(to, offsets[i + 1] ?? end)
          if (a < b) moved.push({ from: starts[i] + a - offsets[i], to: starts[i] + b - offsets[i] })
        }
      }
      if (to > end) moved.push({ from: Math.max(end, from), to })
    }
    moved.sort((a, b) => a.from - b.from)
    const forward = selection.anchor <= selection.head
    if (selection instanceof DisjointTextSelection) {
      tr.setSelection(DisjointTextSelection.create(tr.doc, moved, map(selection.head, forward ? -1 : 1), forward))
    } else {
      const from = tr.doc.resolve(moved[0].from), to = tr.doc.resolve(moved.at(-1)!.to)
      tr.setSelection(TextSelection.between(forward ? from : to, forward ? to : from))
    }
  } else {
    tr.setSelection(selection.map(tr.doc, { map, mapResult: (pos, assoc) => StepMap.empty.mapResult(map(pos, assoc)) }))
  }
}

export function organizeHeadings(editor: Editor, criterion: HeadingSortCriterion, wholePage = false): boolean {
  const state = editor.state
  const scope = headingScope(state, wholePage)
  if (!scope) return false
  const order = sortedBlocks(scope.roots, scope.prefix, criterion)
  const from = order.findIndex((block, index) => block !== index)
  if (from < 0) return true
  const to = order.findLastIndex((block, index) => block !== index) + 1
  const blocks = order.slice(from, to).map(index => scope.container.child(index))
  const content = Fragment.fromArray(blocks)
  if (!scope.container.canReplace(from, to, content)) return false
  const tr = state.tr.replaceWith(scope.offsets[from], scope.offsets[to] ?? scope.start + scope.container.content.size, content)
  const starts = scope.offsets.slice()
  let pos = scope.offsets[from]
  for (let i = from; i < to; i++) {
    starts[order[i]] = pos
    pos += scope.container.child(order[i]).nodeSize
  }
  restoreSelection(tr, state, scope, starts)
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  editor.view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}
