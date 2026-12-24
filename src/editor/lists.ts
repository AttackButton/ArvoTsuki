import { t } from '../i18n'
import { PendingList, indentSuggestion, markerSuggestion, outdentingSuggestion, pending, numberSequenceAtLevel, setSuggestionKind, suggestAfterIndent, type IndentTarget } from './pending-list'
import { leadingSpaces, type LeadingSpacePreferences } from './leading-spaces'
import { recordSuggestedIndent } from './indent-history'
import { foldHeadsFit, keepIndentedFolds, selectedFolds } from './fold-indent'
import { deleteFoldBlocks, protectedSelection, revealedFoldSelections } from './fold-selection'
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core'
import { Fragment, type Attrs, type Node as PMNode, type NodeType, type ResolvedPos } from '@tiptap/pm/model'
import { AllSelection, EditorState, Plugin, PluginKey, Selection, TextSelection, NodeSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { sinkListItem, liftListItem } from '@tiptap/pm/schema-list'
import { ReplaceStep, StepMap } from '@tiptap/pm/transform'
import { closeHistory } from '@tiptap/pm/history'
import { CellSelection, TableMap, cellAround } from '@tiptap/pm/tables'
import {
  BULLET_STYLES, decodeListFormat, encodeListFormat, isBulletStyle, isListFormat, isNumberStyle,
  markerStyleFromHTML, STANDARD_LIST_FORMAT, type BulletStyle, type ListFormat, type NumberStyle,
} from '../shared/list-format'
import { isNumberPrefix, numberPrefixFromHTML } from '../shared/number-prefix'
import { MAX_ORDINAL_INPUT, numberMarker } from './number-marker'
import { signedIndentAttribute, validIntegerAttribute } from './integer-attribute'
import { childMarkerGutter, decodeHeadMarkerSpace, decodeMarkerGutter, encodeMarkerGutter, hasChildGutter, MAX_INLINE_MARKER_EM, parseMarkerWidth, validMarkerWidth } from './marker-gutter'
import { inlineLineBreaks, selectedLines, pickedLinePositions, setPickedLines, hasPickedMarkers } from './line-selection'
import { DisjointTextSelection } from './disjoint-text-selection'
import { selectedMarkerParts, textSelectionForSpan } from './marker-text-selection'
import { markerLineBreaks, splitMarkerLines } from './marker-lines'
import { listTaskCheckbox, taskCheckboxBefore, taskCheckboxView, taskReplacesMarker } from './list-task-checkbox'
import { enterTaskMarkerGap, taskMarkerGap } from './task-marker-gap'

import { branchOffset, depthBefore, headBase, indentExceedsLimit, isList, isMediaHead, isMovableHead, itemOffset, lineDepth, outlineScope, type ListKind, type OutlineMarker } from './list-depth'
import { consecutiveLists, continueSelectedNumbering, markerOrdinal, reconcileNumbering, renumberFollowing, renumberPasted,
  setTypedOrdinal, type NumberSlot, type PastedNumber } from './list-ordinals'
import { outlineClipboard } from './outline-clipboard'
import { editObjectLine } from './media-line'
import { moveAcrossOutline, outlineAt, type OutlineGesture } from './outline-movement'
import { absolutePosition, replaceOutline, type OutlineRow } from './moved-outline-blocks'
import { currentTable, wholeTableSelected } from './selected-table'
import { startGapParagraph } from './table-gap'
import { indentOutline } from './outline-indent'
import { inheritListFormat, relocate } from './relocate-outline'
export type { ListKind } from './list-depth'
export { canOrganizeLines, organizeLines } from './organize-lines'
export { groupNumbering, markerOrdinal, renumberMarkerGroup } from './list-ordinals'

function itemDepthAt($pos: ResolvedPos): number {
  for (let depth = $pos.depth; depth >= 2; depth--) {
    if (isList($pos.node(depth - 1).type.name)) {
      // Only the leading block has the marker. Later paragraphs in the same
      // list item are independent logical lines, including a toggled-off child.
      return $pos.depth === depth || $pos.index(depth) === 0 ? depth : 0
    }
  }
  return 0
}

// Keep child blocks attached when their owning item loses its marker. A simple
// one-paragraph item needs no wrapper and stays ordinary Markdown.
const UnmarkedItem = Node.create({
  name: 'unmarkedItem',
  group: 'block',
  content: '(paragraph | heading) block*',
  addAttributes: () => ({
    headMarkerSpace: {
      default: null,
      keepOnSplit: false,
      validate: value => {
        if (value !== null && !decodeHeadMarkerSpace(value)) throw RangeError(t('Espaço do marcador inválido.'))
      },
      parseHTML: el => {
        const value = el.getAttribute('data-head-marker-space')
        return decodeHeadMarkerSpace(value) ? value : null
      },
      renderHTML: ({ headMarkerSpace }) => headMarkerSpace ? { 'data-head-marker-space': headMarkerSpace } : {},
    },
    markerGutter: {
      default: null,
      validate: value => {
        if (value !== null && !decodeMarkerGutter(value)) throw RangeError(t('Medida do marcador inválida.'))
      },
      parseHTML: el => {
        const value = el.getAttribute('data-marker-gutter')
        return decodeMarkerGutter(value) ? value : null
      },
      renderHTML: ({ markerGutter }) => decodeMarkerGutter(markerGutter) ? { 'data-marker-gutter': markerGutter } : {},
    },
  }),
  parseHTML: () => [{ tag: 'div[data-notarium="unmarked-item"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes(HTMLAttributes, { 'data-notarium': 'unmarked-item' }),
    0,
  ],
})

function unmarkedDepthAt($pos: ResolvedPos): number {
  const parent = $pos.depth - 1
  return parent > 0 && $pos.node(parent).type.name === 'unmarkedItem' && $pos.index(parent) === 0
    ? parent
    : 0
}

export function listKindAt(pos: ResolvedPos): ListKind | null {
  const depth = itemDepthAt(pos)
  return depth ? (pos.node(depth - 1).type.name as ListKind) : null
}

export function listKindAtSelection(state: EditorState, replaceBullets = false): ListKind | null {
  if (markerLineBreaks(state).hasContinuation) return null
  const lines = state.selection.empty && !pickedLinePositions(state).length ? null : selectedLines(state)
  const kind = lines ? commonListKind(state.doc, lines) : listKindAt(state.selection.$from)
  if (kind !== 'bulletList' || !replaceBullets) return kind
  const visible = lines ? allBulletsVisible(state.doc, lines) : state.selection.$from.node(-1).attrs.taskChecked == null
  return visible ? kind : null
}

function taskStateOfLines(doc: PMNode, lines: readonly number[]): 'missing' | 'pending' | 'complete' {
  if (!lines.length) return 'missing'
  let complete = true
  function isTask(node: PMNode) {
    const value = node.type.name === 'taskItem' ? node.attrs.checked : node.attrs.taskChecked
    if (value === false) complete = false
    return typeof value === 'boolean'
  }
  const first = doc.resolve(lines[0] + 1)
  const depth = itemDepthAt(first)
  if (!depth || !isTask(first.node(depth))) return 'missing'
  if (lines.length === 1) return complete ? 'complete' : 'pending'
  const remaining = new Set(lines)
  const from = lines.reduce((min, pos) => Math.min(min, pos))
  const to = lines.reduce((max, pos) => Math.max(max, pos))
  doc.nodesBetween(from, to + 1, (node, pos) => {
    if (remaining.has(pos + 1) && isTask(node)) remaining.delete(pos + 1)
    return !node.isTextblock && remaining.size > 0
  })
  return remaining.size ? 'missing' : complete ? 'complete' : 'pending'
}

export function taskStateAtSelection(state: Pick<EditorState, 'doc' | 'selection'>) {
  if (markerLineBreaks(state).hasContinuation) return 'missing'
  return taskStateOfLines(state.doc, selectedLines(state))
}

export function hasTaskAtSelection(state: EditorState): boolean {
  return taskStateAtSelection(state) !== 'missing'
}

function commonListKind(doc: PMNode, lines: readonly number[]): ListKind | null {
  if (!lines.length) return null
  const kind = listKindAt(doc.resolve(lines[0] + 1))
  if (!kind || lines.length === 1) return kind
  const unmatched = new Set(lines)
  const from = lines.reduce((min, pos) => Math.min(min, pos))
  const to = lines.reduce((max, pos) => Math.max(max, pos))
  doc.nodesBetween(from, to + 1, (node, pos) => {
    if (node.type.name === kind) {
      node.forEach((_item, offset) => unmatched.delete(pos + offset + 2))
    }
    return !node.isTextblock && unmatched.size > 0
  })
  return unmatched.size ? null : kind
}

function children(node: PMNode): PMNode[] {
  const result: PMNode[] = []
  node.forEach((child) => result.push(child))
  return result
}

// Native task lists have no list-format, width or marker-style fields. Keep
// the bullet list shell when its settings are needed to recover the marker.
export function hasExplicitBulletFormat(list: PMNode) {
  if (list.type.name !== 'bulletList') return false
  if (list.attrs.listFormat != null || list.attrs.markerWidth != null) return true
  // A mixed-depth list may use a wider sibling glyph to align every item.
  const level = (item: PMNode) => headBase(item, 1) + item.attrs.lineIndent
  const firstLevel = level(list.firstChild!)
  return list.content.content.some(item => item.attrs.markerStyle != null || level(item) !== firstLevel)
}

function markerTransaction(state: EditorState) {
  const tr = state.tr
  if (startGapParagraph(tr)) return { tr, linesMap: StepMap.empty }
  const { breaks, multiple, hasContinuation } = markerLineBreaks(state)
  // The first line of an existing item already owns its marker. Changing it
  // alone leaves the original Markdown breaks of its continuations intact.
  const linesMap = breaks.length && (multiple || hasContinuation || !listKindAt(state.selection.$from))
    ? splitMarkerLines(tr, breaks, pickedLinePositions(state)) : StepMap.empty
  return { tr, linesMap }
}

/** Toggle the caret's marker or apply the same marker to the chosen lines. */
export function toggleCurrentList(editor: Editor, kind: ListKind): boolean {
  const replaceBullets = taskReplacesMarker(editor.view.dom, true)
  if (kind !== 'taskList') {
    const handled = setSuggestionKind(editor, kind, replaceBullets)
    if (handled !== null) return handled
  }
  return editObjectLine(editor, ({ state, view }) => {
    const { tr, linesMap } = markerTransaction(state)
    const toOriginal = linesMap.invert()
    const gutter = removedMarkerGutters(editor, { restoreIndent: kind !== 'taskList' })
    const marked = kind !== 'taskList' && markEmptyParagraph(tr, kind)
    if (!marked && !toggleListInTransaction(editor.state, tr, kind, replaceBullets, pos => gutter(toOriginal.map(pos)))) return false
    if (kind === 'orderedList') updateFollowingNumbers(editor, tr, selectedLines(tr))
    view.dispatch(closeHistory(tr).scrollIntoView())
    return true
  }, true)
}

export function cycleTaskState(editor: Editor): boolean {
  return toggleCurrentList(editor, 'taskList')
}

type ListChange = 'add' | 'remove' | 'complete'
type MarkerKind = 'orderedList' | 'bulletList'
type LinePredicate = ($line: ResolvedPos) => boolean

function markerOnLine($line: ResolvedPos, kind?: MarkerKind) {
  return $line.index() === 0 && $line.parent.type.name === 'listItem' &&
    (!kind || $line.node(-1).type.name === kind)
}

function taskOnLine($line: ResolvedPos) {
  return $line.index() === 0 && ($line.parent.type.name === 'taskItem' || $line.parent.attrs.taskChecked != null)
}

function someSelectedLine(editor: Editor, test: LinePredicate) {
  const { state } = editor
  return selectedLines(state, true).some(line => test(state.doc.resolve(line)))
}

export function hasLineMarker(editor: Editor, kind?: MarkerKind) {
  return someSelectedLine(editor, line => markerOnLine(line, kind))
}

export function hasLineTask(editor: Editor) {
  return someSelectedLine(editor, taskOnLine)
}

function editSelectedLines(editor: Editor, kind: ListKind, change: 'add' | 'remove', test: LinePredicate) {
  return editObjectLine(editor, ({ state, view }) => {
    // Giving an unmarked continuation its own checkbox requires a split.
    // Removing an existing component only affects heads and keeps inline breaks.
    const { tr, linesMap } = change === 'add' ? markerTransaction(state) : { tr: state.tr, linesMap: StepMap.empty }
    const lines = selectedLines(tr, change === 'remove')
    const targets = lines.filter(line => test(tr.doc.resolve(line)))
    if (!targets.length) return false
    const toOriginal = linesMap.invert()
    const gutter = removedMarkerGutters(editor, { restoreIndent: kind !== 'taskList' })
    // Edit each component independently of the display preference that can
    // put a checkbox in the bullet's place. Keep the full selection for undo.
    const before = tr.doc
    changeSelectedListKind(tr, lines, kind, change, false, line => gutter(toOriginal.map(line)), targets)
    if (change === 'remove' && kind !== 'taskList') updateNumbering(editor.state, tr, before, targets)
    view.dispatch(closeHistory(tr).scrollIntoView())
    return true
  }, true)
}

export function removeLineMarkers(editor: Editor, kind?: MarkerKind) {
  return editSelectedLines(editor, kind ?? 'bulletList', 'remove', line => markerOnLine(line, kind))
}

export function setLineTask(editor: Editor, present: boolean) {
  return editSelectedLines(editor, 'taskList', present ? 'add' : 'remove', line => taskOnLine(line) !== present)
}

function allBulletsVisible(doc: PMNode, positions: readonly number[]) {
  return positions.every(pos => doc.resolve(pos + 1).node(-1).attrs.taskChecked == null)
}

function allHaveMarker(doc: PMNode, positions: readonly number[], kind: ListKind, replaceBullets: boolean) {
  if (commonListKind(doc, positions) !== kind) return false
  // A legacy combined bullet is currently displayed as a checkbox. Applying a
  // bullet here explicitly requests that visible marker again.
  return kind !== 'bulletList' || !replaceBullets || allBulletsVisible(doc, positions)
}

// An explicit command on an ordinary empty line uses the same reference as a
// preview. A line carrying a removed marker's gutter keeps its restoration path.
function markEmptyParagraph(tr: Transaction, kind: MarkerKind) {
  const { selection } = tr
  const { $from } = selection
  if (!(selection instanceof TextSelection) || !selection.empty || pickedLinePositions(tr).length ||
      !['paragraph', 'heading'].includes($from.parent.type.name) || $from.parent.content.size ||
      listKindAt($from) || unmarkedDepthAt($from)) return false
  const choice = markerSuggestion($from, markerLevel($from), kind)
  const reference = choice?.reference
  if (!changeListInTransaction(tr, kind, {
    orderedStart: kind === 'orderedList' ? choice?.ordinal ?? 1 : undefined,
    continuationAttrs: { ...reference?.attrs, listFormat: reference?.model ?? null },
  })) return false
  if (reference?.style) {
    const marks = tr.storedMarks
    tr.setNodeAttribute(tr.selection.$from.before(-1), 'markerStyle', reference.style).setStoredMarks(marks)
  }
  return true
}

export function toggleSingleMarker(state: EditorState, tr: Transaction, kind: ListKind, gutter?: GutterAt) {
  const { doc, selection: { $from } } = tr
  const removing = kind === 'orderedList' && listKindAt($from) === kind
  if (!changeListInTransaction(tr, kind, { gutter, autoRenumber: autoRenumberFollowing(state) })) return false
  if (removing) updateNumbering(state, tr, doc, [$from.before()])
  return true
}

function toggleListInTransaction(state: EditorState, tr: Transaction, kind: ListKind, replaceBullets: boolean, gutter?: GutterAt): boolean {
  const picks = pickedLinePositions(tr)
  const { selection } = tr
  const current = listKindAt(selection.$from)
  const swapBullet = replaceBullets && (kind === 'taskList' && current === 'bulletList' ||
    kind === 'bulletList' && (current === 'taskList' || (current && selection.$from.node(-1).attrs.taskChecked != null)))
  if (!swapBullet && !picks.length && selection instanceof TextSelection && selection.$from.sameParent(selection.$to)) {
    const { $from } = selection
    const depth = itemDepthAt($from)
    if (kind === 'taskList' && depth) {
      const item = $from.node(depth)
      const attr = item.type.name === 'taskItem' ? 'checked' : 'taskChecked'
      const checked = item.attrs[attr]
      const complete = checked === false
      if (complete || attr === 'taskChecked') {
        const value = checked == null ? false : complete ? true : null
        const marks = tr.storedMarks
        tr.setNodeAttribute($from.before(depth), attr, value).setStoredMarks(marks)
        return true
      }
    }
    if (!toggleSingleMarker(state, tr, kind, gutter)) return false
  } else {
    const positions = selectedLines(tr)
    if (!positions.length) return false
    let change: ListChange = 'add'
    if (kind === 'taskList') {
      const status = taskStateOfLines(tr.doc, positions)
      if (status !== 'missing') change = status === 'pending' ? 'complete' : 'remove'
    } else if (allHaveMarker(tr.doc, positions, kind, replaceBullets)) change = 'remove'
    const before = tr.doc
    changeSelectedListKind(tr, positions, kind, change, replaceBullets, gutter)
    if (change === 'remove' && kind === 'orderedList') updateNumbering(state, tr, before, positions)
  }
  return true
}

function changeSelectedListKind(
  tr: Transaction, positions: readonly number[], kind: ListKind, change: ListChange, replaceBullets: boolean, gutter?: GutterAt,
  targets = positions,
): readonly number[] {
  const { doc, storedMarks } = tr
  const picks = pickedLinePositions(tr)
  const markers = hasPickedMarkers(tr)
  let newPositions = changeListRows(tr, positions, kind, change, replaceBullets, gutter, targets)
  if (kind === 'orderedList' && change === 'add')
    newPositions = continueSelectedNumbering(tr, doc, positions, newPositions)
  if (picks.length) setPickedLines(tr, newPositions, markers)
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return newPositions
}

function changeListRows(
  tr: Transaction, positions: readonly number[], kind: ListKind, change: ListChange, replaceBullets: boolean, gutter?: GutterAt,
  targets = positions,
): readonly number[] {
  const { doc, selection } = tr
  const firstStep = tr.steps.length
  changeSelectedLists(tr, targets, kind, change, replaceBullets, gutter)
  const mapped = positionsAfterListChange(doc, tr.doc)
  const endpoint = ($pos: ResolvedPos) => $pos.parent.isTextblock
    ? mapped.get($pos.before())! + 1 + $pos.parentOffset
    : tr.mapping.slice(firstStep).map($pos.pos)
  if (selection instanceof DisjointTextSelection) {
    tr.setSelection(selection.mapPositions(tr.doc, pos => endpoint(doc.resolve(pos))))
  } else if (selection instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, endpoint(selection.$anchor), endpoint(selection.$head)))
  } else if (selection instanceof CellSelection) {
    // The edit changes blocks inside the selected cells, leaving their grid and
    // the start of the enclosing table intact even for cells without text.
    const tableStart = selection.$anchorCell.start(-1)
    const oldGrid = TableMap.get(selection.$anchorCell.node(-1))
    const newGrid = TableMap.get(tr.doc.nodeAt(tableStart - 1)!)
    const mapCell = ($cell: ResolvedPos) => {
      const { top, left } = oldGrid.findCell($cell.pos - tableStart)
      return tableStart + newGrid.map[top * newGrid.width + left]
    }
    tr.setSelection(CellSelection.create(tr.doc, mapCell(selection.$anchorCell), mapCell(selection.$headCell)))
  }
  return positions.map(pos => mapped.get(pos)!)
}

