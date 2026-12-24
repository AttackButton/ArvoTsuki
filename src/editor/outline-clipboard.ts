import { delimitedTex } from '../shared/markdown-math'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { BULLET_STYLES, isNumberStyle, plainMarker } from '../shared/list-format'
import { depthBefore, headBase, isList, isMovableHead, lineDepth, MAX_INDENT_LEVEL, outlineDepthBounds } from './list-depth'
import { continueNumberingAfterInsertion, foldedCut, numberPastedItems, selectedLineDeletion } from './lists'
import { parseOrdinalInput } from './number-marker'
import { inheritListFormat, relocate } from './relocate-outline'
import { beginOutlinePaste, pending } from './pending-list'
import { DisjointTextSelection } from './disjoint-text-selection'
import { isBlockMedia, MediaRangeSelection } from './media-range-selection'
import { pickedLinePositions } from './line-selection'
import { inlineLineBreaks, logicalLineAt } from './text-lines'
import { plainTable, selectionTableText } from './copy-table'
import { cellCopyTarget } from './copy-cell'
import { handleRequestedPaste, pasteRequest } from './paste-request'
import { BlockTextSpan, selectedMarkerParts, textSelectionForSpan } from './marker-text-selection'
import { taskCheckboxBefore, taskReplacesMarker } from './list-task-checkbox'
import { clipboardIndentOverride, type ClipboardIndentChoice } from './clipboard-indent'
import { copiedRun, listRun, outlineHints, outlineSerializer, restoreAutomaticMarkers } from './clipboard-markers'
import { deleteMarkerParts } from './delete-marker-parts'
import { completeFoldSelection } from './fold-selection'
import { includesFold, pasteClipboardFolds, recordCutFolds, writeClipboardFolds } from './clipboard-folds'

const isItem = (node: PMNode) => ['listItem', 'taskItem', 'unmarkedItem'].includes(node.type.name)
const isLine = (node: PMNode) => node.type.name === 'paragraph' || node.type.name === 'heading'

type Piece = { node: PMNode; pos: number }
type StyleAt = (pos: ResolvedPos) => string
type CopiedRows = { blocks: Map<number, PMNode>; ancestors: Set<number> }
type PlainRow = { text: string; level: number }

// Keep the plain and rich representations of the same selection together.
// Native copy/cut and the menu can each serialize a different selection.
class OutlineSlice extends Slice {
  constructor(content: Fragment, readonly plainText: string, open = 0) { super(content, open, open) }
}

// A menu action can refer to a clicked line while the view still has its
// original selection. Carry that snapshot through the normal PM serializers.
class ContextSlice extends Slice {
  constructor(slice: Slice, readonly source: Selection, readonly rows?: CopiedRows, readonly indent?: ClipboardIndentChoice) {
    super(slice.content, slice.openStart, slice.openEnd)
  }
}
function sameLogicalLine(end: ResolvedPos, start: ResolvedPos) {
  if (!end.sameParent(start) || !end.parent.isTextblock) return false
  const gap = end.parent.cut(end.parentOffset, start.parentOffset)
  return inlineLineBreaks(gap).next().done
}

// A dragged prefix can keep the last line inside its original list item.
function appendToLastLine(block: PMNode, tail: Fragment): PMNode | undefined {
  if (block.isTextblock) return block.copy(block.content.append(tail))
  if (!block.lastChild) return
  const last = appendToLastLine(block.lastChild, tail)
  return last && block.copy(block.content.replaceChild(block.childCount - 1, last))
}