type TypedMarker =
  | { kind: 'orderedList'; start: number; style: NumberStyle }
  | { kind: 'bulletList' }
  | { kind: 'taskList'; checked: boolean; replaceBullets: boolean }

/** Replace the marker at the caret and continue compatible numbering below it. */
export function replaceTypedMarker(tr: Transaction, marker: TypedMarker, defaults = STANDARD_LIST_FORMAT,
  autoRenumber = true, byLevel = true): boolean {
  const { $from, empty } = tr.selection
  const source = listKindAt($from)
  if (!source || !empty || !$from.parent.isTextblock || $from.parentOffset !== 0) return false
  const { storedMarks } = tr
  if (marker.kind === 'taskList') {
    const keepMarker = source === 'orderedList' || (source === 'bulletList' &&
      (!marker.replaceBullets || hasExplicitBulletFormat($from.node(-2))))
    if (keepMarker) tr.setNodeAttribute($from.before(-1), 'taskChecked', marker.checked)
    else if (!changeListInTransaction(tr, 'taskList', { checked: marker.checked })) return false
  } else {
    if (source !== marker.kind) {
      // A neighboring list may use a different model. Keep this item's
      // children in their original model when their parent changes marker.
      if (!changeListInTransaction(tr, marker.kind, {
        orderedStart: marker.kind === 'orderedList' ? marker.start : undefined,
        continuationAttrs: { listFormat: $from.node(-2).attrs.listFormat ?? null },
      })) return false
    } else if (marker.kind === 'orderedList') {
      setTypedOrdinal(tr, marker.start)
    }
    const $head = tr.selection.$from
    if (marker.kind === 'bulletList') {
      if ($head.node(-1).attrs.taskChecked != null) tr.setNodeAttribute($head.before(-1), 'taskChecked', null)
    } else {
      setTypedNumberStyle(tr, marker.style, defaults, byLevel)
      if (autoRenumber) continueNumbering(tr, [$head.before()], defaults, byLevel)
    }
  }
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return true
}

export function setTypedNumberStyle(tr: Transaction, style: NumberStyle, defaults: ListFormat, byLevel = true) {
  const $head = tr.selection.$from
  const format = listFormatAt($head, defaults)
  const inherited = format.numbers[styleLevelAt($head, byLevel) % format.numbers.length]
  const override = style === 'decimal' && inherited === 'decimal' ? null : style
  if ($head.node(-1).attrs.numberPrefix || $head.node(-1).attrs.markerStyle !== override) {
    const marks = tr.storedMarks
    if ($head.node(-1).attrs.numberPrefix) tr.setNodeAttribute($head.before(-1), 'numberPrefix', null)
    tr.setNodeAttribute($head.before(-1), 'markerStyle', override).setStoredMarks(marks)
  }
}

function numberStyleAt(defaults: ListFormat, byLevel: boolean) {
  return ({ list, index, model }: OutlineMarker, level: number) =>
    numberStyle(list.child(index), byLevel ? level - 1 : 0, decodeListFormat(model) ?? defaults)
}

function continueNumbering(tr: Transaction, lines: readonly number[], defaults: ListFormat, byLevel: boolean, followingStyle?: NumberStyle) {
  return renumberFollowing(tr, lines, numberStyleAt(defaults, byLevel), followingStyle)
}

function updateFollowingNumbers(editor: Editor, tr: Transaction, lines: readonly number[]) {
  if (!autoRenumberFollowing(editor.state)) return lines
  return continueNumbering(tr, lines, getListFormat(editor, tr.doc.resolve(0)), listMarkersByLevel(editor.state))
}

function updateNumbering(state: EditorState, tr: Transaction, before: PMNode, removed?: readonly number[]) {
  if (removed && !removed.some(line => markerOnLine(before.resolve(line), 'orderedList'))) return
  const defaults = markerKey.getState(state)?.defaults ?? STANDARD_LIST_FORMAT
  const styleAt = numberStyleAt(defaults, listMarkersByLevel(state))
  reconcileNumbering(tr, before, styleAt, autoRenumberFollowing(state), new Set(removed))
}

export function continueNumberingAfterInsertion(editor: Editor, tr: Transaction, line: number) {
  updateFollowingNumbers(editor, tr, [line])
}

export function numberPastedItems(state: EditorState, tr: Transaction, end: number, automatic: PastedNumber, slot?: NumberSlot) {
  const defaults = markerKey.getState(state)?.defaults ?? STANDARD_LIST_FORMAT
  renumberPasted(tr, end, numberStyleAt(defaults, listMarkersByLevel(state)), automatic,
    autoRenumberFollowing(state) ? slot : undefined)
}

export function renumberFromItem(editor: Editor, value: number, style?: NumberStyle, applyFormatToFollowing = false): boolean {
  if (!Number.isInteger(value) || value < 1 || value > MAX_ORDINAL_INPUT ||
      (style !== undefined && !isNumberStyle(style)) || markerOrdinal(editor) === null) return false
  const { tr, storedMarks } = editor.state
  setTypedOrdinal(tr, value, style)
  const { $from } = tr.selection
  if (applyFormatToFollowing) {
    const format = getListFormat(editor, $from)
    const byLevel = listMarkersByLevel(editor.state)
    const followingStyle = style ?? numberStyle($from.node(-1), styleLevelAt($from, byLevel), format)
    continueNumbering(tr, [$from.before()], format, byLevel, followingStyle)
  } else {
    continueNumberingAfterInsertion(editor, tr, $from.before())
  }
  if (tr.docChanged) {
    if (storedMarks) tr.setStoredMarks(storedMarks)
    editor.view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return true
}

/** Marker groups follow the clicked list's model; a document-wide selection
 * uses the application's model at each level. An explicit style is pinned. */
export function applyMarkerStyle(
  editor: Editor, kind: MarkerKind, style?: NumberStyle | BulletStyle,
): boolean {
  if (style !== undefined && !(kind === 'orderedList' ? isNumberStyle(style) : isBulletStyle(style)))
    return false
  return editObjectLine(editor, target => setMarkerStyle(editor, target, kind, style), true)
}

export function applyBulletModelToSelection(editor: Editor, bullets: ListFormat['bullets']): boolean {
  if (!isListFormat({ ...STANDARD_LIST_FORMAT, bullets })) return false
  return editObjectLine(editor, target => setMarkerStyle(editor, target, 'bulletList', bullets), true)
}

// A list can inherit a new cycle only when every marker below it is selected.
// A complete sublist may still have a partially selected parent.
function setCoveredBulletLists(tr: Transaction, lines: readonly number[], bullets: ListFormat['bullets'], defaults: ListFormat) {
  const selected = new Set(lines)
  let coveredUntil = 0
  for (const line of [...selected].sort((a, b) => a - b)) {
    const $head = tr.doc.resolve(line)
    if (!markerOnLine($head, 'bulletList') || $head.index(-1) !== 0) continue
    const list = $head.node(-1)
    const pos = $head.before(-1)
    if (line < coveredUntil) {
      // Only a local format can interrupt inheritance from the selected ancestor.
      if (!list.attrs.listFormat) continue
    } else {
      let complete = true
      list.descendants((node, offset) => {
        if (node.isTextblock || !complete) return false
        // Line positions point inside both the list and the item, before its first block.
        if (node.type.name === 'listItem' || node.type.name === 'taskItem')
          complete = selected.has(pos + offset + 2)
        return complete
      })
      if (!complete) continue
      coveredUntil = pos + list.nodeSize
    }
    const format = encodeListFormat({ ...listFormatAt($head, defaults), bullets })
    if (list.attrs.listFormat !== format) tr.setNodeAttribute(pos, 'listFormat', format)
  }
}

function setMarkerStyle(editor: Editor, { state, view }: IndentTarget, kind: MarkerKind,
  choice?: NumberStyle | BulletStyle | ListFormat['bullets']) {
  const { tr } = markerTransaction(state)
  const defaults = markerKey.getState(editor.state)?.defaults ?? STANDARD_LIST_FORMAT
  const style = typeof choice === 'string' ? choice : null
  const model = Array.isArray(choice) ? { ...defaults, bullets: choice }
    : hasPickedMarkers(state) ? getListFormat(editor)
    : state.selection instanceof AllSelection ? defaults : null
  let lines = selectedLines(tr)
  if (!lines.length) return false
  const replaceBullets = taskReplacesMarker(editor.view.dom, true)
  const restored = !choice && replaceBullets && kind === 'bulletList' ? lines.map(line => {
    const $pos = tr.doc.resolve(line + 1)
    return listKindAt($pos) === 'bulletList' && $pos.node(-1).attrs.taskChecked != null
  }) : []
  const marked = markEmptyParagraph(tr, kind)
  if (marked) {
    lines = [tr.selection.$from.before()]
  } else if (!allHaveMarker(tr.doc, lines, kind, replaceBullets)) {
    lines = changeSelectedListKind(tr, lines, kind, 'add', replaceBullets)
  } else if (kind === 'orderedList' && !choice && hasPickedMarkers(state)) {
    lines = continueSelectedNumbering(tr, tr.doc, lines, lines)
  }
  if (Array.isArray(choice)) setCoveredBulletLists(tr, lines, choice, defaults)
  const byLevel = listMarkersByLevel(editor.state)
  for (const [i, line] of lines.entries()) {
    if (restored[i] || (marked && !choice)) continue
    const $pos = tr.doc.resolve(line + 1)
    const depth = itemDepthAt($pos)
    if (!depth || $pos.node(depth - 1).type.name !== kind) continue
    let override = style
    if (!style && model) {
      const level = styleLevelAt($pos, byLevel)
      const inherited = listFormatAt($pos, defaults)
      const styles = kind === 'orderedList' ? 'numbers' : 'bullets'
      const styleAtLevel = model[styles][level % model[styles].length]
      if (styleAtLevel !== inherited[styles][level % inherited[styles].length]) override = styleAtLevel
    }
    if ($pos.node(depth).attrs.numberPrefix) tr.setNodeAttribute($pos.before(depth), 'numberPrefix', null)
    if ($pos.node(depth).attrs.markerStyle !== override)
      tr.setNodeAttribute($pos.before(depth), 'markerStyle', override)
  }
  if (kind === 'orderedList') lines = updateFollowingNumbers(editor, tr, lines)
  if (tr.docChanged) {
    if (pickedLinePositions(state).length) setPickedLines(tr, lines, hasPickedMarkers(state))
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return true
}

/** Explicit numbering applies to the selected lists and their descendants. */
export function applyListFormat(
  editor: Editor, format: ListFormat, kind: 'orderedList' | 'bulletList' = 'orderedList',
): boolean {
  if (!isListFormat(format)) return false
  const replaceBullets = taskReplacesMarker(editor.view.dom, true)
  return editObjectLine(editor, target => setListFormat(editor, target, format, kind, replaceBullets), true)
}

function setListFormat(editor: Editor, { state, view }: IndentTarget, format: ListFormat, kind: MarkerKind, replaceBullets: boolean) {
  const { tr } = markerTransaction(state)
  const before = tr.doc
  let lines = selectedLines(tr)
  if (!lines.length) return false
  const addMarkers = !allHaveMarker(before, lines, kind, replaceBullets)
  if (addMarkers) {
    if (!toggleListInTransaction(editor.state, tr, kind, replaceBullets)) return false
    const positions = positionsAfterListChange(before, tr.doc)
    lines = lines.map((pos) => positions.get(pos)!)
  }
  const encoded = encodeListFormat(format)
  const lists = new Set<number>()
  for (const line of lines) {
    const $pos = tr.doc.resolve(line + 1)
    const depth = itemDepthAt($pos)
    if (depth && $pos.node(depth - 1).type.name === kind) lists.add($pos.before(depth - 1))
  }
  for (const pos of lists) {
    if (tr.doc.nodeAt(pos)?.attrs.listFormat !== encoded) tr.setNodeAttribute(pos, 'listFormat', encoded)
  }
  if (addMarkers && kind === 'orderedList') lines = updateFollowingNumbers(editor, tr, lines)
  if (tr.docChanged) {
    if (pickedLinePositions(state).length) setPickedLines(tr, lines, hasPickedMarkers(state))
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return Boolean(lists.size)
}

function listFormatAt($pos: ResolvedPos, defaults: ListFormat) {
  for (let d = $pos.depth; d > 0; d--) {
    const explicit = decodeListFormat($pos.node(d).attrs.listFormat)
    if (explicit) return explicit
  }
  return defaults
}

export function getListFormat(editor: Pick<Editor, 'state'>, $pos = editor.state.selection.$from): ListFormat {
  const defaults = markerKey.getState(editor.state)?.defaults ?? STANDARD_LIST_FORMAT
  return listFormatAt($pos, defaults)
}

/** Resolve an ambiguous prefix at the column where the marker will appear.
 * A removed marker can have its own offset relative to its Markdown parent. */
export function typedNumberSequence(tr: Transaction, defaults: ListFormat, byLevel: boolean) {
  const { $from } = tr.selection
  const group = unmarkedDepthAt($from)
  let level = markerLevel($from)
  if (group) {
    const source = $from.node(group)
    const item = withMarker(tr.doc.type.schema.nodes.listItem, source, source.content)
    level = itemMarkerLevel(item, depthBefore($from, group) + 1)
  }
  return numberSequenceAtLevel($from, level, defaults, byLevel, {
    allowFollowing: !listKindAt($from), countEmptyNumbers: true,
  })
}

function numberStyle(item: PMNode, level: number, format: ListFormat): NumberStyle {
  if (item.attrs.numberPrefix) return 'decimal'
  return isNumberStyle(item.attrs.markerStyle) ? item.attrs.markerStyle : format.numbers[level % format.numbers.length]
}

function bulletStyle(item: PMNode, level: number, format: ListFormat): BulletStyle {
  return isBulletStyle(item.attrs.markerStyle) ? item.attrs.markerStyle : format.bullets[level % format.bullets.length]
}

/** The marker actually drawn on the leading textblock of an item. */
export function effectiveMarker(list: PMNode, item: PMNode, level: number, format: ListFormat) {
  if (item.type.name !== 'listItem') return null
  if (list.type.name === 'orderedList') return { kind: 'number', style: numberStyle(item, level, format) } as const
  if (list.type.name === 'bulletList') return { kind: 'bullet', style: bulletStyle(item, level, format) } as const
  return null
}

function markerLabel(list: PMNode, index: number, level: number, format: ListFormat): string {
  const item = list.child(index)
  if (list.type.name === 'orderedList')
    return (item.attrs.numberPrefix ?? '') + numberMarker(numberStyle(item, level, format), Number(list.attrs.start) + index)
  // Standalone checkboxes use the same text margin as a bullet at this level.
  return BULLET_STYLES[bulletStyle(item, level, format)]
}

/** Use the whole proposed sibling sequence to align a pending marker exactly
 * where it will appear once the first character confirms the list item. */
export function listPreviewAt($pos: ResolvedPos, defaults: ListFormat, state: EditorState, widths?: number[]) {
  const byLevel = listMarkersByLevel(state)
  const font = markerKey.getState(state)?.pageFont
  const depth = $pos.depth - 1
  const level = depthBefore($pos, depth)
  const format = listFormatAt($pos, defaults)
  const list = $pos.node(depth - 1)
  const current = $pos.index(depth - 1)
  let marker = ''
  let widestEm = Number(list.attrs.markerWidth ?? 0)
  let long = false
  list.forEach((item, _offset, index) => {
    const itemLevel = byLevel ? itemMarkerLevel(item, level) : 0
    const label = markerLabel(list, index, itemLevel, format)
    const width = markerWidth(list, item, label, font)
    if (width <= MAX_INLINE_MARKER_EM) widestEm = Math.max(widestEm, width)
    widths?.push(width <= MAX_INLINE_MARKER_EM ? width : 0)
    if (index === current) {
      marker = label
      long = width > MAX_INLINE_MARKER_EM
    }
  })
  return { marker, widestEm, long, format }
}

function itemMarkerLevel(item: PMNode, depth: number) {
  return Math.max(0, headBase(item, depth) + item.attrs.lineIndent)
}

export function markerLevel($pos: ResolvedPos): number {
  const depth = itemDepthAt($pos)
  if (!depth) return depthBefore($pos, $pos.depth) + Math.max(0, Number($pos.parent.attrs.indent ?? 0) - 1)
  return itemMarkerLevel($pos.node(depth), depthBefore($pos, depth))
}

// Logical depth still determines sibling relationships and counters in both modes.
function styleLevelAt($pos: ResolvedPos, byLevel: boolean) {
  return byLevel ? markerLevel($pos) : 0
}

export function getNumberLevel(editor: Editor): 0 | 1 | 2 {
  return styleLevelAt(editor.state.selection.$from, listMarkersByLevel(editor.state)) % 3 as 0 | 1 | 2
}

/** A mixed selection has no single checked entry in the marker menu. */
export function selectedMarkerStyle(editor: Editor, kind: MarkerKind): NumberStyle | BulletStyle | null {
  const { state } = editor
  if (markerLineBreaks(state).hasContinuation) return null
  const defaults = markerKey.getState(state)?.defaults ?? STANDARD_LIST_FORMAT
  let common: NumberStyle | BulletStyle | null = null
  for (const line of selectedLines(state)) {
    const $pos = state.doc.resolve(line + 1)
    const depth = itemDepthAt($pos)
    if (!depth || $pos.node(depth - 1).type.name !== kind) return null
    const item = $pos.node(depth)
    const level = styleLevelAt($pos, listMarkersByLevel(state))
    const format = listFormatAt($pos, defaults)
    const style = kind === 'orderedList' ? numberStyle(item, level, format) : bulletStyle(item, level, format)
    if (common && common !== style) return null
    common = style
  }
  return common
}

export function refreshListFormat(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setMeta(markerKey, true))
}

// The transformation changes wrappers, never the order or count of textblocks.
// Use occurrences, as equal paragraphs can even share the same immutable node.
export function positionsAfterListChange(before: PMNode, after: PMNode): Map<number, number> {
  const original: number[] = []
  before.descendants((node, pos) => {
    if (!node.isTextblock) return true
    original.push(pos)
    return false
  })
  const result = new Map<number, number>()
  let index = 0
  after.descendants((node, pos) => {
    if (!node.isTextblock) return true
    result.set(original[index++], pos)
    return false
  })
  return result
}

interface MarkerGutter { dimensions: string; oneStep: boolean; listFormat: string | null; widestEm: number; widths: number[]; restoreIndent: boolean }
type GutterAt = (line: number) => MarkerGutter | undefined

export function removedMarkerGutters(editor: Pick<Editor, 'state' | 'view'>,
  { keepTaskGutter = false, restoreIndent = false }: { keepTaskGutter?: boolean; restoreIndent?: boolean } = {}): GutterAt {
  const { state, view } = editor
  const defaults = markerKey.getState(state)?.defaults ?? STANDARD_LIST_FORMAT
  const cache = new Map<number, MarkerGutter>()
  return line => {
    const $pos = state.doc.resolve(line + 1)
    const listPos = $pos.before(-2)
    let gutter = cache.get(listPos)
    if (!gutter) {
      const widths: number[] = []
      const { widestEm, format } = listPreviewAt($pos, defaults, state, widths)
      const element = view.nodeDOM(listPos)
      const style = element instanceof Element ? getComputedStyle(element) : null
      const step = parseFloat(style?.getPropertyValue('--folio-line-step') ?? '')
      const width = parseFloat(style?.paddingInlineStart ?? '')
      // An unmounted editor has no computed lengths. Use the default 12pt
      // writing font for that case. The mounted view supplies the actual step.
      const oneStep = step > 0 && Number.isFinite(width) ? Math.abs(width - step) < 0.02
        : widestEm + format.gapCm * 96 / 2.54 / 16 <= measureMarker('0000')
      gutter = { dimensions: encodeMarkerGutter(widestEm, format.gapCm), oneStep, widestEm, widths, restoreIndent, listFormat: $pos.node(-2).attrs.listFormat }
      cache.set(listPos, gutter)
    }
    // A simple task returns to its ordinary paragraph. Keep an explicit
    // gutter when the configured space exceeds the standard indentation step.
    return !keepTaskGutter && $pos.node(-2).type.name === 'taskList' && gutter.oneStep ? undefined : gutter
  }
}

// A split can take the widest marker out of one or both surviving segments.
// Reserve the original width only where another item no longer supplies it.
function retainMarkerWidth(list: PMNode, first: number, gutter?: MarkerGutter) {
  if (!gutter || gutter.oneStep || Number(list.attrs.markerWidth) >= gutter.widestEm) return list
  if (gutter.widths.slice(first, first + list.childCount).includes(gutter.widestEm)) return list
  return list.type.create({ ...list.attrs, markerWidth: Number(gutter.widestEm.toFixed(3)) }, list.content)
}

function withoutMarker(item: PMNode, list: PMNode, index: number, gutter?: MarkerGutter): PMNode {
  const { itemIndent, lineIndent } = item.attrs
  const head = item.firstChild!
  if (item.childCount === 1 && !itemIndent && !lineIndent) {
    if (!gutter) return head
    // An empty line in a sequence and the start of a custom count need to
    // rejoin their neighbours, even after saving. A group without a gutter
    // keeps that context without moving the text away from its own margin.
    const keepSequence = list.type.name === 'orderedList' &&
      (index === 0 ? list.attrs.start > 1 && list.childCount > 1 : !head.content.size)
    if (gutter.restoreIndent && !keepSequence) return head
    if (!gutter.restoreIndent && gutter.oneStep && head.type.name === 'paragraph' && head.content.size)
      return head.type.create({ ...head.attrs, indent: Math.max(1, head.attrs.indent) }, head.content, head.marks)
  }
  const content = gutter?.listFormat ? inheritListFormat(item, gutter.listFormat).content : item.content
  let markerGutter = gutter?.dimensions
  if (gutter?.restoreIndent) {
    // The empty head of a block object and the object share a single line.
    const children = item.childCount > (isMediaHead(item, 1) ? 2 : 1)
    markerGutter = children ? childMarkerGutter(gutter.dimensions) : undefined
  }
  return item.type.schema.nodes.unmarkedItem.create({ itemIndent, lineIndent, markerGutter }, content)
}

function withMarker(type: NodeType, source: PMNode, content: Fragment, checked?: boolean) {
  const { itemIndent, lineIndent } = source.attrs
  const value = checked ?? source.attrs.taskChecked ?? source.attrs.checked
  const task = type.name === 'taskItem' ? { checked: value ?? false } : { taskChecked: value ?? null }
  // The list visually absorbs the first indent step. Preserve it in the head
  // so removing the marker after a reload can restore the original margin.
  // A newly marked item regains its list's gutter. Keep a continuation's
  // adjustment on the head using the marker's existing signed line offset.
  if (itemIndent < 0)
    return type.create({ lineIndent: Math.max(-Number.MAX_SAFE_INTEGER, lineIndent + itemIndent), ...task }, content)
  return type.create({ itemIndent, lineIndent, ...task }, content)
}

interface ListRun {
  type: NodeType
  attrs: Attrs | null
  items: PMNode[]
  original: PMNode | null
  lastSource: number | null
  firstIndex: number
}

/** Rebuild each affected sibling sequence once. At each depth keep the item's
 * first paragraph with its marker, and visit its continuation blocks separately. */
function changeSelectedLists(tr: Transaction, positions: readonly number[], kind: ListKind, change: ListChange, replaceBullets: boolean, gutter?: GutterAt) {
  const remove = change === 'remove'
  const targets = new Set(positions)
  const columns = new Map<number, MarkerGutter>()
  if (remove && gutter) {
    for (const line of targets) {
      const $pos = tr.doc.resolve(line + 1)
      const list = listKindAt($pos)
      if (kind === 'taskList' && list !== 'taskList' && !(replaceBullets && list === 'bulletList')) continue
      const column = gutter(line)
      if (column && (kind !== 'taskList' || !column.oneStep)) columns.set($pos.before(-2), column)
    }
  }
  const schema = tr.doc.type.schema
  const requested = schema.nodes[kind]
  const itemType = schema.nodes[kind === 'taskList' ? 'taskItem' : 'listItem']

  function rewrite(parent: PMNode, contentStart: number, keepFirst = false): PMNode {
    const blocks: PMNode[] = []
    // Track original list occurrences so adjacent independent lists retain their boundaries.
    let run: ListRun | undefined
    function flush() {
      if (!run) return
      const content = Fragment.fromArray(run.items)
      const list = run.original?.content.eq(content) ? run.original : run.type.create(run.attrs, content)
      blocks.push(retainMarkerWidth(list, run.firstIndex, run.lastSource === null ? undefined : columns.get(run.lastSource)))
      run = undefined
    }
    function plain(block: PMNode) {
      flush()
      blocks.push(block)
    }
    function marked(
      item: PMNode, source: PMNode | null, sourcePos: number, index: number, type: NodeType,
      mayRenumber = false,
    ) {
      const kept = source?.type === type ? source : null
      const start = kept && type.name === 'orderedList' ? kept.attrs.start + index : 1
      const previousSource = run?.lastSource
      const independent = kept && previousSource != null && previousSource !== sourcePos
      // A newly numbered line can continue the previous sequence. An existing
      // sequence on the right keeps its ordinal if it was outside the selection.
      const restart = kept && type.name === 'orderedList' && previousSource !== sourcePos && run &&
        start !== (run.attrs?.start ?? 1) + run.items.length && !(mayRenumber && start === 1)
      const format = type.name === 'taskList' ? null : source?.attrs.listFormat
      const differentFormat = (kept || format) && (run?.attrs?.listFormat ?? null) !== (format ?? null)
      if (!run || run.type !== type || independent || restart || differentFormat) {
        flush()
        const attrs = kept && type.name === 'orderedList' ? { ...kept.attrs, start }
          : kept?.attrs ?? (format ? { listFormat: format } : null)
        run = { type, attrs, items: [], lastSource: null, firstIndex: index, original: index === 0 ? kept : null }
      }
      run.items.push(item)
      run.lastSource = kept ? sourcePos : null
    }

    parent.forEach((node, offset, index) => {
      const pos = contentStart + offset
      if (keepFirst && index === 0) return plain(node)
      if (isList(node.type.name)) {
        const preserveBullet = kind === 'taskList' && replaceBullets && hasExplicitBulletFormat(node)
        let mayRenumber = false
        if (node.type === requested && kind === 'orderedList' && node.attrs.start === 1) {
          let selectedItems = 0
          node.forEach((_item, itemOffset) => {
            if (targets.has(pos + itemOffset + 2)) selectedItems++
          })
          mayRenumber = selectedItems === node.childCount
        }
        node.forEach((original, itemOffset, itemIndex) => {
          const head = pos + 2 + itemOffset
          const selected = targets.has(head)
          const item = original.childCount === 1 ? original : rewrite(original, head, true)
          if (selected && change === 'complete') {
            const attr = item.type.name === 'taskItem' ? 'checked' : 'taskChecked'
            const result = item.attrs[attr] ? item : item.type.create({ ...item.attrs, [attr]: true }, item.content, item.marks)
            return marked(result, node, pos, itemIndex, node.type)
          }
          if (selected && kind === 'taskList' && item.type.name === 'listItem') {
            if (replaceBullets && node.type.name === 'bulletList') {
              if (remove || (item.attrs.taskChecked == null && !preserveBullet)) {
                const source = node.attrs.listFormat ? inheritListFormat(item, node.attrs.listFormat) : item
                if (remove) return plain(withoutMarker(source, node, itemIndex, columns.get(pos)))
                return marked(withMarker(itemType, source, source.content, false), node, pos, itemIndex, requested)
              }
            }
            const taskChecked = remove ? null : item.attrs.taskChecked ?? false
            const result = item.attrs.taskChecked === taskChecked ? item
              : item.type.create({ ...item.attrs, taskChecked }, item.content, item.marks)
            return marked(result, node, pos, itemIndex, node.type)
          }
          if (selected && !remove && kind === 'bulletList' && replaceBullets &&
              (item.type.name === 'taskItem' || item.attrs.taskChecked != null)) {
            const bullet = node.type === requested ? item : withMarker(itemType, item, item.content)
            return marked(bullet.type.create({ ...bullet.attrs, taskChecked: null }, bullet.content, bullet.marks),
              node, pos, itemIndex, requested)
          }
          if (selected && remove && item.attrs.taskChecked != null) {
            const content = node.attrs.listFormat ? inheritListFormat(item, node.attrs.listFormat).content : item.content
            const task = withMarker(schema.nodes.taskItem, item, content)
            return marked(task, node, pos, itemIndex, schema.nodes.taskList)
          }
          if (selected && remove) return plain(withoutMarker(item, node, itemIndex, columns.get(pos)))
          const result = selected && node.type !== requested ? withMarker(itemType, item, item.content) : item
          marked(result, node, pos, itemIndex, selected ? requested : node.type, mayRenumber)
        })
      } else if (node.type.name === 'unmarkedItem') {
        const group = rewrite(node, pos + 1, true)
        if (targets.has(pos + 1)) marked(withMarker(itemType, group, group.content), null, pos, 0, requested)
        else plain(group)
      } else if (targets.has(pos)) {
        marked(withMarker(itemType, node, Fragment.from(node)), null, pos, 0, requested)
      } else {
        plain(node.isLeaf || node.isTextblock ? node : rewrite(node, pos + 1))
      }
    })
    flush()
    return blocks.length === parent.childCount && blocks.every((block, i) => block === parent.child(i))
      ? parent : parent.copy(Fragment.fromArray(blocks))
  }

  const before = tr.doc
  replaceChangedBlocks(tr, rewrite(before, 0))
}

// Commit only the changed sibling interval. Unrelated blocks and their
// positions must survive both list formatting and a staged block move.
export function replaceChangedBlocks(tr: Transaction, after: PMNode) {
  const before = tr.doc
  if (before === after) return
  let first = 0
  let start = 0
  while (first < before.childCount && first < after.childCount && before.child(first) === after.child(first)) {
    start += before.child(first++).nodeSize
  }
  let oldLast = before.childCount
  let newLast = after.childCount
  let suffix = 0
  while (oldLast > first && newLast > first && before.child(oldLast - 1) === after.child(newLast - 1)) {
    suffix += before.child(--oldLast).nodeSize
    newLast--
  }
  tr.replaceWith(start, before.content.size - suffix, after.content.cut(start, after.content.size - suffix))
}

// Typing a checkbox inside a bullet item and clicking a list button operate
// on the same item boundaries. Input rules supply their own transaction.
export function changeListInTransaction(
  tr: Transaction, kind: ListKind,
  { checked, gutter, orderedStart, continueSequence, keepChildIndent, pendingRemoval = false, continuationAttrs, autoRenumber }: {
    checked?: boolean; gutter?: GutterAt; orderedStart?: number; continueSequence?: boolean; keepChildIndent?: boolean; pendingRemoval?: boolean
    continuationAttrs?: Attrs; autoRenumber?: boolean
  } = {},
): boolean {
  const { selection, storedMarks } = tr
  const { $from, $to } = selection
  const schema = tr.doc.type.schema
  const depth = itemDepthAt($from)
  if (!continuationAttrs && !pendingRemoval && depth && $from.node(depth - 1).type.name === kind && $from.node(depth).attrs.taskChecked != null) {
    // Removing the number or bullet leaves the independently checkable task.
    kind = 'taskList'
  }
  const itemType = schema.nodes[kind === 'taskList' ? 'taskItem' : 'listItem']
  const target = schema.nodes[kind]
  if (!target || !itemType) return false
  const inList = depth > 0
  const unmarkedDepth = unmarkedDepthAt($from)
  const groupDepth = inList ? depth - 1 : unmarkedDepth || $from.depth
  if (!groupDepth) return false
  const container = $from.node(groupDepth)
  if (!inList && !unmarkedDepth && !container.isTextblock) return false

  const parent = $from.node(groupDepth - 1)
  const index = $from.index(groupDepth - 1)
  let firstIndex = index
  let endIndex = index + 1
  let from = $from.before(groupDepth)
  let to = from + container.nodeSize
  const prefix: PMNode[] = []
  const suffix: PMNode[] = []
  const oldItem = inList ? $from.node(depth) : container
  const relative = $from.pos - $from.before(inList ? depth : groupDepth)
  const remove = inList && container.type === target && !continuationAttrs
  if (remove && checked !== undefined) {
    tr.setNodeAttribute($from.before(depth), 'checked', checked)
    return true
  }
  let middle: PMNode[]
  let mappedOffset: number
  const column = remove ? gutter?.($from.before(depth) + 1) : undefined

  if (inList) {
    const indexInList = $from.index(groupDepth)
    const items = children(container)
    if (indexInList) {
      prefix.push(retainMarkerWidth(container.copy(Fragment.from(items.slice(0, indexInList))), 0, column))
    }
    if (indexInList + 1 < items.length) {
      // Enter temporarily removes its new, unconfirmed sibling. Its suffix
      // still starts where it did before Enter. A real edit keeps the next ordinal.
      const attrs =
        container.type.name === 'orderedList'
          ? { ...container.attrs, start: container.attrs.start + indexInList + (pendingRemoval ? 0 : 1) }
          : container.attrs
      const tail = container.type.create(attrs, items.slice(indexInList + 1))
      suffix.push(retainMarkerWidth(tail, indexInList + 1, column))
    }
  }

  if (remove) {
    const unmarked = withoutMarker(oldItem, container, $from.index(groupDepth), column)
    middle = [unmarked]
    mappedOffset = relative - Number(unmarked.isTextblock)
  } else {
    let itemContent: Fragment
    let extraOffset = 0
    if (inList || unmarkedDepth) itemContent = inList && kind === 'taskList' && container.attrs.listFormat
      ? inheritListFormat(oldItem, container.attrs.listFormat).content : oldItem.content
    else if (oldItem.type.name === 'paragraph' || oldItem.type.name === 'heading')
      itemContent = Fragment.from(oldItem)
    else {
      // listItem requires a leading paragraph. Preserve the formatted block.
      const spacer = schema.nodes.paragraph.create()
      itemContent = Fragment.from([spacer, oldItem])
      extraOffset = spacer.nodeSize
    }
    if (!itemType.validContent(itemContent)) return false
    let item = withMarker(itemType, oldItem, itemContent, checked)
    if (keepChildIndent && unmarkedDepth && item.childCount > 1) {
      const base = depthBefore($from, unmarkedDepth)
      const oldBranch = base + branchOffset(oldItem, base)
      const newBranch = base + 1 + branchOffset(item, base + 1)
      if (oldBranch !== newBranch) {
        item = item.copy(Fragment.fromArray([item.firstChild!, ...item.content.content.slice(1).map((child, index) =>
          isMediaHead(oldItem, index + 1) ? child : relocate(child, oldBranch, newBranch, 0, true))]))
      }
    }
    let items = [item]
    let attrs: Attrs | null = continuationAttrs ?? (inList && kind !== 'taskList' && container.attrs.listFormat
      ? { listFormat: container.attrs.listFormat } : null)
    mappedOffset = relative + (inList || unmarkedDepth ? 1 : 2) + extraOffset
    const left = index > 0 && !prefix.length ? parent.child(index - 1) : null
    const right = index + 1 < parent.childCount && !suffix.length ? parent.child(index + 1) : null
    const continuesLeft = orderedStart === undefined || (left && left.attrs.start + left.childCount === orderedStart)
    if (left?.type === target && continuesLeft && (!attrs || attrs.listFormat === left.attrs.listFormat)) {
      firstIndex--
      from -= left.nodeSize
      mappedOffset += left.content.size
      items = [...children(left), ...items]
      attrs = left.attrs
    }
    if (orderedStart !== undefined && firstIndex === index) {
      attrs = { ...attrs, start: orderedStart }
    }
    if (kind === 'orderedList' && !attrs && right?.type === target && right.attrs.start > 1 &&
      (unmarkedDepth || oldItem.attrs.indent > 0)) {
      // Automatic numbering only closes gaps between peers. A successor
      // at another visual level kept its ordinal even in the same list.
      const depth = depthBefore($from, groupDepth) + 1
      const shifted = autoRenumber && itemMarkerLevel(item, depth) === itemMarkerLevel(right.firstChild!, depth)
      attrs = { ...right.attrs, start: right.attrs.start - (shifted ? 0 : 1) }
    }
    const nextOrdinal = (attrs?.start ?? 1) + items.length
    // Adding a task between consecutive numbers shifts the old successor by one.
    const continuesRight = kind !== 'orderedList' || right?.attrs.start === nextOrdinal ||
      (continueSequence && firstIndex < index && right?.attrs.start === nextOrdinal - 1)
    if (right?.type === target && continuesRight && (!attrs || (attrs.listFormat ?? null) === right.attrs.listFormat)) {
      if (!attrs && right.attrs.listFormat) attrs = { ...right.attrs, start: 1 }
      endIndex++
      to += right.nodeSize
      items.push(...children(right))
    }
    middle = [target.create(attrs, items)]
  }

  const start = from + prefix.reduce((size, node) => size + node.nodeSize, 0) + mappedOffset
  const replacement = Fragment.from([...prefix, ...middle, ...suffix])
  if (!parent.canReplace(firstIndex, endIndex, replacement)) return false
  tr.replaceWith(from, to, replacement)
  const end = $from.sameParent($to) ? start + $to.pos - $from.pos : start
  const backward = selection.anchor > selection.head
  tr.setSelection(TextSelection.create(tr.doc, backward ? end : start, backward ? start : end))
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return true
}

// An extracted segment keeps the ordinals its items had inside this list.
// This also distinguishes a real continuation from an independently restarted list.
function listSegment(list: PMNode, firstIndex: number, items: PMNode[]) {
  const attrs =
    list.type.name === 'orderedList'
      ? { ...list.attrs, start: list.attrs.start + firstIndex }
      : list.attrs
  return list.type.create(attrs, items)
}

// The list wrapper accounts for one structural step. Preserve any additional
// margin the old parent supplied, or consume the offset supplied by a new parent.
function rebaseItemOffsets(tr: Transaction, start: number, count: number, delta: number) {
  if (!delta) return
  let pos = start
  for (let i = 0; i < count; i++) {
    const item = tr.doc.nodeAt(pos)!
    const balance = item.attrs.itemIndent + delta
    const next = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, balance))
    if (item.attrs.itemIndent !== next) tr.setNodeAttribute(pos, 'itemIndent', next)
    // A paragraph may already have been indented when it became a list item.
    // Its first step is the marker gutter. Only the extra steps can be absorbed.
    const indent = item.firstChild!.attrs.indent
    if (balance < 0 && indent > 1) tr.setNodeAttribute(pos + 1, 'indent', Math.max(1, indent + balance))
    pos += item.nodeSize
  }
}