// Copy the selected lines, including their markers. Promote a selected sublist
// when its parent line is outside the range. This also handles ranges crossing
// from one branch into another without manufacturing an empty parent item.
function copyOutline(slice: Slice, selection: Selection, view: EditorView, styleAt: StyleAt, rows?: CopiedRows,
  indent?: ClipboardIndentChoice): Slice {
  if (selection instanceof CellSelection) return slice
  const { $from, $to } = selection
  let { from, to } = selection
  if (!rows) {
    if (selection.empty) return slice
    // Dragging an image or other node can serialize a slice unrelated to the current selection.
    if (!slice.eq(selection.content())) return slice
  }
  const doc = $from.doc
  if (selection instanceof DisjointTextSelection) {
    const blocks: PMNode[] = [], text: string[] = []
    let previous: ResolvedPos | undefined
    for (const span of selection.spans) {
      const range = textSelectionForSpan(doc, span)
      const part = copyOutline(range.content(), range, view, styleAt, undefined, indent)
      const plain = part instanceof OutlineSlice ? part.plainText :
        part.content.textBetween(0, part.content.size, '\n', leafText)
      const first = part.content.firstChild, last = blocks.at(-1)
      const join = previous && sameLogicalLine(previous, range.$from)
      previous = range.$to
      if (join && last && first?.isTextblock) {
        const space = /\s$/.test(text.at(-1)!) || /^\s/.test(plain) ? '' : ' '
        const tail = space ? Fragment.from(doc.type.schema.text(space)).append(first.content) : first.content
        const merged = appendToLastLine(last, tail)
        if (merged) {
          blocks[blocks.length - 1] = merged
          blocks.push(...part.content.content.slice(1))
          text[text.length - 1] += space + plain
          continue
        }
      }
      blocks.push(...part.content.content)
      text.push(plain)
    }
    const open = blocks.every(node => node.type.name === 'paragraph' && !node.attrs.indent) ? 1 : 0
    return new OutlineSlice(Fragment.from(blocks), text.join('\n'), open)
  }
  // Text selected within a single cell must paste as ordinary blocks. A
  // native slice can still carry the table, row and cell as open ancestors.
  const cell = !rows && (selection instanceof TextSelection || selection instanceof MediaRangeSelection)
    ? cellAround($from) : null
  const scope = cell && cell.pos === cellAround($to)?.pos ? cell : null
  const root = scope?.nodeAfter ?? doc
  let outline = Boolean(rows || scope)
  const plain: PlainRow[] = []
  // Column zero belongs to a detached text fragment. Its ancestors may still
  // own complete descendants which must keep their original columns.
  function detachedEdge($edge: ResolvedPos) {
    if (rows || !(selection instanceof TextSelection || selection instanceof BlockTextSpan) || !isLine($edge.parent)) return null
    const pos = $edge.before()
    const flags = selectedMarkerParts(selection, pos)
    const block = $edge.parent
    const start = Math.max(0, from - $edge.start()), end = Math.min(block.content.size, to - $edge.start())
    const owner = $edge.node(-1)
    const override = clipboardIndentOverride(selection, pos, indent)
    // A whole continuation after Shift+Enter has a column of its own but
    // shares the textblock with the marker on the first line.
    let startsLine = start === 0, endsLine = end === block.content.size
    if (!startsLine || !endsLine) for (const br of inlineLineBreaks(block)) {
      if (br.offset + br.width === start) startsLine = true
      if (br.offset === end) endsLine = true
    }
    const wholeLines = startsLine && endsLine
    const partialMarkers = flags && (flags.marker || flags.task) && owner.type.name === 'listItem' &&
      typeof owner.attrs.taskChecked === 'boolean' && (!flags.task || (!flags.marker &&
        !taskReplacesMarker(view.dom, $edge.node(-2).type.name === 'bulletList')))
    const detach = override !== undefined || (flags ? !flags.marker && !flags.task || partialMarkers : start > 0 || !wholeLines)
    if (!detach) return null
    if (block.attrs.indent || isItem(owner) || depthBefore($edge, $edge.depth) > 0) outline = true
    const level = (override ?? (!flags && wholeLines)) ? lineDepth(doc.resolve(pos), block) : 0
    const head = block.type.create({ ...block.attrs, indent: level }, block.content.cut(start, end), block.marks)
    if (partialMarkers) {
      // A subset of the visible prefix forms its own root item. Descendants
      // that are wholly selected still borrow their column from the source.
      const { taskList, taskItem } = doc.type.schema.nodes
      const attrs = { ...owner.attrs, itemIndent: 0, lineIndent: 0, markerGutter: null, headMarkerSpace: null }
      const node = flags.marker ? copiedRun($edge.node(-2), $edge.index(-2),
        [owner.type.create({ ...attrs, markerStyle: styleAt($edge), taskChecked: null }, head)]) :
        taskList.create(null, taskItem.create({ ...attrs, checked: owner.attrs.taskChecked }, head))
      return { node, text: plainRow(view, selection, doc.resolve(pos), head).text, level: 0 }
    }
    return { node: head, text: rowText(head), level }
  }
  const first = detachedEdge($from)
  if (first && $from.sameParent($to)) return first.node.isTextblock && !first.level
    ? new Slice(Fragment.from(first.node), 1, 1) : new OutlineSlice(Fragment.from(first.node), plainRowsText([first], 0))
  const last = detachedEdge($to)
  if (first) from = $from.after()
  if (last) to = $to.before()
  if (first && (first.node.content.size || first.level)) plain.push(first)
  function atDepth(part: Piece, containing: number) {
    const $start = doc.resolve(part.pos)
    return relocate(part.node, depthBefore($start, $start.depth + 1), containing, 0, Boolean(rows))
  }
  function collect(node: PMNode, pos: number): Piece[] {
    if (rows) {
      const block = rows.blocks.get(pos)
      if (block) return [{ node: block, pos }]
      if (!rows.ancestors.has(pos)) return []
    } else if (pos >= to || pos + node.nodeSize <= from) return []
    if (!rows && node.type.spec.tableRole === 'table' && from <= pos && to >= pos + node.nodeSize) {
      // Do not rebuild complete cells as outline lines. In particular this
      // keeps lists inside a table independent of a surrounding list.
      plain.push({ text: plainTable(node), level: node.attrs.tableIndent })
      return [{ node, pos }]
    }
    if (node.isTextblock) {
      const start = pos + 1
      const end = start + node.content.size
      if (to === start && !(scope && !node.content.size)) {
        const flags = selectedMarkerParts(selection, pos)
        if (!flags?.marker && !flags?.task) return []
      }
      if (to < start || from > end || (node.content.size > 0 && from === end)) return []
      if (node.attrs.indent) outline = true
      let block = node.cut(Math.max(0, from - start), Math.min(node.content.size, to - start))
      const $line = doc.resolve(pos)
      if (clipboardIndentOverride(selection, pos, indent) === false) {
        outline = true
        plain.push({ text: rowText(block), level: 0 })
        block = node.type.create({ ...node.attrs, indent: 0 }, block.content, block.marks)
        const containing = depthBefore($line, $line.depth + 1)
        if (containing && !(!$line.index() && isItem($line.parent)))
          block = doc.type.schema.nodes.unmarkedItem.create({ itemIndent: -containing }, block)
        return [{ node: block, pos }]
      }
      const media = !$line.index() && isItem($line.parent) && isMovableHead($line.parent, 1)
        ? $line.parent.child(1) : null
      if (!(media?.isLeaf && pos + node.nodeSize < to)) plain.push(plainRow(view, selection, $line, block))
      return [{ node: block, pos }]
    }
    if (node.isLeaf) {
      const $line = doc.resolve(pos)
      if (isItem($line.parent) && isMovableHead($line.parent, $line.index()))
        plain.push(plainRow(view, selection, doc.resolve($line.start()), node))
      else
        plain.push({ text: rowText(node), level: lineDepth($line, node) })
      return [{ node, pos }]
    }
    const parts: Piece[] = []
    if (isList(node.type.name)) {
      let run: PMNode[] = []
      let start = 0
      function flush() {
        if (run.length) parts.push({ node: copiedRun(node, start, run), pos })
        run = []
      }
      node.forEach((item, offset, index) => {
        if (run.length && index !== start + run.length) flush()
        for (const part of collect(item, pos + 1 + offset)) {
          if (part.node.type === item.type) {
            if (!run.length) start = index
            run.push(part.node)
            outline = true
          } else {
            flush()
            parts.push(part)
          }
        }
      })
      flush()
      return parts
    }
    node.forEach((child, offset) => parts.push(...collect(child, pos + 1 + offset)))
    if (!parts.length || node === root || (rows && node.type.spec.tableRole)) return parts
    if (isItem(node) && parts[0].pos !== pos + 1) {
      outline = true
      return parts
    }
    let attrs = node.attrs
    if (node.type.name === 'unmarkedItem' && clipboardIndentOverride(selection, pos + 1, indent) === false) {
      const $item = doc.resolve(pos)
      attrs = { ...attrs, lineIndent: -headBase(node, depthBefore($item, $item.depth + 1)) }
    }
    if (node.type.name === 'listItem') attrs = { ...attrs, markerStyle: styleAt(doc.resolve(pos + 2)) }
    if (node.type.name === 'unmarkedItem') outline = true
    // A picked grandchild may have skipped its unselected parent. Rebase it
    // at the retained ancestor before rebuilding that ancestor's content.
    const $content = rows && doc.resolve(pos + 1)
    const children = $content ? parts.map(part => atDepth(part, depthBefore($content, $content.depth + 1)))
      : parts.map(part => part.node)
    if (!rows && node.type.name === 'listItem' && typeof attrs.taskChecked === 'boolean') {
      const flags = selectedMarkerParts(selection, pos + 1)
      if (flags?.task && !flags.marker) {
        const { taskItem, taskList } = node.type.schema.nodes
        const item = taskItem.create({ ...attrs, checked: attrs.taskChecked }, children)
        outline = true
        return [{ node: taskList.create(null, item), pos: doc.resolve(pos).before() }]
      }
      if (flags && !flags.task) attrs = { ...attrs, taskChecked: null }
    }
    return [{ node: node.type.create(attrs, children), pos }]
  }
  const parts = collect(root, scope?.pos ?? -1)
  if (!outline) return slice
  const blocks = parts.map(part => atDepth(part, 0))
  if (first && (first.node.content.size || first.level)) blocks.unshift(first.node)
  if (last && (last.node.content.size || last.level)) {
    blocks.push(last.node)
    plain.push(last)
  }
  const content = Fragment.from(blocks)
  if (singleClipboardLine(content)) {
    const node = content.firstChild!
    const line = node.type.name === 'unmarkedItem' && node.childCount === 1 ? node.firstChild! : node
    if (isLine(line) && !outlineDepthBounds(doc.type.create(null, content)).firstTextLevel) {
      const inline = line.type.create({ ...line.attrs, indent: 0 }, line.content, line.marks)
      return new Slice(Fragment.from(inline), 1, 1)
    }
  }
  return rows ? new Slice(content, 0, 0) : new OutlineSlice(content, plainRowsText(plain, 0))
}