// Lift whole items and keep document order, even when the owner has further
// blocks after the nested list. A change of marker kind splits the outer list.
function liftNestedItems(tr: Transaction, depth: number) {
  const { selection, storedMarks } = tr
  const { $from, $to } = selection
  const innerList = $from.node(depth - 1)
  const owner = $from.node(depth - 2)
  const outerList = $from.node(depth - 3)

  const innerIndex = $from.index(depth - 1)
  const lastInnerIndex = $to.index(depth - 1)
  const listIndex = $from.index(depth - 2)
  const ownerIndex = $from.index(depth - 3)
  const innerItems = children(innerList)
  const ownerBlocks = children(owner)
  const earlierBlocks = ownerBlocks.slice(0, listIndex)
  if (innerIndex) earlierBlocks.push(innerList.copy(Fragment.from(innerItems.slice(0, innerIndex))))
  const leading = children(outerList).slice(0, ownerIndex)
  leading.push(owner.copy(Fragment.from(earlierBlocks)))
  const before = outerList.copy(Fragment.from(leading))

  const movedItems = innerItems.slice(innerIndex, lastInnerIndex + 1)
  const lastMoved = movedItems[movedItems.length - 1]
  const movedBlocks = children(lastMoved)
  if (lastInnerIndex + 1 < innerItems.length) {
    movedBlocks.push(innerList.copy(Fragment.from(innerItems.slice(lastInnerIndex + 1))))
  }
  movedBlocks.push(...ownerBlocks.slice(listIndex + 1))
  movedItems[movedItems.length - 1] = lastMoved.copy(Fragment.from(movedBlocks))
  const start = $from.before(depth - 3)
  let end = start + outerList.nodeSize
  const remaining = children(outerList).slice(ownerIndex + 1)
  const replacement: PMNode[] = []
  let movedStart = start + before.nodeSize - 1 // inside the existing outer list, after the owner
  if (outerList.type === innerList.type && (!innerList.attrs.listFormat || innerList.attrs.listFormat === outerList.attrs.listFormat)) {
    replacement.push(outerList.copy(Fragment.from([...leading, ...movedItems, ...remaining])))
  } else {
    // Close the first list and open a sibling of the promoted marker kind.
    movedStart += 2
    replacement.push(before)
    const moved = listSegment(innerList, innerIndex, movedItems)
    const following = $from.node(depth - 4).maybeChild($from.index(depth - 4) + 1)
    if (!remaining.length && following && consecutiveLists(moved, following)) {
      replacement.push(moved.copy(moved.content.append(following.content)))
      end += following.nodeSize
    } else {
      replacement.push(moved)
      if (remaining.length) replacement.push(listSegment(outerList, ownerIndex + 1, remaining))
    }
  }
  const offset = movedStart - $from.before(depth)
  tr.replaceWith(start, end, replacement)
  rebaseItemOffsets(tr, movedStart, movedItems.length, branchOffset(owner))
  tr.setSelection(
    TextSelection.create(tr.doc, selection.anchor + offset, selection.head + offset),
  )
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return tr
}