function leafText(node: PMNode): string {
  if (node.type.name === 'inlineTag') return '#' + node.attrs.path
  if (node.type.name === 'inlineMath' || node.type.name === 'blockMath') return delimitedTex(node.attrs.tex, node.isBlock)
  return node.type.name === 'hardBreak' ? '\n' :
    node.attrs.alt || node.attrs.title || node.attrs.name || node.attrs.src || ''
}
function rowText(block: PMNode) {
  return block.isLeaf ? leafText(block) : block.textBetween(0, block.content.size, '\n', leafText)
}

function plainRow(view: EditorView, selection: Selection, $line: ResolvedPos, content: PMNode, origin = 0): PlainRow {
  const owner = $line.parent
  const level = lineDepth($line, $line.nodeAfter!)
  let prefix = ''
  if (!$line.index() && (owner.type.name === 'taskItem' || owner.type.name === 'listItem')) {
    const flags = selectedMarkerParts(selection, origin + $line.pos)
    const element = view.nodeDOM(origin + $line.before())
    const label = element instanceof Element && flags?.marker !== false
      ? plainMarker(element.getAttribute('data-list-marker') ?? '') : ''
    const checked = owner.type.name === 'taskItem' ? owner.attrs.checked : owner.attrs.taskChecked
    const box = typeof checked === 'boolean' && flags?.task !== false ? checked ? '[x]' : '[ ]' : null
    prefix = (element instanceof Element && taskCheckboxBefore(element) ? [box, label] : [label, box]).filter(Boolean).join(' ')
  }
  // A rendered marker already occupies the last step before the text.
  return { text: (prefix ? prefix + ' ' : '') + rowText(content), level: prefix ? level - 1 : level }
}