// Promote a proposed marker to its peer's list depth at the end of a branch.
// In the middle, a structural lift would reparent the original children and
// following rows. Keep the local indentation there until an explicit list move.
export function promoteSuggestedItem(tr: Transaction, peerListDepth: number) {
  let head = tr.selection.$from
  const firstDepth = head.depth
  while (head.depth - 2 > peerListDepth && head.depth >= 5) {
    const item = head.depth - 1
    const atEnd = (depth: number) => head.index(depth) === head.node(depth).childCount - 1
    if (head.node(item).childCount !== 1 || !isList(head.node(item - 3).type.name) ||
        !atEnd(item - 1) || !atEnd(item - 2)) break
    liftNestedItems(tr, item)
    head = tr.selection.$from
    if (head.depth >= item + 1) break
  }
  return head.depth < firstDepth
}

/** A new list of another kind can immediately follow its intended parent.
 * Nest the selected items under that parent's last item without changing kind. */
function sinkAcrossListKinds(editor: IndentTarget, depth: number, last: number): boolean {
  const { state, view } = editor
  const { $from } = state.selection
  const list = $from.node(depth - 1)
  const parent = $from.node(depth - 2)
  const index = $from.index(depth - 2)
  if (!index) return false
  const before = parent.child(index - 1)
  if (!isList(before.type.name) || before.type === list.type) return false

  const owner = before.lastChild!
  const ownerBlocks = children(owner)
  const source = children(list)
  const moved = source.slice(0, last + 1)
  const tail = owner.lastChild!
  const joinTail = consecutiveLists(tail, list)
  if (joinTail)
    ownerBlocks[ownerBlocks.length - 1] = tail.copy(tail.content.append(Fragment.from(moved)))
  else ownerBlocks.push(list.copy(Fragment.from(moved)))
  const priorItems = children(before)
  priorItems[priorItems.length - 1] = owner.copy(Fragment.from(ownerBlocks))

  const listPos = $from.before(depth - 1)
  let end = listPos + list.nodeSize
  const following = parent.maybeChild(index + 1)
  // Join only lists brought into contact by this move. An independently
  // restarted ordered list retains its own start value and boundary.
  if (moved.length === list.childCount && following && consecutiveLists(before, following)) {
    priorItems.push(...children(following))
    end += following.nodeSize
  }
  const replacement = [before.copy(Fragment.from(priorItems))]
  if (moved.length < list.childCount)
    replacement.push(listSegment(list, last + 1, source.slice(last + 1)))
  const tr = state.tr.replaceWith(listPos - before.nodeSize, end, replacement)
  // listPos - 2 sits immediately before the closing tokens of owner and list.
  const movedStart = listPos - 2 + (joinTail ? -1 : 1)
  rebaseItemOffsets(tr, movedStart, moved.length, -branchOffset(owner))
  const offset = movedStart - $from.before(depth)
  tr.setSelection(
    TextSelection.create(tr.doc, state.selection.anchor + offset, state.selection.head + offset),
  )
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

function changeHeads(
  editor: IndentTarget,
  depth: number,
  first: number,
  last: number,
  direction: 1 | -1,
) {
  const { state, view } = editor
  const { $from } = state.selection
  const parent = $from.node(depth - 1)
  const containingDepth = depthBefore($from, depth)
  const tr = state.tr
  for (let index = first; index <= last; index++) {
    const node = parent.child(index)
    const minimum = -Math.min(Number.MAX_SAFE_INTEGER, headBase(node, containingDepth))
    const previous = Number(node.attrs.lineIndent)
    const current = Math.max(minimum, previous)
    const next = Math.max(minimum, Math.min(Number.MAX_SAFE_INTEGER, current + direction))
    if (next !== current)
      tr.setNodeAttribute($from.posAtIndex(index, depth - 1), 'lineIndent', next)
  }
  if (!tr.docChanged) return false
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

// A real caret on an unmarked line can pick up the marker of its new level.
// Batch commands and the synthetic caret used to move a selected object keep their usual scope.
function indentPreviewTarget(editor: Editor, target: IndentTarget = editor): IndentTarget {
  const { state, view } = target
  const { selection } = state
  if (target !== editor || !(selection instanceof TextSelection) || !selection.empty || pickedLinePositions(state).length)
    return target
  const { $from } = selection
  if (!['paragraph', 'heading'].includes($from.parent.type.name) || itemDepthAt($from)) return target
  function dispatch(tr: Transaction) {
    view.dispatch(tr.docChanged ? recordSuggestedIndent(state, suggestAfterIndent(editor, tr)) : tr)
  }
  return { state, view: { dispatch } }
}

// A simple cell break stays inline until an indent command needs an
// independent block. Stage both changes so a refused move leaves no split.
function indentCellLines(editor: Editor, target: IndentTarget, direction: 1 | -1, move: (target: IndentTarget) => boolean,
  onLimit?: () => void): boolean | undefined {
  const { state, view } = target
  const { selection } = state
  if (selection instanceof CellSelection) return false
  if (!(selection instanceof TextSelection) || pickedLinePositions(state).length) return
  const cell = cellAround(selection.$from)
  if (!cell || cellAround(selection.$to)?.pos !== cell.pos) return
  const { breaks } = markerLineBreaks(state)
  const tr = state.tr
  splitMarkerLines(tr, breaks)
  const { $from, $to } = tr.selection
  const kind = $from.node(-2).type.name
  // A paragraph following the head of a list item is a continuation.
  // Adding the nested marker itself supplies one step of indentation.
  if (direction > 0 && $from.sameParent($to) && $from.index(-1) > 0 && isList(kind) &&
      !$from.parent.attrs.indent && ['paragraph', 'heading'].includes($from.parent.type.name)) {
    const before = tr.doc
    const checked = $from.node(-1).attrs.taskChecked == null ? undefined : false
    if (!changeListInTransaction(tr, kind, { checked })) return false
    if (indentExceedsLimit(before, tr.doc)) {
      onLimit?.()
      return false
    }
    if (kind === 'orderedList') updateFollowingNumbers(editor, tr, selectedLines(tr))
    view.dispatch(closeHistory(tr).scrollIntoView())
    return true
  }
  if (!breaks.length) return
  const split = EditorState.create({ doc: tr.doc, selection: tr.selection, storedMarks: tr.storedMarks })
  function dispatch(edit: Transaction) {
    for (const step of edit.steps) tr.step(step)
    tr.setSelection(edit.selection.getBookmark().resolve(tr.doc)).setStoredMarks(edit.storedMarks)
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  return move({ state: split, view: { dispatch } })
}

export function changeIndent(editor: Editor, direction: 1 | -1, includeDescendants = true, onLimit?: () => void,
  gesture?: OutlineGesture, staged?: IndentTarget): boolean {
  const folds = selectedFolds((staged ?? editor).state)
  const defaults = () => encodeListFormat(markerKey.getState(editor.state)?.defaults ?? STANDARD_LIST_FORMAT)
  const move = (target: IndentTarget, provisional = false) => {
    // A preview occupies one logical line. A temporary list wrapper can
    // contain the following blocks after Enter splits their original parent.
    const include = provisional || includeDescendants
    const indent = (current: IndentTarget) => indentOutline(current, direction, include,
      provisional ? { lineCount: 1 } : gesture, defaults, row => changeCurrentIndent(row, direction, include || !!folds), folds)
    let applied = false
    function dispatch(tr: Transaction) {
      if (direction > 0 && indentExceedsLimit(tr.before, tr.doc)) {
        onLimit?.()
        return
      }
      if (!provisional) updateNumbering(editor.state, tr, tr.before)
      if (folds) keepIndentedFolds(target.state, tr)
      target.view.dispatch(tr)
      applied = true
    }
    indent({ state: target.state, view: { dispatch } })
    return applied
  }
  // A closed row represents the whole section. Do not split cell lines,
  // create a provisional marker or exchange an object selection for a caret.
  if (folds) {
    if (!staged && direction > 0 && !foldHeadsFit(editor.view, folds)) return false
    return move(staged ?? editor)
  }
  // The drag source can be a different line from the live caret. Do not
  // commit a pending marker or create a suggestion during its preview.
  return (staged ? null : indentSuggestion(editor, target => move(target, true))) ??
    indentCellLines(editor, staged ?? editor, direction, move, onLimit) ??
    editObjectLine(staged ?? editor, target => move(indentPreviewTarget(editor, target)))
}

// After dismissing a marker, each key moves only this line, even when the
// empty continuation is still between a list item and its children.
export function outdentAfterDismissal(editor: Editor): boolean {
  const { state, view } = editor
  const dispatch = (tr: Transaction) => {
    tr.setMeta(outdentingSuggestion, true)
    suggestAfterIndent(editor, tr, false)
    view.dispatch(recordSuggestedIndent(state, closeHistory(tr)).scrollIntoView())
  }
  return indentOutline({ state, view: { dispatch } }, -1, true, { lineCount: 1 },
    () => encodeListFormat(markerKey.getState(state)?.defaults ?? STANDARD_LIST_FORMAT),
    target => changeCurrentIndent(target, -1, true))
}

function changeCurrentIndent(editor: IndentTarget, direction: 1 | -1, includeDescendants: boolean): boolean {
  const { state, view } = editor
  const { $from, $to } = state.selection
  const depth = itemDepthAt($from)
  if (depth) {
    const listDepth = depth - 1
    const list = $from.node(listDepth)
    if ($to.depth < depth || $to.node(listDepth) !== list) return false
    const first = $from.index(listDepth)
    const last = $to.index(listDepth)
    if (!includeDescendants) {
      // Keep each selected marker attached to its original list when this
      // selection owns a branch. Descendants and unmarked continuation
      // blocks keep their own hierarchy, order, numbering and position.
      for (let index = first; index <= last; index++) {
        const item = list.child(index)
        if (item.childCount > 1 || item.attrs.lineIndent) {
          return changeHeads(editor, depth, first, last, direction)
        }
      }
    }
    const nested = depth >= 4 && isList($from.node(depth - 3).type.name)
    if (direction > 0 && !first && sinkAcrossListKinds(editor, depth, last)) return true
    const tr = state.tr
    // At the beginning of a list there is no preceding item to own a sublist.
    // Store only this item's additional offset; the list and numbering stay intact.
    if ((direction > 0 && first === 0) || direction < 0) {
      rebaseItemOffsets(tr, $from.posAtIndex(first, listDepth), last - first + 1, direction)
      if (tr.docChanged) {
        if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
        view.dispatch(closeHistory(tr).scrollIntoView())
        return true
      }
    }
    if (direction < 0) {
      if (!nested) return false
      view.dispatch(closeHistory(liftNestedItems(tr, depth)).scrollIntoView())
      return true
    }
    return sinkListItem($from.node(depth).type)(state, (tr) => {
      const movedStart = tr.mapping.map($from.posAtIndex(first, listDepth))
      rebaseItemOffsets(tr, movedStart, last - first + 1, -branchOffset(list.child(first - 1)))
      // A previous promotion may have split off a differently indented
      // suffix to preserve its numbers. Rejoin it once the gap closes.
      if (list.type.name === 'orderedList' && last === list.childCount - 1) {
        const end = tr.selection.$from.after(listDepth)
        const { nodeBefore, nodeAfter } = tr.doc.resolve(end)
        if (consecutiveLists(nodeBefore, nodeAfter) && nodeBefore!.attrs.markerWidth === nodeAfter!.attrs.markerWidth)
          tr.join(end)
      }
      if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
      view.dispatch(closeHistory(tr))
    })
  }
  const tr = state.tr
  const group = unmarkedDepthAt($from)
  if (group && $from.sameParent($to)) {
    const node = $from.node(group)
    const inherited = depthBefore($from, group)
    if (direction < 0 && headBase(node, inherited) + node.attrs.lineIndent <= 0) return false
    if (!includeDescendants && !(node.attrs.markerGutter && node.childCount === 1)) {
      const index = $from.index(group - 1)
      return changeHeads(editor, group, index, index, direction)
    }
    const offset = itemOffset(node, inherited)
    if (direction > 0 || offset > 0) {
      const next = Math.min(Number.MAX_SAFE_INTEGER, offset + direction)
      if (next === offset) return false
      tr.setNodeAttribute($from.before(group), 'itemIndent', next)
      if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
      view.dispatch(closeHistory(tr).scrollIntoView())
      return true
    }
    if (direction < 0 && node.attrs.markerGutter &&
        (!hasChildGutter(node.attrs.markerGutter) || node.firstChild!.attrs.indent)) {
      const pos = $from.before(group)
      const head = node.firstChild!
      if (head.attrs.indent > 1) {
        tr.setNodeAttribute(pos + 1, 'indent', head.attrs.indent - 1)
      } else if (node.childCount === 1 && !node.attrs.lineIndent && !offset) {
        const plain = head.type.create({ ...head.attrs, indent: 0 }, head.content, head.marks)
        tr.replaceWith(pos, pos + node.nodeSize, plain)
        tr.setSelection(TextSelection.create(tr.doc, state.selection.anchor - 1, state.selection.head - 1))
      } else {
        tr.setNodeAttribute(pos, 'markerGutter', null)
        if (head.attrs.indent) tr.setNodeAttribute(pos + 1, 'indent', 0)
      }
      if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
      view.dispatch(closeHistory(tr).scrollIntoView())
      return true
    }
    // A continuation can still be inside its parent's list after the local
    // gutter is gone. Spend one inherited step without splitting its siblings.
    if (!node.firstChild!.attrs.indent) {
      if (inherited + offset <= 0) {
        const index = $from.index(group - 1)
        return changeHeads(editor, group, index, index, direction)
      }
      tr.setNodeAttribute($from.before(group), 'itemIndent', offset - 1)
      if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
      view.dispatch(closeHistory(tr).scrollIntoView())
      return true
    }
    // Older groups can carry a remaining indent on their first paragraph.
  }
  state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
    if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return true
    const indent = Math.max(0, Number(node.attrs.indent || 0) + direction)
    if (indent !== node.attrs.indent) tr.setNodeAttribute(pos, 'indent', indent)
    return false
  })
  if (!tr.docChanged && direction < 0 && !group && state.selection instanceof TextSelection &&
      $from.sameParent($to) && ($from.parent.type.name === 'paragraph' || $from.parent.type.name === 'heading') &&
      depthBefore($from, $from.depth) > 0) {
    const wrapper = state.schema.nodes.unmarkedItem.create({ itemIndent: -1 }, $from.parent)
    tr.replaceWith($from.before(), $from.after(), wrapper)
    tr.setSelection(TextSelection.create(tr.doc, state.selection.anchor + 1, state.selection.head + 1))
  }
  if (!tr.docChanged) return false
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

// The removed head and its children can have different margins. Promote the
// children in place, preserving the space originally supplied by their owner.
function remainingItemBlocks($from: ResolvedPos, depth: number): Fragment {
  const owner = $from.node(depth)
  const base = depthBefore($from, depth)
  const oldBase = base + branchOffset(owner, base)
  const marked = owner.type.name !== 'unmarkedItem'
  const newBase = marked ? depthBefore($from, depth - 1) : base
  const model = marked && $from.node(depth - 1).attrs.listFormat
  const tail = owner.content.cut(owner.firstChild!.nodeSize)
  if (!tail.size || (oldBase === newBase && !model)) return tail
  return Fragment.fromArray(tail.content.map(child =>
    relocate(model ? inheritListFormat(child, model) : child, oldBase, newBase, 0, true)))
}

function joinPreviousLine({ state, view }: IndentTarget): boolean {
  const { $from } = state.selection
  const group = unmarkedDepthAt($from)
  const depth = group || $from.depth
  const previous = Selection.findFrom(state.doc.resolve($from.before(depth)), -1)
  // At the top of the note a generic list command could lift the first
  // unmarked head, detaching its children although there is no line to join.
  if (!previous) return Boolean(group)
  // Crossing a table border moves the caret without folding text into another cell.
  if (cellAround($from)?.pos !== cellAround(previous.$from)?.pos) {
    view.dispatch(state.tr.setSelection(previous).scrollIntoView())
    return true
  }
  // At the start of a quotation Backspace already exits the quotation.
  for (let d = depth - 1; d > 0; d--) {
    if ($from.node(d).type.name === 'blockquote' && previous.from < $from.start(d)) return false
  }
  const content = $from.parent.content
  const tr = state.tr
  const destination = previous.$from.parent
  const canAppend = previous instanceof TextSelection &&
    destination.canReplace(destination.childCount, destination.childCount, content)
  // A video (or an incompatible textblock, such as code receiving an image)
  // is still the preceding line. Reach it without discarding either side.
  if ((content.size && !canAppend) || (group && isMediaHead($from.node(group), 1))) {
    view.dispatch(tr.setSelection(previous).scrollIntoView())
    return true
  }
  const parent = $from.node(depth - 1)
  const index = $from.index(depth - 1)
  const remainder = group ? remainingItemBlocks($from, group) : Fragment.empty
  if (!parent.canReplace(index, index + 1, remainder)) return false
  tr.replaceWith($from.before(depth), $from.after(depth), remainder)
  if (content.size) tr.insert(previous.from, content)
  tr.setSelection(previous.getBookmark().resolve(tr.doc))
  if (state.storedMarks && previous instanceof TextSelection) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

// Return the boundary just before the first surviving line below the removed head.
function removeLineBlock(tr: Transaction, $line: ResolvedPos, state: EditorState, keepOrdinals = false) {
  const group = unmarkedDepthAt($line)
  if ($line.depth >= 3 && $line.index(-1) === 0 && isList($line.node(-2).type.name)) {
    const list = $line.node(-2)
    const index = $line.index(-2)
    const tail = remainingItemBlocks($line, $line.depth - 1)
    const preserveNumbers = keepOrdinals && list.type.name === 'orderedList'
    let boundary = $line.before(-1)
    if (!tail.size && list.childCount > 1 && !preserveNumbers) {
      tr.delete($line.before(-1), $line.after(-1))
    } else {
      const items = list.content.content
      const prefix = index ? Fragment.from(listSegment(list, 0, items.slice(0, index))) : Fragment.empty
      const after = items.slice(index + 1)
      const suffix = after.length ? listSegment(list, index + Number(preserveNumbers), after) : null
      boundary = $line.before(-2) + prefix.size
      tr.replaceWith($line.before(-2), $line.after(-2), prefix.append(tail).append(Fragment.from(suffix)))
    }
    if (!preserveNumbers && list.type.name === 'orderedList') updateNumbering(state, tr, $line.doc, [$line.before()])
    return boundary
  }
  const depth = group || $line.depth
  tr.replaceWith($line.before(depth), $line.after(depth), group ? remainingItemBlocks($line, group) : Fragment.empty)
  return $line.before(depth)
}

function pullFollowingLine(editor: Editor, cursor: ResolvedPos, lower: ResolvedPos, lowerStartsBlank: boolean): boolean {
  const marked = listKindAt(lower)
  if (!marked && cursor.parent.type.name !== 'heading' && lower.parent.type.name !== 'heading') return false
  // A trailing Shift+Enter or literal newline leaves an empty editing line
  // even when this paragraph also contains earlier text.
  const before = cursor.nodeBefore
  const text = before?.text ?? ''
  const breakSize = before?.type.name === 'hardBreak' ? before.nodeSize : /(?:\r\n|[\r\n])$/.exec(text)?.[0].length ?? 0

  const { state, view } = editor
  const tr = state.tr
  const suggestion = pending.getState(state)
  if (!marked || (before && !breakSize)) {
    if (lowerStartsBlank) return false
    // As for Backspace at the margin, append only inline content. A generic
    // join may keep the lower heading as a second block in the upper item.
    // Removing its former wrapper separately keeps children at their columns.
    removeLineBlock(tr, lower, state)
    tr.insert(cursor.pos, lower.parent.content)
    tr.setSelection(TextSelection.create(tr.doc, cursor.pos))
  } else {
    const textLevel = suggestion ? suggestion.level + 1 : lineDepth(state.doc.resolve(cursor.before()), cursor.parent)
    const level = Math.max(0, textLevel - 1)
    const defaults = getListFormat(editor, state.doc.resolve(0))
    const byLevel = listMarkersByLevel(state)
    const marker = effectiveMarker(lower.node(-2), lower.node(-1), styleLevelAt(lower, byLevel), listFormatAt(lower, defaults))
    let head: ResolvedPos
    if (breakSize) {
      tr.delete(cursor.pos - breakSize, cursor.pos)
      head = tr.doc.resolve(tr.mapping.map(lower.pos))
    } else {
      const boundary = removeLineBlock(tr, cursor, state, true)
      head = Selection.findFrom(tr.doc.resolve(boundary), 1, true)!.$from
    }
    const item = head.node(-1)
    const offset = level - headBase(item, depthBefore(head, head.depth - 1))
    if (markerLevel(head) !== level) tr.setNodeAttribute(head.before(-1), 'lineIndent', offset)
    const newMarker = effectiveMarker(head.node(-2), item, byLevel ? level : 0, listFormatAt(head, defaults))
    if (marker && marker.style !== newMarker?.style) tr.setNodeAttribute(head.before(-1), 'markerStyle', marker.style)
    tr.setSelection(TextSelection.create(tr.doc, head.pos))
    const sequence = marker?.kind === 'number'
      ? numberSequenceAtLevel(tr.selection.$from, level, defaults, byLevel)
      : undefined
    if (sequence && sequence.style === marker?.style) {
      setTypedOrdinal(tr, sequence.next)
      continueNumberingAfterInsertion(editor, tr, tr.selection.$from.before())
    }
  }
  tr.setStoredMarks(state.storedMarks).setMeta(pending, null)
  if (suggestion || outdentingSuggestion.getState(state)) recordSuggestedIndent(state, tr)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

// A native text deletion can leave empty list heads. Build the same edit
// for cut, Delete and Backspace, without dispatching before clipboard copy.
export function selectedLineDeletion(editor: Editor): Transaction | undefined {
  const { state } = editor
  return selectedListLineDeletion(editor) ??
    (revealedFoldSelections.has(state.selection) ? deleteFoldBlocks(state.tr) : undefined)
}

// Build the edit against the complete ranges without changing the visible
// selection. The clipboard and the undo bookmark both need the original.
export function foldedCut(editor: Editor): Transaction | null | undefined {
  const { state } = editor
  const target = protectedSelection(state)
  if (!target) return
  const { selection } = target
  const tr = closeHistory(state.tr)
  if (selection instanceof AllSelection) return tr.deleteSelection().scrollIntoView()
  if (pickedLinePositions({ selection }).length) return null
  // Work backwards so removing a later section does not shift an earlier one.
  const spans = selection instanceof DisjointTextSelection ? selection.spans.toReversed() : [null]
  for (const span of spans) {
    const range = span ? textSelectionForSpan(tr.doc, span) : selection
    tr.setSelection(range)
    const start = tr.steps.length
    if (!selectedListLineDeletion(editor, tr) && !deleteFoldBlocks(tr)) tr.deleteSelection()
    if (tr.steps.length === start) return null
  }
  return tr.scrollIntoView()
}

function selectedListLineDeletion(editor: Editor, cut?: Transaction): Transaction | undefined {
  const { state } = editor
  const { selection } = cut ?? state
  if (!(selection instanceof TextSelection) || pickedLinePositions({ selection }).length) return
  const { $from, $to } = selection
  if (($from.sameParent($to) && !(cut && pickedLinePositions(state).length)) ||
      [$from, $to].some(pos => pos.parentOffset > 0 && pos.parentOffset < pos.parent.content.size)) return
  const depth = outlineScope($from)
  if (outlineScope($to) !== depth || $to.start(depth) !== $from.start(depth)) return
  const outline = outlineAt(selection, undefined, 'move', { depth, lastMarker: selection.to })
  if (!outline) return
  const { lines, a, b } = outline
  // A range can start at the end of the preceding line or stop just before
  // the next. outlineAt already excludes a nonempty final line at offset zero.
  const start = a + Number($from.parentOffset > 0)
  const last = b - Number(!$to.parent.content.size)
  const selected = lines.slice(start, last + 1)
  if (!cut && !revealedFoldSelections.has(selection) && !selected.some(line => line.list)) return
  if (selected.some(line => line.headCount > 1 || line.quotes.length ||
    !['paragraph', 'heading'].includes((line.headCount ? line.node.firstChild! : line.node).type.name))) return

  // At the first text offset the user may have left the number, the
  // checkbox or the indent outside the selection. Keep that row in place.
  const parts = start === a ? selectedMarkerParts(selection, $from.before()) : undefined
  const kind = listKindAt($from)
  const keepMarker = parts && !parts.marker && (kind === 'orderedList' ||
    (kind === 'bulletList' && (!parts.task || !taskReplacesMarker(editor.view.dom, true))))
  const keepTask = parts && !parts.task && (kind === 'taskList' || lines[a].node.attrs.taskChecked != null)
  const keepPrefix = keepMarker || keepTask || parts?.indent === false
  const first = start + Number(keepPrefix)
  if (first > last) return

  const roots: OutlineRow[] = []
  for (const line of lines) {
    if (line.order >= first && line.order <= last) continue
    let owner = line.owner
    while (owner && owner.order >= first && owner.order <= last) owner = owner.owner
    line.parent = owner
    if (owner) owner.children.push(line)
    else roots.push(line)
  }
  const tr = cut ?? state.tr
  const before = tr.doc
  const step = tr.steps.length
  const defaults = getListFormat(editor, before.resolve(0))
  const end = $to.posAtIndex(outline.end, depth)
  if (!roots.length && !outline.first && outline.end === outline.container.childCount) {
    // Even an empty note (or table cell) needs a text insertion point.
    tr.replaceWith(outline.start, end, state.schema.nodes.paragraph.create())
  } else if (!replaceOutline(tr, outline, roots, encodeListFormat(defaults))) return
  if (keepPrefix) {
    const pos = absolutePosition(lines[a], outline.start) + (lines[a].headCount ? 2 : 1)
    tr.delete(pos, tr.doc.resolve(pos).end())
    tr.setSelection(TextSelection.create(tr.doc, pos))
    if (parts?.task) tr.setNodeAttribute(tr.selection.$from.before(-1), 'taskChecked', null)
  } else {
    const following = lines[last + 1]
    const next = following ? absolutePosition(following, outline.start) : tr.mapping.slice(step).map(end)
    const forward = first === a && (following || outline.end < outline.container.childCount)
    tr.setSelection(Selection.near(tr.doc.resolve(next), forward ? 1 : -1))
  }
  const removed = lines.slice(first, last + 1)
  updateNumbering(state, tr, before, removed.filter(line => line.list).map(line => line.pos + 1))
  if (keepTask && parts?.marker && kind && !toggleSingleMarker(state, tr, kind)) return
  return closeHistory(tr).scrollIntoView()
}

function deleteAtLineEnd(editor: Editor): boolean {
  const { state, view } = editor
  const cursor = state.selection instanceof TextSelection && state.selection.$cursor
  if (!cursor || pickedLinePositions(state).length || !['paragraph', 'heading'].includes(cursor.parent.type.name)) return false
  const tr = state.tr
  if (cursor.parentOffset < cursor.parent.content.size) {
    const next = cursor.nodeAfter
    if (next?.type.name !== 'hardBreak' && !/^[\r\n]/.test(next?.text ?? '')) return false
    const breaks = inlineLineBreaks(cursor.parent)
    for (const br of breaks) {
      if (br.offset < cursor.parentOffset) continue
      if (br.offset !== cursor.parentOffset) return false
      const end = breaks.next().value?.offset ?? cursor.parent.content.size
      if (cursor.parent.textBetween(br.offset + br.width, end, '', '\ufffc').trim()) return false
      tr.delete(cursor.pos, cursor.start() + end)
      break
    }
  } else {
    const scope = outlineScope(cursor)
    let depth = cursor.depth
    while (depth > scope && cursor.indexAfter(depth - 1) === cursor.node(depth - 1).childCount) depth--
    // Holding Delete on the last empty paragraph must not clear its own indent.
    if (depth === scope) return !scope && !cursor.parent.content.size && !listKindAt(cursor)
    let pos = cursor.after(depth)
    let block = state.doc.nodeAt(pos)!
    while (isList(block.type.name) || ['listItem', 'taskItem', 'unmarkedItem'].includes(block.type.name)) {
      block = block.firstChild!
      pos++
    }
    if (!['paragraph', 'heading'].includes(block.type.name)) return false
    const line = state.doc.resolve(pos + 1)
    const br = inlineLineBreaks(line.parent).next().value
    const startsBlank = !line.parent.textBetween(0, br?.offset ?? line.parent.content.size, '', '\ufffc').trim()
    if (pullFollowingLine(editor, cursor, line, startsBlank)) return true
    if (!startsBlank || (line.index(-1) === 0 && isMovableHead(line.node(-1), 1))) return false
    if (br) tr.delete(line.pos, line.pos + br.offset + br.width)
    else removeLineBlock(tr, line, state)
  }
  if (!tr.docChanged) return false
  // A list split can replace the wrapper containing the cursor. All edits are
  // after its text, so its original absolute position still points to that text.
  tr.setSelection(TextSelection.create(tr.doc, cursor.pos)).setStoredMarks(state.storedMarks).setMeta(pending, null)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

interface MovableLine {
  node: PMNode
  list: PMNode | null
  block: number
  index: number
  pos: number
  newPos: number
}

/** A top-level block and a list item each occupy one row among their logical
 * siblings. The item's continuation blocks and sublists travel inside it. */
function siblingLines($from: ResolvedPos, depth: number, first: number, end: number) {
  const rows: MovableLine[] = []
  let pos = $from.posAtIndex(first, depth)
  for (let block = first; block < end; block++) {
    const node = $from.node(depth).child(block)
    if (isList(node.type.name)) {
      node.forEach((item, offset, index) => {
        rows.push({ node: item, list: node, block, index, pos: pos + offset + 1, newPos: 0 })
      })
    } else rows.push({ node, list: null, block, index: 0, pos, newPos: 0 })
    pos += node.nodeSize
  }
  return rows
}

function movedBlocks(rows: MovableLine[], start: number, keepList?: PMNode): Fragment {
  const blocks: PMNode[] = []
  let pos = start
  for (let i = 0; i < rows.length;) {
    const first = rows[i]
    if (!first.list) {
      first.newPos = pos
      blocks.push(first.node)
      pos += first.node.nodeSize
      i++
      continue
    }
    let end = i + 1
    let firstIndex = first.index
    while (end < rows.length && rows[end].block === first.block) {
      firstIndex = Math.min(firstIndex, rows[end].index)
      end++
    }
    const run = listSegment(first.list, firstIndex, rows.slice(i, end).map(row => row.node))
    const left = blocks.at(-1)
    const last = rows[i - 1]
    // Join only a newly exposed boundary. Adjacent independent lists elsewhere
    // keep their starts and separately configured marker widths and models.
    if (left && last.list && last.pos + last.node.nodeSize + 2 !== first.pos &&
      first.list !== keepList && last.list !== keepList && consecutiveLists(left, run) &&
      left.attrs.markerWidth === run.attrs.markerWidth) {
      blocks[blocks.length - 1] = left.copy(left.content.append(run.content))
      pos--
    } else {
      blocks.push(run)
      pos++
    }
    for (; i < end; i++) {
      rows[i].newPos = pos
      pos += rows[i].node.nodeSize
    }
    pos++
  }
  return Fragment.fromArray(blocks)
}

function swapSiblingLines(tr: Transaction, direction: -1 | 1): boolean {
  const selection = tr.selection
  if (!(selection instanceof TextSelection || selection instanceof NodeSelection)) return false
  const { $from, $to } = selection
  const blockSelection = selection instanceof NodeSelection && selection.node.isBlock
  let depth = $from.depth - Number(!blockSelection)
  if (depth < 0) return false
  const owner = $from.node(depth)
  if (['listItem', 'taskItem', 'unmarkedItem'].includes(owner.type.name)) {
    const index = $from.index(depth)
    if (index === 0 || isMovableHead(owner, index)) depth -= owner.type.name === 'unmarkedItem' ? 1 : 2
  } else if (isList(owner.type.name)) {
    depth--
  }
  if (depth < 0 || $to.depth < depth || $from.node(depth) !== $to.node(depth)) return false
  const parent = $from.node(depth)
  // Include the blocks on each side of a swap so split list segments can
  // rejoin when the separating paragraph moves back across their boundary.
  const startBlock = Math.max(0, $from.index(depth) - 2)
  const endBlock = Math.min(parent.childCount, $to.index(depth) + 3)
  const rows = siblingLines($from, depth, startBlock, endBlock)
  const first = rows.findIndex(row => row.pos + row.node.nodeSize > selection.from)
  const last = rows.findLastIndex(row => row.pos <= selection.to - Number(blockSelection))
  const neighbor = direction < 0 ? first - 1 : last + 1
  if (first < 0 || last < first || neighbor < 0 || neighbor >= rows.length) return false
  if (rows[Math.min(first, neighbor)].block === 0 &&
    ['listItem', 'taskItem', 'unmarkedItem'].includes(parent.type.name)) return false

  const firstLine = rows[first], lastLine = rows[last]
  const [adjacent] = rows.splice(neighbor, 1)
  rows.splice(direction < 0 ? last : first, 0, adjacent)
  const start = $from.posAtIndex(startBlock, depth)
  const keepList = blockSelection && isList(selection.node.type.name) ? selection.node : undefined
  const replacement = movedBlocks(rows, start, keepList)
  // Only replace changed blocks. Selections and decorations in the neighboring
  // lists inspected for a possible join keep their normal transaction mappings.
  let begin = startBlock, end = endBlock
  while (begin < end && begin - startBlock < replacement.childCount &&
    parent.child(begin).eq(replacement.child(begin - startBlock))) begin++
  let lastBlock = replacement.childCount
  while (end > begin && lastBlock > begin - startBlock && parent.child(end - 1).eq(replacement.child(lastBlock - 1))) {
    end--
    lastBlock--
  }
  const part = Fragment.fromArray(replacement.content.slice(begin - startBlock, lastBlock))
  if (!parent.canReplace(begin, end, part)) return false
  tr.replaceWith($from.posAtIndex(begin, depth), $from.posAtIndex(end, depth), part)
  const from = selection.from + firstLine.newPos - firstLine.pos
  const to = selection.to + lastLine.newPos - lastLine.pos
  const forward = selection.anchor <= selection.head
  tr.setSelection(selection instanceof NodeSelection ? NodeSelection.create(tr.doc, from)
    : TextSelection.create(tr.doc, forward ? from : to, forward ? to : from))
  return true
}

// Portable Markdown has no outline gestures, folds or note numbering rules.
// Only exchange siblings. A list item travels with its nested content, and
// neither the first nor the last item can escape its list.
export function moveMarkdownBlocks(tr: Transaction, direction: -1 | 1): boolean {
  const { selection } = tr
  if (!(selection instanceof TextSelection)) return false
  const { $from, $to } = selection
  const endAtNext = !selection.empty && !$to.parentOffset && !$from.sameParent($to)
  const end = endAtNext ? Selection.findFrom(tr.doc.resolve($to.before()), -1, true)?.$head : $to
  if (!end || end.pos < $from.pos) return false
  let depth = $from.depth - 1
  if (depth < 0) return false
  if (depth && isList($from.node(depth - 1).type.name)) depth--
  if (end.depth <= depth || $from.start(depth) !== end.start(depth)) return false
  const parent = $from.node(depth)
  if (depth && !isList(parent.type.name) && parent.type.name !== 'blockquote') return false
  // A range ending partway into a different container must not silently
  // take an entire table or list along with a paragraph.
  if (!isList(parent.type.name) && end.depth !== depth + 1) return false
  const first = $from.index(depth), last = end.index(depth)
  const from = first - Number(direction < 0)
  const to = last + 1 + Number(direction > 0)
  if (from < 0 || to > parent.childCount) return false
  const rows = parent.content.content.slice(from, to)
  if (rows.some(row => row.type.name === 'rawMarkdown')) return false
  const neighbor = direction < 0 ? rows.shift()! : rows.pop()!
  if (direction < 0) rows.push(neighbor)
  else rows.unshift(neighbor)
  // Moving the paragraph between two lists or two quotes can turn them
  // into one block when the Markdown is next read.
  const joins = (left: PMNode | null, right: PMNode | null) =>
    left && right && left.type === right.type && (isList(left.type.name) || left.type.name === 'blockquote')
  if (joins(parent.maybeChild(from - 1), rows[0]) || joins(rows.at(-1)!, parent.maybeChild(to))) return false
  const replacement = Fragment.fromArray(rows)
  if (!parent.canReplace(from, to, replacement)) return false
  tr.replaceWith($from.posAtIndex(from, depth), $from.posAtIndex(to, depth), replacement)
  const offset = direction * neighbor.nodeSize
  const start = $from.pos + offset
  let finish = end.pos + offset
  if (endAtNext && last + direction + 1 < parent.childCount) {
    const after = $from.posAtIndex(last + 1, depth) + offset
    finish = Selection.findFrom(tr.doc.resolve(after), 1, true)?.from ?? finish
  }
  const forward = selection.anchor <= selection.head
  tr.setSelection(TextSelection.create(tr.doc, forward ? start : finish, forward ? finish : start))
  return true
}

export function moveLine(editor: Editor, direction: -1 | 1, gesture?: OutlineGesture, target: IndentTarget = editor): boolean {
  const { state, view } = target
  if (hasPickedMarkers(state)) return false
  const tr = state.tr
  const cells = state.selection instanceof CellSelection ? state.selection : null
  if (cells && !wholeTableSelected(state)) return false
  const table = cells && currentTable(state)
  if (table) tr.setSelection(NodeSelection.create(tr.doc, table.pos))
  const crossed = moveAcrossOutline(state, tr, direction,
    () => encodeListFormat(markerKey.getState(editor.state)?.defaults ?? STANDARD_LIST_FORMAT), gesture)
  if (!(crossed ?? swapSiblingLines(tr, direction))) return false
  if (cells && table) {
    const offset = tr.selection.from - table.pos
    tr.setSelection(CellSelection.create(tr.doc, cells.$anchorCell.pos + offset, cells.$headCell.pos + offset))
  }
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

// Heading sizes relative to the page font in app.css (including Chromium's
// h4–h6). Only the leading block determines the typography of its marker.
const headingSizes = [1, 2.25, 1.42, 1.22, 1, .83, .67]
function markerHeading(item: PMNode): number {
  return item.firstChild?.type.name === 'heading' ? item.firstChild.attrs.level : 0
}

function markerWidth(list: PMNode, item: PMNode, label: string, pageFont = 'Inter') {
  const level = markerHeading(item)
  const font = level && list.type.name === 'orderedList' ? '620 100px ' + pageFont + ', Inter, sans-serif' : undefined
  // Canvas uses proportional digits. Reserve the full tabular advance for
  // narrow digits too, especially for large chapter numbers such as 111.
  const text = font || item.attrs.numberPrefix ? label.replace(/[0-9]/g, '0') : label
  return Number((measureMarker(text, font) * headingSizes[level]).toFixed(3))
}

// Only align an object that occupies the line on its own. DOM selectors
// alone cannot distinguish an image from an image next to a text node.
function singleInlineObject(head: PMNode) {
  return head.childCount === 1 && (head.firstChild!.type.name === 'image' || head.firstChild!.type.name === 'inlineMath')
}

const markerWidths = new Map<string, number>()
function measureMarker(label: string, font = '600 100px "Folio Bullets", Inter, sans-serif') {
  const key = font + '\n' + label
  const cached = markerWidths.get(key)
  if (cached !== undefined) return cached
  const context = typeof OffscreenCanvas === 'function'
    ? markerMeasureContext ??= new OffscreenCanvas(1, 1).getContext('2d')
    : null
  if (context) context.font = font
  const width = context ? Math.ceil(context.measureText(label).width + 4) / 100 : label.length * 0.62
  if (markerWidths.size >= 4096) markerWidths.clear()
  markerWidths.set(key, width)
  return width
}
let markerMeasureContext: OffscreenCanvasRenderingContext2D | null = null

type GutterColumn = { level: number; width: string }

type CellIndent = {
  base: number
  levels: number
  markerEm: number
  align: string | null
  list?: { align?: string }
}

// Resolve visual columns lazily. A rowspan can put the first child of a
// row in any column. The same width variables follow a live divider drag.
const cellColumns = new WeakMap<PMNode, Map<number, number>>()
function cellIndentStyle($cell: ResolvedPos, indent: CellIndent) {
  const table = $cell.node(-1)
  let columns = cellColumns.get(table)
  if (!columns) {
    columns = new Map()
    const { width, map } = TableMap.get(table)
    for (const [slot, pos] of map.entries()) {
      if (!columns.has(pos)) columns.set(pos, slot % width)
    }
    cellColumns.set(table, columns)
  }
  const first = columns.get($cell.pos - $cell.start(-1))!
  const widths = Array.from({ length: $cell.nodeAfter!.attrs.colspan },
    (_, i) => 'var(--folio-column-' + (first + i) + ', var(--folio-auto-width))')
  return '--cell-width: calc(' + widths.join(' + ') + '); --cell-levels: ' + indent.levels +
    '; --cell-marker-width: ' + indent.markerEm + 'em'
}

function gutterWidth(em: number, gapCm: number) {
  return 'max(var(--folio-line-step), calc(' + em + ' * var(--page-size, 1em) + ' + gapCm + 'cm))'
}

// A structural step can be wider than 4ch. Subtract its extra width only
// when the line actually crosses that column on the way toward the margin.
function crossedGutterWidth(columns: readonly GutterColumn[], from: number, to: number) {
  const extra = columns.filter(({ level }) => to < level && level <= from)
    .map(({ width }) => width + ' - var(--folio-line-step)')
  return extra.length ? 'calc(' + extra.join(' + ') + ')' : '0px'
}

export function listDecorations(doc: PMNode, defaults: ListFormat, editorId = 'measure', byLevel = true, pageFont?: string) {
  const result: Decoration[] = []
  function visit(node: PMNode, start: number, depth: number, inherited: ListFormat, columns: readonly GutterColumn[],
    parentLineIndent = 0, parentOverhang = '0px', cell?: CellIndent) {
    let widestEm = Number(node.attrs.markerWidth ?? 0)
    const measuredList = isList(node.type.name)
    const columnName = '--folio-gutter-' + depth
    if (measuredList) columns = [...columns, { level: depth, width: 'var(' + columnName + ')' }]
    node.forEach((child, offset, index) => {
      const pos = start + offset
      if (index === 0 && isMediaHead(node, 1)) {
        result.push(Decoration.node(pos, pos + child.nodeSize, { 'data-media-head': '' }))
      }
      const indent = itemOffset(child, depth)
      const childBase = depth + indent
      let childColumns = indent < 0 ? columns.filter(column => column.level <= childBase) : columns
      const space = decodeHeadMarkerSpace(child.attrs.headMarkerSpace)
      if (space && space.level === Math.max(0, headBase(child, depth) + child.attrs.lineIndent))
        result.push(Decoration.node(pos + 1, pos + 1 + child.firstChild!.nodeSize, {
          'data-saved-head-space': '',
          style: '--folio-head-marker-space: calc(' + space.widthEm + ' * var(--page-size, 1em) + ' + space.gapCm + 'cm)',
        }))
      const gutter = decodeMarkerGutter(child.attrs.markerGutter)
      let continuationSpace: string | undefined
      if (gutter) {
        const width = gutterWidth(gutter.widthEm, gutter.gapCm)
        const extra = Math.max(0, child.firstChild!.attrs.indent - 1)
        childColumns = [...childColumns, { level: Math.min(depth, childBase) + 1, width }]
        if (hasChildGutter(child.attrs.markerGutter)) {
          continuationSpace = 'calc(' + width + ' + ' + extra + ' * var(--folio-line-step))'
        } else {
          result.push(Decoration.node(pos, pos + child.nodeSize, {
            style: '--folio-saved-gutter: ' + width + '; --folio-item-indent: ' + extra,
          }))
        }
      }
      if (index > 0 && (parentLineIndent || parentOverhang !== '0px') && !child.isInline && !isMediaHead(node, index)) {
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            'data-line-continuation': '',
            style: '--folio-parent-line-indent: ' + parentLineIndent + '; --folio-parent-overhang: ' + parentOverhang,
          }),
        )
      }
      if (child.isTextblock || child.isLeaf) {
        if (cell && (depth > cell.base || child.attrs.indent || node.attrs.lineIndent))
          cell.levels = Math.max(cell.levels, lineDepth(doc.resolve(pos), child) - cell.base)
        // Local alignment uses the paragraph attributes already saved by the
        // codec. Move the whole list and keep its internal text column fixed.
        if (cell?.list && child.attrs.textAlign && child.attrs.textAlign !== 'justify') {
          cell.list.align ??= child.attrs.textAlign
          result.push(Decoration.node(pos, pos + child.nodeSize, { class: 'cell-list-text' }))
        }
        return
      }
      const list = isList(child.type.name)
      const format = (list && decodeListFormat(child.attrs.listFormat)) || inherited
      if (list) {
        const last = Number(child.attrs.start ?? 1) + child.childCount - 1
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            'data-marker-cycle': String(byLevel ? depth % format.bullets.length : 0),
            style: '--folio-marker-digits: ' + String(last).length + 'ch',
          }),
        )
      }
      const local = branchOffset(child, depth)
      // The task node view rewrites schema-provided style attributes when its
      // text or checkbox changes. Keep all item layout variables together in
      // view decorations, which are independent of the serialized HTML.
      if (child.attrs.itemIndent) {
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            style: '--folio-item-offset: ' + indent
              + (indent < 0 ? '; --folio-branch-overhang: ' + crossedGutterWidth(columns, depth, childBase) : ''),
          }),
        )
      }
      const raw = Number(child.attrs.lineIndent ?? 0)
      const base = raw ? headBase(child, depth) : 0
      const lineIndent = Math.max(-base, raw)
      const overhang = child.type.name === 'unmarkedItem' && lineIndent < 0
        ? crossedGutterWidth(continuationSpace ? columns : childColumns, base, base + lineIndent) : '0px'
      if (raw) {
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            style: '--folio-line-indent: ' + lineIndent + '; --folio-overhang: ' + overhang,
          }),
        )
      }
      if (node.type.name === 'bulletList' && (local || lineIndent)) {
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            'data-item-marker-cycle': String(byLevel ? (depth - 1 + local + lineIndent) % inherited.bullets.length : 0),
          }),
        )
      }
      if (measuredList) {
        const heading = markerHeading(child)
        if (heading) result.push(Decoration.node(pos, pos + child.nodeSize, {
          'data-marker-heading': String(heading),
          style: '--folio-marker-size: ' + headingSizes[heading] + 'em',
        }))
        if (singleInlineObject(child.firstChild!)) result.push(Decoration.node(pos + 1, pos + 1 + child.firstChild!.nodeSize, {
          'data-marker-object': '',
        }))
        if (typeof child.attrs.taskChecked === 'boolean')
          result.push(...listTaskCheckbox(pos, child, editorId), taskMarkerGap(pos + child.nodeSize - 1, toggleSingleMarker))
        const level = byLevel ? Math.max(0, depth - 1 + local + lineIndent) : 0
        const label = markerLabel(node, index, level, inherited)
        const width = markerWidth(node, child, label, pageFont)
        // For long labels put the full marker above the item. A large start
        // spelled out in words should never consume the entire writing area.
        const long = width > MAX_INLINE_MARKER_EM
        if (!long) widestEm = Math.max(widestEm, width)
        if (node.type.name !== 'taskList') {
          result.push(Decoration.node(pos, pos + child.nodeSize, {
            'data-list-marker': label,
            ...(long && { 'data-long-list-marker': '' }),
          }))
        }
      }
      if (isList(node.type.name) && child.firstChild?.attrs.indent > 0) {
        result.push(
          Decoration.node(pos, pos + child.nodeSize, {
            'data-indented-marker': '',
            style: '--folio-item-indent: ' + Math.max(0, child.firstChild!.attrs.indent - 1),
          }),
        )
      }
      const role = child.type.spec.tableRole
      const inner: CellIndent | undefined = role === 'cell' || role === 'header_cell'
        ? { base: depth, levels: 0, markerEm: 0, align: child.attrs.align } : cell
      const outerList: CellIndent['list'] = cell && list && !cell.list ? {} : undefined
      if (cell && outerList) cell.list = outerList
      const continuation = continuationSpace ? 'calc(' + continuationSpace + ' + ' + overhang + ')' : overhang
      visit(child, pos + 1, depth + Number(list) + local, format, childColumns, lineIndent, continuation, inner)
      if (cell && outerList) {
        result.push(Decoration.node(pos, pos + child.nodeSize, {
          'data-cell-list-align': outerList.align ?? cell.align ?? 'left',
        }))
        cell.list = undefined
      }
      if (inner && inner !== cell && inner.levels) {
        result.push(Decoration.node(pos, pos + child.nodeSize, {
          'data-cell-indent': '', style: cellIndentStyle(doc.resolve(pos), inner),
        }))
      }
    })
    if (measuredList) {
      if (cell) cell.markerEm = Math.max(cell.markerEm, widestEm)
      const gap = cell ? 'min(' + inherited.gapCm + 'cm, var(--cell-gap-limit))' : inherited.gapCm + 'cm'
      result.push(Decoration.node(start - 1, start + node.nodeSize - 1, {
        'data-marker-align': inherited.align,
        style: '--folio-marker-width: ' + widestEm + 'em; --folio-marker-gap: ' + gap
          + '; --folio-marker-align: ' + inherited.align + '; ' + columnName + ': ' + gutterWidth(widestEm, inherited.gapCm),
      }))
    }
  }
  visit(doc, 0, 0, defaults, [])
  return DecorationSet.create(doc, result)
}

interface MarkerState {
  defaults: ListFormat
  pageFont?: string
  decorations: DecorationSet
  autoRenumberFollowing?: () => boolean
  listMarkersByLevel?: () => boolean
}
const markerKey = new PluginKey<MarkerState>('folioListMarkers')

export function autoRenumberFollowing(state: EditorState): boolean {
  return markerKey.getState(state)?.autoRenumberFollowing?.() ?? true
}

export function listMarkersByLevel(state: EditorState): boolean {
  return markerKey.getState(state)?.listMarkersByLevel?.() ?? true
}

export const ListEditing = Extension.create<{
  leadingSpacePreferences?: () => LeadingSpacePreferences | undefined
  listFormat?: () => ListFormat
  pageFont?: () => string
  includeListDescendants?: () => boolean
  autoRenumberFollowing?: () => boolean
  listMarkersByLevel?: () => boolean
}>({
  name: 'folioListEditing',
  priority: 1100,
  addExtensions: () => [UnmarkedItem, PendingList],
  addGlobalAttributes() {
    return [
      {
        types: ['listItem'],
        attributes: {
          numberPrefix: {
            default: null,
            keepOnSplit: false,
            validate: value => {
              if (value !== null && !isNumberPrefix(value)) throw RangeError(t('Representação fora do subconjunto editável.'))
            },
            parseHTML: numberPrefixFromHTML,
            renderHTML: ({ numberPrefix }) => isNumberPrefix(numberPrefix) ? { 'data-number-prefix': numberPrefix } : {},
          },
          markerStyle: {
            default: null,
            keepOnSplit: true,
            parseHTML: markerStyleFromHTML,
            renderHTML: ({ markerStyle }) => isNumberStyle(markerStyle) || isBulletStyle(markerStyle)
              ? { 'data-marker-style': markerStyle } : {},
          },
        },
      },
      {
        types: ['orderedList', 'bulletList'],
        attributes: {
          markerWidth: {
            default: null,
            validate: value => {
              if (value !== null && !validMarkerWidth(value)) throw RangeError(t('Largura da coluna do marcador inválida.'))
            },
            parseHTML: el => parseMarkerWidth(el.getAttribute('data-marker-width')),
            renderHTML: ({ markerWidth }) => validMarkerWidth(markerWidth) ? { 'data-marker-width': String(markerWidth) } : {},
          },
          listFormat: {
            default: null,
            parseHTML: (el) => {
              const value = el.getAttribute('data-list-format')
              return decodeListFormat(value) ? value : null
            },
            renderHTML: ({ listFormat }) => listFormat ? { 'data-list-format': listFormat } : {},
          },
        },
      },
      {
        types: ['listItem', 'taskItem', 'unmarkedItem'],
        attributes: {
          lineIndent: {
            default: 0,
            keepOnSplit: true,
            parseHTML: (el) => {
              const raw = el.getAttribute('data-line-indent') ?? ''
              return validIntegerAttribute(raw, true) ? Number(raw) : 0
            },
            renderHTML: ({ lineIndent }) =>
              lineIndent ? { 'data-line-indent': String(lineIndent) } : {},
          },
          itemIndent: {
            default: 0,
            keepOnSplit: true,
            parseHTML: (el) => {
              const raw = el.getAttribute('data-item-indent') ?? ''
              return validIntegerAttribute(raw, signedIndentAttribute(el, 'data-item-indent')) ? Number(raw) : 0
            },
            renderHTML: ({ itemIndent }) =>
              itemIndent
                ? {
                    'data-item-indent': String(itemIndent),
                  }
                : {},
          },
        },
      },
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el) => {
              const value = Number(el.getAttribute('data-indent'))
              return Number.isSafeInteger(value) && value >= 0 ? value : 0
            },
            renderHTML: ({ indent }) =>
              indent > 0
                ? {
                    'data-indent': String(indent),
                    style: '--folio-paragraph-indent: ' + Number(indent),
                  }
                : {},
          },
        },
      },
    ]
  },
  addProseMirrorPlugins() {
    const defaults = () => this.options.listFormat?.() ?? STANDARD_LIST_FORMAT
    const { autoRenumberFollowing, listMarkersByLevel: byLevel, pageFont: currentFont } = this.options
    const editorId = this.editor.instanceId
    function markers(doc: PMNode): MarkerState {
      const format = defaults()
      const pageFont = currentFont?.()
      return { defaults: format, pageFont, decorations: listDecorations(doc, format, editorId, byLevel?.() ?? true, pageFont),
        autoRenumberFollowing, listMarkersByLevel: byLevel }
    }
    return [
      leadingSpaces(() => this.editor.options.editable ? this.options.leadingSpacePreferences?.() : undefined),
      outlineClipboard(this.editor, ($pos) => {
        const item = $pos.node(-1)
        const format = listFormatAt($pos, defaults())
        const level = styleLevelAt($pos, byLevel?.() ?? true)
        return $pos.node(-2).type.name === 'orderedList'
          ? numberStyle(item, level, format) : bulletStyle(item, level, format)
      }, $pos => encodeListFormat(listFormatAt($pos, defaults()))),
      new Plugin({
        key: markerKey,
        view: taskCheckboxView,
        state: {
          init: (_, state) => markers(state.doc),
          apply(tr, existing) {
            if (tr.getMeta(markerKey)) return markers(tr.doc)
            if (!tr.docChanged) return existing
            const canMapMarkers = tr.steps.every((step, index) => {
              if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false
              const before = tr.docs[index]
              const $from = before.resolve(step.from)
              if (!$from.parent.inlineContent || !$from.sameParent(before.resolve(step.to))) return false
              // Filling or clearing the required head changes the layout of
              // both that paragraph and its following block object.
              if ($from.depth < 2 || $from.index(-1) !== 0) return true
              const after = tr.docs[index + 1] ?? tr.doc
              const $after = after.resolve(step.from)
              return singleInlineObject($from.parent) === singleInlineObject($after.parent)
                && isMediaHead($from.node(-1), 1) === isMediaHead($after.node(-1), 1)
            })
            return canMapMarkers
              ? { ...existing, decorations: existing.decorations.map(tr.mapping, tr.doc) }
              : markers(tr.doc)
          },
        },
        props: {
          decorations: (state) => markerKey.getState(state)?.decorations,
          handleKeyDown: (view, event) => {
            if (enterTaskMarkerGap(view, event)) return true
            if (
              (event.key !== 'Enter' && event.key !== 'Backspace' && event.key !== 'Delete') ||
              event.shiftKey ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.isComposing
            )
              return false
            if (!view.state.selection.empty) {
              if (event.key === 'Enter') return false
              const tr = selectedLineDeletion(this.editor)
              if (!tr) return false
              view.dispatch(tr)
              return true
            }
            if (event.key === 'Delete') return deleteAtLineEnd(this.editor)
            const { $from } = view.state.selection
            const depth = itemDepthAt($from)
            if (event.key === 'Backspace') {
              if (!(view.state.selection instanceof TextSelection) || $from.parentOffset !== 0) return false
              if (!depth) {
                if ($from.parent.type.name !== 'paragraph' && $from.parent.type.name !== 'heading') return false
                if (changeCurrentIndent(indentPreviewTarget(this.editor), -1, this.options.includeListDescendants?.() ?? true)) return true
                if (this.editor.can().undoInputRule()) return false
                return joinPreviousLine(this.editor)
              }
              if ($from.depth !== depth + 1 || $from.index(depth) !== 0) return false
              const tr = view.state.tr
              const kind = $from.node(depth - 1).type.name as ListKind
              const checked = $from.node(depth).attrs.taskChecked != null
              if (checked && kind === 'bulletList' && taskReplacesMarker(view.dom, true)) {
                changeSelectedListKind(tr, [$from.before()], 'taskList', 'remove', true, removedMarkerGutters(this.editor))
              } else if (checked && (taskReplacesMarker(view.dom, false) || !taskCheckboxBefore(view.dom))) {
                tr.setNodeAttribute($from.before(depth), 'taskChecked', null)
              } else if (!toggleSingleMarker(view.state, tr, kind, removedMarkerGutters(this.editor))) return false
              view.dispatch(closeHistory(tr).scrollIntoView())
              return true
            }
            if (
              !depth ||
              $from.depth !== depth + 1 ||
              $from.parent.content.size ||
              $from.node(depth).childCount !== 1
            )
              return false
            // Exiting an empty root item is Enter-specific. Shift+Tab at
            // minimum indentation must never remove the marker.
            if (changeIndent(this.editor, -1)) return true
            return liftListItem($from.node(depth).type)(view.state, (tr) =>
              view.dispatch(closeHistory(tr)),
            )
          },
        },
      }),
    ]
  },
})