function plainRowsText(rows: PlainRow[], margin = rows.reduce((min, row) => Math.min(min, row.level), Infinity)) {
  return rows.map(row => '  '.repeat(row.level - margin) + row.text).join('\n')
}

function singleClipboardLine(content: Fragment): boolean {
  if (content.childCount !== 1) return false
  let node = content.firstChild!
  while (isList(node.type.name) || isItem(node)) {
    if (node.childCount !== 1) return node.childCount === 2 && node.child(1).isAtom && !!isMovableHead(node, 1)
    node = node.firstChild!
  }
  return isLine(node) && !!inlineLineBreaks(node).next().done
}

// Resolve indentation relative to each cell. The rendered list labels still
// live at their original document positions, even for a disjoint selection.
export function cellBlocksClipboard(view: EditorView, selection: Selection, cells: { cell: PMNode; start: number }[]) {
  const content = Fragment.fromArray(cells.flatMap(({ cell }) => cell.content.content))
  const first = content.firstChild!
  const open = content.childCount === 1 && first.type.name === 'paragraph' && !first.attrs.indent ? 1 : 0
  const { dom } = view.serializeForClipboard(new ContextSlice(new Slice(content, open, open), selection))
  const lines: PlainRow[] = []
  for (const { cell, start } of cells) {
    cell.descendants((node, offset) => {
      if (!node.isTextblock && !node.isLeaf) return true
      let line = cell.resolve(offset)
      const owner = line.parent
      if (isItem(owner) && isMovableHead(owner, 1) && owner.child(1).isLeaf) {
        if (line.index() === 0) return false
        if (line.index() === 1) line = cell.resolve(line.start())
      }
      lines.push(plainRow(view, selection, line, node, start))
      return false
    })
  }
  return { html: dom.innerHTML, text: plainRowsText(lines, 0) }
}

export function contextClipboardContent(view: EditorView, selection: Selection = view.state.selection, indent?: ClipboardIndentChoice) {
  selection = completeFoldSelection(view.state, selection, true)
  const { $from } = selection
  const target = cellCopyTarget(selection)
  if (target) return cellBlocksClipboard(view, selection, [target])
  const picks = pickedLinePositions({ selection })
  const positions = picks.length ? [...new Set(picks)].sort((a, b) => a - b) :
    selection.empty && $from.parent.isTextblock ? [$from.before()] : []
  let slice = selection.content()
  const rows: CopiedRows = { blocks: new Map(), ancestors: new Set([-1]) }
  const plain: PlainRow[] = []
  for (const pos of positions) {
    const $line = $from.doc.resolve(pos)
    const block = $line.nodeAfter!
    const { from, to } = logicalLineAt(picks.length ? $from.doc.resolve(pos + 1) : $from)
    const start = from - pos - 1
    const head = block.cut(start, to - pos - 1)
    const level = lineDepth($line, block)
    if (start > 0) {
      // A continuation after Shift+Enter has no marker of its own.
      const line = head.type.create({ ...head.attrs, indent: level }, head.content, head.marks)
      const open = level ? 0 : 1
      slice = new Slice(Fragment.from(line), open, open)
      // The list gutter aligns this continuation on screen. It is not a
      // literal prefix of the line in an external plain-text clipboard.
      const marked = !$line.index() && ['listItem', 'taskItem'].includes($line.parent.type.name)
      plain.push({ text: rowText(head), level: Math.max(0, level - Number(marked)) })
      break
    }
    rows.blocks.set(pos, head)
    for (let depth = 1; depth <= $line.depth; depth++) rows.ancestors.add($line.before(depth))
    const owner = $line.parent
    const owned = isItem(owner) && $line.index() === 0
    const media = owned && isMovableHead(owner, 1) ? owner.child(1) : null
    if (media) rows.blocks.set(pos + block.nodeSize, media)
    plain.push(plainRow(view, selection, $line, media ?? head))
  }
  const { dom, text, slice: serialized } = view.serializeForClipboard(
    new ContextSlice(slice, selection, rows.blocks.size ? rows : undefined, indent))
  writeClipboardFolds(view.state, selection, dom, serialized)
  const html = dom.innerHTML
  if (plain.length) return { html, text: plainRowsText(plain, plain.length === 1 ? 0 : undefined) }
  if (serialized instanceof OutlineSlice) return { html, text: serialized.plainText }
  if (selection.eq(view.state.selection)) return { html, text }
  // Tiptap's default plain-text serializer reads the live view selection.
  return { html, text: selectionTableText(serialized, view, selection) ||
    serialized.content.textBetween(0, serialized.content.size, '\n', leafText) }
}

function listFromTextPrefix(line: PMNode, preferredStyle: () => string) {
  if (!line.firstChild?.isText || line.firstChild.marks.some(mark => mark.type.spec.code)) return
  const match = /^(\d{1,9}[.º]|[a-z][.)]|[ivxlcdm]{1,15}\.|\[[ x]?\]|\S)[ \u00a0]/i.exec(line.firstChild.text!)
  if (!match) return
  const [, label] = match
  const { orderedList, bulletList, taskList, listItem, taskItem } = line.type.schema.nodes
  const head = line.cut(match[0].length)
  if (label.startsWith('[') && label.endsWith(']'))
    return taskList.create(null, taskItem.create({ checked: /x/i.test(label) }, head))
  if (label.length === 1) {
    const style = Object.entries(BULLET_STYLES).find(([, glyph]) => glyph === label)?.[0]
    if (!style && !/[-+*]/.test(label)) return
    return bulletList.create(null, listItem.create({ markerStyle: style ?? null }, head))
  }
  // A single "d." can represent a letter or a Roman numeral.
  const preferred = /^[ivxlcdm]\./i.test(label) && preferredStyle()
  const ordinal = parseOrdinalInput(label, isNumberStyle(preferred) ? preferred : undefined)
  if (ordinal) return orderedList.create({ start: ordinal.value }, listItem.create({ markerStyle: ordinal.style }, head))
}

// Only a marker at the start of the first line occupies the preview's slot.
// Preserve inline formatting, and keep unmarked continuations in their item.
function suggestedTextList(view: EditorView, slice: Slice, styleAt: StyleAt) {
  if (slice.openStart !== 1 || slice.openEnd !== 1 ||
      !slice.content.content.every(line => line.type.name === 'paragraph' && !line.attrs.indent)) return slice
  let style: string | undefined
  const preferred = () => style ??= styleAt(beginOutlinePaste(view.state).selection.$from)
  const groups: { list: PMNode; continuations: PMNode[] }[] = []
  for (const line of slice.content.content) {
    const list = listFromTextPrefix(line, preferred)
    if (list) groups.push({ list, continuations: [] })
    else {
      const previous = groups.at(-1)
      if (!previous) return slice
      previous.continuations.push(line)
    }
  }
  const lists = groups.map(({ list, continuations }) => {
    if (!continuations.length) return list
    const item = list.firstChild!
    return list.copy(Fragment.from(item.copy(item.content.append(Fragment.from(continuations)))))
  })
  return new Slice(Fragment.from(lists), 0, 0)
}

// Keep the ordinary inline join at both ends of an open prose selection.
// The later paragraphs are continuations, so their inherited column can
// differ from the marker or paragraph where the paste began.
function pasteProse(editor: Editor, view: EditorView, event: ClipboardEvent, slice: Slice) {
  if (slice.openStart !== 1 || slice.openEnd !== 1 ||
      !slice.content.content.every(node => node.type.name === 'paragraph' && !node.attrs.indent)) return false
  const data = event.clipboardData
  const html = data?.getData('text/html')
  if (slice.content.childCount === 1) {
    // Keep a literal number inside the text (or pasted via Ctrl+Shift+V)
    // out of Tiptap's plain-numbered-list paste handler.
    if (html || !pending.getState(view.state) || !/^\s*\d+[.)]\s/.test(data?.getData('text/plain') ?? '')) return false
    view.dispatch(closeHistory(view.state.tr).replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
    return true
  }
  if (html && !/\bdata-pm-slice\s*=/i.test(html)) return false
  if (!html && (data?.getData('text/markdown') || data?.getData('text/x-markdown'))) return false
  const selection = view.state.selection
  if (!(selection instanceof TextSelection) || selection.ranges.length !== 1 ||
      !selection.$from.sameParent(selection.$to) || !isLine(selection.$from.parent)) return false
  const tr = beginOutlinePaste(view.state, editor)
  const start = tr.selection.$from
  const target = lineDepth(tr.doc.resolve(start.before()), start.parent)
  const indent = target - depthBefore(start, start.depth)
  if (indent >= 0) {
    const content = indent ? Fragment.from(slice.content.content.map(line =>
      line.type.create({ ...line.attrs, indent }, line.content, line.marks))) : slice.content
    tr.replaceSelection(new Slice(content, 1, 1))
  } else {
    // Join the final paragraph to any suffix before giving the continuations
    // signed margins. Rebuild them together so large pastes stay one edit.
    tr.replaceSelection(slice)
    const end = tr.selection.$from
    const last = end.index(-1)
    const first = last - slice.content.childCount + 2
    if (first < 1) return false
    const from = end.posAtIndex(first, end.depth - 1)
    const lines = end.node(-1).content.content.slice(first, last + 1)
    const wrapped = Fragment.from(lines.map(line => view.state.schema.nodes.unmarkedItem.create({ itemIndent: indent }, line)))
    tr.replaceWith(from, end.after(), wrapped)
    const lastStart = from + wrapped.size - wrapped.lastChild!.nodeSize
    tr.setSelection(TextSelection.create(tr.doc, lastStart + 2 + end.parentOffset))
  }
  view.dispatch(closeHistory(tr).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
  return true
}

function writeClipboardSelection(view: EditorView, data: DataTransfer) {
  const { html, text } = contextClipboardContent(view)
  data.setData('text/html', html)
  data.setData('text/plain', text)
}

export function outlineClipboard(editor: Editor, styleAt: StyleAt, formatAt: (pos: ResolvedPos) => string) {
  return new Plugin({
    view(view) {
      // With only non-editable cards, Chromium can send Copy to the body
      // or to the note header in read-only mode. Respect native text selections elsewhere.
      const doc = view.dom.ownerDocument
      function copyCard(event: ClipboardEvent) {
        if (event.defaultPrevented || !event.clipboardData || !view.hasFocus() ||
            event.target instanceof Node && view.dom.contains(event.target)) return
        const { selection } = view.state
        if (!(selection instanceof NodeSelection) || !isBlockMedia(selection.node)) return
        const native = doc.getSelection()
        if (native?.rangeCount && (!view.dom.contains(native.anchorNode) || !view.dom.contains(native.focusNode))) return
        writeClipboardSelection(view, event.clipboardData)
        event.preventDefault()
      }
      doc.addEventListener('copy', copyCard)
      return { destroy() { doc.removeEventListener('copy', copyCard) } }
    },
    props: {
      clipboardSerializer: outlineSerializer(editor.schema),
      handleDOMEvents: {
        copy(view, event) {
          const selection = view.state.selection
          if (!event.clipboardData || (!pickedLinePositions(view.state).length &&
              !(selection.empty && selection.$from.parent.isTextblock) &&
              completeFoldSelection(view.state) === selection && !includesFold(view.state, selection))) return false
          if (cellCopyTarget(selection)?.empty) return true
          writeClipboardSelection(view, event.clipboardData)
          event.preventDefault()
          return true
        },
        cut(view, event) {
          if (!event.clipboardData || !view.editable) return false
          const { selection } = view.state
          const cut = foldedCut(editor)
          if (cut !== undefined) {
            event.preventDefault()
            if (cut) {
              writeClipboardSelection(view, event.clipboardData)
              recordCutFolds(view.state, completeFoldSelection(view.state), cut)
              view.dispatch(cut.setMeta('uiEvent', 'cut'))
            }
            return true
          }
          if (!selection.$from.sameParent(selection.$to)) {
            const tr = selectedLineDeletion(editor)
            if (!tr) return false
            writeClipboardSelection(view, event.clipboardData)
            event.preventDefault()
            view.dispatch(tr.setMeta('uiEvent', 'cut'))
            return true
          }
          const parts = selectedMarkerParts(selection, selection.from - 1)
          if (!(parts?.marker || parts?.task || parts?.indent)) return false
          // The native range only covers characters. Cutting a prefix must
          // remove the chosen parts too, even when the DOM caret is collapsed.
          writeClipboardSelection(view, event.clipboardData)
          if (!deleteMarkerParts(view)) return false
          event.preventDefault()
          return true
        },
      },
      transformCopied(slice, view) {
        if (!(slice instanceof ContextSlice)) {
          const { selection } = view.state
          const full = completeFoldSelection(view.state)
          if (full !== selection && slice.eq(selection.content())) return copyOutline(full.content(), full, view, styleAt)
          return copyOutline(slice, selection, view, styleAt)
        }
        const selection = slice.source
        // A folded section can end after a table, card or empty heading.
        // It still needs the same marker metadata as an ordinary text range.
        if (!slice.rows && !(selection instanceof TextSelection || selection instanceof AllSelection ||
            selection instanceof DisjointTextSelection || selection instanceof MediaRangeSelection &&
            (cellAround(selection.$from) || includesFold(view.state, selection)))) return slice
        return copyOutline(slice, selection, view, styleAt, slice.rows, slice.indent)
      },
      clipboardTextSerializer: slice => slice instanceof OutlineSlice ? slice.plainText : '',
      transformPasted(slice, view, plain) {
        if (plain || view.dragging || view.state.selection.$from.parentOffset || !pending.getState(view.state)) return slice
        return suggestedTextList(view, slice, styleAt)
      },
      handlePaste(view, event, slice) {
        if (handleRequestedPaste(view, event, slice)) return true
        if (!slice.content.size) return false
        const suggestion = pending.getState(view.state)
        const first = slice.content.firstChild!
        const request = pasteRequest(event)
        const options = request?.options
        const html = event.clipboardData?.getData('text/html') ?? ''
        const internal = /\bdata-pm-slice\s*=/i.test(html)
        const hints = internal ? outlineHints(html) : undefined
        const automatic = internal && (!request || request.automatic) && view.state.selection.empty &&
          !view.state.selection.$from.parent.content.size
        const keepColumn = !options?.adapt && (internal || options?.indent === false)
        // One quote or list can contain an entire folded outline.
        const foldedBlocks = hints?.folds && slice.content.content.some(node => node.type.name !== 'paragraph' || node.attrs.foldGroup)
        const copiedBlocks = internal && (foldedBlocks || slice.content.childCount > 1 && slice.content.content.some(isLine)) &&
          slice.content.content.every(node => node.isBlock && node.type.validContent(node.content))
        const replacesMarker = suggestion && !view.state.selection.$from.parentOffset && isList(first.type.name)
        if (!replacesMarker && (slice.openStart || slice.openEnd)) {
          // Preserve the inline join for partial prose pasted between words.
          const { $from, $to } = view.state.selection
          const wholeLine = $from.sameParent($to) && !$from.parentOffset && $to.parentOffset === $to.parent.content.size
          if ((!wholeLine && !foldedBlocks) || !copiedBlocks)
            return pasteProse(editor, view, event, slice)
        }
        let outline = copiedBlocks || slice.content.childCount > 1 && slice.content.content.every(isLine)
        if (!outline) slice.content.descendants(node => {
          if (node.type.spec.tableRole === 'table') return false
          if (isList(node.type.name) || node.attrs.indent || node.type.name === 'unmarkedItem') outline = true
          return !outline && !node.isTextblock
        })
        if (!outline) return false
        const fragmentDoc = view.state.doc.type.create(null, slice.content)
        const { firstTextLevel, leftRoom, deepest } = outlineDepthBounds(fragmentDoc)
        if (firstTextLevel === null) return false
        const singleItem = replacesMarker && slice.content.childCount === 1 && first.childCount === 1 &&
          first.firstChild?.childCount === 1 && isLine(first.firstChild.firstChild!)
        // A whole branch precedes the original, unmarked paragraph.
        // A single item can absorb that paragraph's text in place.
        const confirmsMarker = suggestion?.source === 'indent-text' && !replacesMarker
        const tr = replacesMarker && !singleItem && suggestion.source === 'indent-text'
          ? view.state.tr.setMeta(pending, null) : beginOutlinePaste(view.state, confirmsMarker ? editor : undefined)
        tr.deleteSelection()
        const { $from } = tr.selection
        if (!isLine($from.parent)) return false
        const line = $from.parent
        const owner = $from.node(-1)
        // At the end of a filled head, insert inside its existing item,
        // immediately before the children that already follow the caret.
        const beforeChildren = $from.parentOffset > 0 && $from.parentOffset === line.content.size && owner.childCount > 1
        const owned = isItem(owner) && $from.index(-1) === 0 && !beforeChildren
        const marked = owned && owner.type.name !== 'unmarkedItem'
        const depth = $from.depth - (marked ? 2 : Number(owned))
        const start = $from.before(depth)
        const original = $from.node(depth)
        const containing = depthBefore($from, depth)
        const target = lineDepth(tr.doc.resolve($from.before()), line)
        // Shift the entire outline together. If a legacy hierarchy is deeper
        // than the available levels, retain its structure at the nearest margin.
        const minimum = -leftRoom
        const maximum = MAX_INDENT_LEVEL - deepest
        // The destination marker's gutter is already part of the copied list.
        const delta = automatic ? Math.max(0, Math.min(target - Number(marked), maximum))
          : keepColumn ? 0 : Math.max(minimum, Math.min(target - firstTextLevel, maximum))
        const restored = automatic && restoreAutomaticMarkers(slice.content, hints?.markers)
        const content = restored ? restored.content : slice.content
        const inserted = content.content.map(node => relocate(node, 0, containing, delta, node.type.name !== 'horizontalRule'))
        const prefix = line.cut(0, $from.parentOffset)
        let suffix = line.cut($from.parentOffset)
        // A single pasted item replaces the provisional marker in place.
        // Its text goes before the original suffix, which retains its marks.
        const joinedSize = singleItem ? suffix.content.size : 0
        if (joinedSize) {
          const list = inserted[0], item = list.firstChild!, head = item.firstChild!
          const joined = head.content.size ? head.copy(head.content.append(suffix.content))
            : line.type.create({ ...line.attrs, indent: head.attrs.indent }, suffix.content, line.marks)
          inserted[0] = list.copy(Fragment.from(item.copy(Fragment.from(joined))))
          suffix = suffix.copy(Fragment.empty)
        }
        const tail = owned ? owner.content.content.slice(1) : []
        const withHead = (head: PMNode, children: readonly PMNode[]) =>
          owned ? owner.copy(Fragment.from([head, ...children])) : head
        let before = prefix.content.size ? [withHead(prefix, [])] : []
        let after = suffix.content.size ? [withHead(suffix, tail)] : []
        if (marked) {
          const index = $from.index(depth)
          const left = original.content.content.slice(0, index).concat(before)
          const right = after.concat(original.content.content.slice(index + 1))
          const rightIndex = index + Number(Boolean(prefix.content.size) || !suffix.content.size)
          before = left.length ? [listRun(original, 0, left)] : []
          after = right.length ? [listRun(original, rightIndex, right)] : []
        }
        const attachTail = !prefix.content.size && !suffix.content.size && tail.length > 0
        if (attachTail && isLine(inserted.at(-1)!))
          inserted[inserted.length - 1] = tr.doc.type.schema.nodes.unmarkedItem.create(null, inserted.at(-1)!)
        const left = Fragment.from(before), pasted = Fragment.from(inserted)
        tr.replaceWith(start, start + original.nodeSize, left.append(pasted).append(Fragment.from(after)))
        const insertedFrom = start + left.size
        const end = insertedFrom + pasted.size
        let insertedTo = end
        tr.setSelection(Selection.near(tr.doc.resolve(end), -1))
        if (joinedSize) tr.setSelection(TextSelection.create(tr.doc, tr.selection.head - joinedSize))
        if (attachTail) {
          // Move the original descendants to their new owner after placing
          // the caret. They keep their old columns and stay outside the paste.
          const last = inserted.at(-1)!
          const tailAt = end - (isList(last.type.name) ? 2 : Number(isItem(last)))
          insertedTo = tailAt
          const $tail = tr.doc.resolve(tailAt)
          const oldBase = depthBefore($from, $from.depth)
          const newBase = depthBefore($tail, $tail.depth + 1)
          const oldFormat = formatAt($from)
          const formatChanged = formatAt($tail) !== oldFormat
          tr.insert(tailAt, tail.map(node => relocate(formatChanged ? inheritListFormat(node, oldFormat) : node,
            oldBase, newBase, 0, true)))
        }
        const numbering = tr.steps.length
        if (restored && restored.automaticNumber) {
          const slot = marked && original.type.name === 'orderedList' ? { level: target, occupied: !replacesMarker } : undefined
          numberPastedItems(view.state, tr, end, restored.automaticNumber, slot)
        } else if (singleItem) continueNumberingAfterInsertion(editor, tr, tr.selection.$from.before())
        if (hints?.folds) {
          const mapping = tr.mapping.slice(numbering)
          pasteClipboardFolds(tr, mapping.map(insertedFrom), mapping.map(insertedTo, -1), hints.folds)
        }
        view.dispatch(closeHistory(tr).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
        return true
      },
    },
  })
}
