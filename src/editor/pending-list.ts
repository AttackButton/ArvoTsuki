import { splitOrigin } from './split-editors'
import { Extension, type Editor } from '@tiptap/core'
import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { decodeListFormat, isNumberStyle, type BulletStyle, type ListFormat, type NumberStyle } from '../shared/list-format'
import { branchOffset, depthBefore, firstBlankOutlineLine, headBase, isMovableHead, lineDepth, type ListKind } from './list-depth'
import { inheritListFormat, relocate } from './relocate-outline'
import { changeListInTransaction, continueNumberingAfterInsertion, getListFormat, listKindAt, listMarkersByLevel, listPreviewAt, markerLevel, outdentAfterDismissal, positionsAfterListChange, promoteSuggestedItem } from './lists'
import { writeOrdinals } from './list-ordinals'
import { indentHistoryPlugin, recordSuggestedIndent } from './indent-history'
import { pickedLinePositions } from './line-selection'
import { dismissMarkerAtCursor } from './dismiss-marker'
import { rememberSuggestedPrefix, suggestedPrefixPlugin } from './suggested-prefix'
import { editorBindings, keyboardAction } from './shortcut-map'
import { decorateCellListPreview, watchCellListPreview } from './table-list-preview'
import './pending-list.css'

interface Suggestion {
  // Preserve this paragraph (including pasted content) when restoring the
  // original list, its start, item attributes and independent neighbours.
  wrap: ReplaceAroundStep
  byLevel: boolean
  marker: string
  level: number
  widestEm: number
  style: string
  align: 'left' | 'right'
  long: boolean
  insidePrevious: boolean
  task: 'bullet' | 'number' | 'standalone' | null
  source: 'enter' | 'indent-empty' | 'indent-text'
  confirm: boolean
  originalMarker: ReturnType<typeof markerContext>
}
export const pending = new PluginKey<Suggestion | null>('folioListContinuation')
export const outdentingSuggestion = new PluginKey<boolean>('folioOutdentingSuggestion')
const continuingProse = new PluginKey<boolean>('folioContinuingProse')

// Enter wraps the whole paragraph. Indenting an existing paragraph wraps its inline content.
function suggestedLine({ wrap, source }: Suggestion) {
  return wrap.from + wrap.insert - Number(source !== 'enter')
}

function hasContent(doc: PMNode, from: number, to: number) {
  return doc.textBetween(from, to, '\n', node => node.type.name === 'hardBreak' ? '\n' : '\ufffc').trim().length > 0
}

function markerContext($head: ResolvedPos) {
  const list = $head.node(-2)
  const kind = list.type.name as ListKind
  let model: string | null = null
  for (let d = $head.depth - 2; d > 0 && !model; d--) model = $head.node(d).attrs.listFormat ?? null
  return {
    kind,
    listDepth: $head.depth - 2,
    level: markerLevel($head),
    hasCheckbox: $head.node(-1).attrs.taskChecked != null || kind === 'taskList',
    style: $head.node(-1).attrs.markerStyle as NumberStyle | BulletStyle | null,
    ordinal: kind === 'orderedList' ? Number(list.attrs.start) + $head.index(-2) : undefined,
    attrs: list.attrs,
    model,
  }
}

// Walk the outline in reading order or in reverse. A marker is on the first
// line of its textblock, so a later blank only hides it when looking up.
function findMarker($head: ResolvedPos, level: number, direction: -1 | 1, options: {
  kind?: 'orderedList' | 'bulletList'; allowParent?: boolean; contiguous?: boolean; countEmptyNumbers?: boolean
} = {}) {
  const { kind, allowParent, contiguous } = options
  const doc = $head.doc
  const above = direction === -1
  let pos = above ? $head.before() : $head.after()
  while (pos > 0 && pos < doc.content.size) {
    const $pos = doc.resolve(pos)
    const node = above ? $pos.nodeBefore : $pos.nodeAfter
    const boundary = node ?? $pos.parent
    if (boundary.type.spec.isolating || boundary.type.name === 'blockquote') break
    if (!node) {
      pos = above ? $pos.before() : $pos.after()
    } else if (!node.isTextblock && !node.isLeaf) {
      pos += direction
    } else {
      const $line = above ? doc.resolve(pos - node.nodeSize) : $pos
      const numbered = options.countEmptyNumbers && $line.index() === 0 && $line.parent.type.name === 'listItem' &&
        $line.node(-1).type.name === 'orderedList'
      const blank = firstBlankOutlineLine(node, $line.parent, $line.index(), numbered)
      if (blank === 0 || (above && blank > 0)) break
      const depth = lineDepth($line, node)
      if ((depth === level + 1 || (allowParent && depth < level + 1)) &&
          ['listItem', 'taskItem'].includes($line.parent.type.name) && $line.index() === 0 &&
          (!kind || $line.node(-1).type.name === kind))
        return markerContext(doc.resolve($line.pos + 1))
      if (blank !== -1 || depth < level + 1 || (contiguous && depth === level + 1)) break
      pos += direction * node.nodeSize
    }
  }
}

// An intervening peer starts its own run. Deeper children may sit between
// the destination and the previous numbered item at its new level.
export function numberSequenceAtLevel($cursor: ResolvedPos, level: number, defaults: ListFormat, byLevel: boolean,
  options: { allowFollowing?: boolean; countEmptyNumbers?: boolean } = {}) {
  const search = { contiguous: true, countEmptyNumbers: options.countEmptyNumbers }
  const previous = findMarker($cursor, level, -1, search)
  // Removing the first number leaves its successor in the vacated slot.
  const peer = previous ?? (options.allowFollowing ? findMarker($cursor, level, 1, search) : undefined)
  if (peer?.ordinal === undefined) return
  const format = decodeListFormat(peer.model) ?? defaults
  const style = isNumberStyle(peer.style) ? peer.style :
    format.numbers[(byLevel ? level : 0) % format.numbers.length]
  const next = previous ? peer.ordinal + 1 : peer.ordinal
  if (Number.isSafeInteger(next)) return { next, style }
}

// A preceding peer continues its count. Without one, the new item borrows
// the next peer's ordinal until the user confirms the marker.
export function markerSuggestion($head: ResolvedPos, level: number, kind?: 'orderedList' | 'bulletList', allowParent = false) {
  const above = findMarker($head, level, -1, { kind, allowParent })
  if (above?.level === level)
    return { reference: above, ordinal: above.ordinal === undefined ? undefined : above.ordinal + 1 }
  const below = findMarker($head, level, 1, { kind })
  if (below) return { reference: below, ordinal: below.ordinal }
  if (above) return { reference: above, ordinal: above.kind === 'orderedList' ? 1 : undefined }
}

function listWithParagraphSlot($head: ResolvedPos, keepHead = false) {
  const item = $head.node(-1)
  const list = $head.node(-2)
  const shell = item.copy(keepHead ? item.content.replaceChild(0, $head.parent.copy(Fragment.empty)) : item.content.cut($head.parent.nodeSize))
  return list.copy(list.content.replaceChild($head.index(-2), shell))
}

function describeSuggestion(editor: Editor, $head: ResolvedPos, wrap: ReplaceAroundStep,
  insidePrevious: boolean, originalMarker: Suggestion['originalMarker'], source: Suggestion['source'] = 'enter'): Suggestion {
  const byLevel = listMarkersByLevel(editor.state)
  const { format, marker, widestEm, long } = listPreviewAt($head, getListFormat(editor, $head), undefined, byLevel)
  return {
    wrap, marker, byLevel, level: markerLevel($head), widestEm, long, insidePrevious, originalMarker, source, confirm: false,
    task: $head.node(-1).type.name === 'taskItem' ? 'standalone'
      : $head.node(-1).attrs.taskChecked == null ? null : $head.node(-2).type.name === 'bulletList' ? 'bullet' : 'number',
    align: format.align,
    style: '--pending-width:calc(' + widestEm + ' * var(--page-size, 1em));'
      + '--pending-gap:min(' + format.gapCm + 'cm, var(--cell-gap-limit, ' + format.gapCm + 'cm));--pending-align:' + format.align,
  }
}

function suggest(editor: Editor, tr: Transaction, originalMarker?: Suggestion['originalMarker']) {
  const { $from } = tr.selection
  if ($from.parent.content.size || $from.depth < 3 || !['listItem', 'taskItem'].includes($from.node(-1).type.name)) return false
  const item = $from.node(-1)
  const list = $from.node(-2)
  const itemIndex = $from.index(-2)
  const listStart = $from.before(-2)
  const insert = $from.before() - listStart
  const slice = new Slice(Fragment.from(listWithParagraphSlot($from)), 0, 0)

  // splitListItem moves any following blocks into the new item. Until the
  // user confirms it, keep those children with their existing parent. The
  // empty continuation sits immediately after that parent's first line.
  const insidePrevious = item.childCount > 1 && itemIndex > 0
  const marks = tr.storedMarks
  if (item.childCount > 1 && (insidePrevious || ['listItem', 'taskItem'].includes($from.node(-3).type.name))) {
    const previous = insidePrevious ? list.child(itemIndex - 1) : null
    const itemBase = depthBefore($from, $from.depth - 1)
    const oldBase = itemBase + branchOffset(item, itemBase)
    const newBase = previous ? itemBase + branchOffset(previous, itemBase) : depthBefore($from, $from.depth - 2)
    // An ordinary preview draws its own gutter. A continuation inside a
    // sibling draws the marker to the left of the paragraph's text instead.
    const head = $from.parent
    const padding = previous ? 0 : Math.max(0, head.attrs.indent - 1)
    const offset = markerLevel($from) + Number(insidePrevious) - newBase - padding
    const wrapHead = offset !== 0 || !!previous?.attrs.lineIndent
    const plainHead = wrapHead ? tr.doc.type.schema.nodes.unmarkedItem.create({ itemIndent: offset }, head) : head
    // Each following block leaves the temporary item's indentation. Keep its
    // original column and keep the gap paragraph intact for ReplaceAroundStep.
    const blocks = [plainHead, ...item.content.content.slice(1).map(child => {
      const block = !previous && list.attrs.listFormat ? inheritListFormat(child, list.attrs.listFormat) : child
      return relocate(block, oldBase, newBase, 0, true)
    })]
    let caret: number
    if (previous) {
      const itemStart = $from.before(-1)
      const merged = previous.copy(previous.content.append(Fragment.fromArray(blocks)))
      tr.replaceWith(itemStart - previous.nodeSize, itemStart + item.nodeSize, merged)
      caret = itemStart
    } else {
      const remaining = list.content.cut(item.nodeSize)
      if (remaining.size) blocks.push(list.copy(remaining))
      tr.replaceWith(listStart, listStart + list.nodeSize, blocks)
      caret = listStart + 1
    }
    tr.setSelection(TextSelection.create(tr.doc, caret + Number(wrapHead))).setStoredMarks(marks)
  } else if (!changeListInTransaction(tr, list.type.name as ListKind, { pendingRemoval: true })) {
    return false
  }
  const plain = tr.selection.$from
  const plainEnd = listStart + list.nodeSize + tr.doc.content.size - $from.doc.content.size
  let wrap = new ReplaceAroundStep(listStart, plainEnd, plain.before(), plain.after(), slice, insert)
  let marked = $from
  const current = markerContext(marked)
  const choice = markerSuggestion(plain, current.level)
  if (choice) {
    const { reference, ordinal } = choice
    const trial = EditorState.create({ doc: tr.doc, selection: tr.selection }).tr.step(wrap)
    if (setMarkerContext(trial, current, reference.kind, reference, ordinal)) {
      // Reindenting a proposed number or bullet changes its marker. A peer's
      // optional checkbox belongs to that peer, just as on a committed line.
      if (!originalMarker && reference.kind !== 'taskList' && (trial.selection.$from.node(-1).attrs.taskChecked != null) !== reference.hasCheckbox)
        trial.setNodeAttribute(trial.selection.$from.before(-1), 'taskChecked', reference.hasCheckbox ? false : null)
      marked = trial.selection.$from
      if (trial.steps.length > 1) wrap = wrapMarkerChoice(plain, marked)
    }
  }
  tr.setMeta(pending, describeSuggestion(editor, marked, wrap, insidePrevious, originalMarker ?? markerContext(marked)))
  return true
}

export type IndentTarget = { state: EditorState; view: { dispatch: (tr: Transaction) => void } }

export function beginOutlinePaste(state: EditorState, editor?: Editor): Transaction {
  const suggestion = pending.getState(state)
  // The pasted outline supplies its own markers and only borrows the preview's column.
  return suggestion ? confirmSuggestion(state, suggestion, editor) : state.tr
}

// Changing only the preview must leave the existing blank paragraph and the
// original ownership of its following blocks intact until the first input.
function wrapMarkerChoice($plain: ResolvedPos, $marked: ResolvedPos, keepHead = false) {
  const scope = $marked.depth - 3
  const before = $plain.node(scope), after = $marked.node(scope)
  let first = 0
  while (first < before.childCount && first < after.childCount && before.child(first) === after.child(first)) first++
  let oldEnd = before.childCount, newEnd = after.childCount
  while (oldEnd > first && newEnd > first && before.child(oldEnd - 1) === after.child(newEnd - 1)) {
    oldEnd--
    newEnd--
  }
  const blocks = after.content.content.slice(first, newEnd)
  blocks[$marked.index(scope) - first] = listWithParagraphSlot($marked, keepHead)
  const start = $plain.posAtIndex(first, scope)
  // Indenting an existing paragraph can change its attributes when a list
  // supplies the gutter. Preserve the editable inline content in that case.
  const inset = Number(keepHead)
  return new ReplaceAroundStep(start, $plain.posAtIndex(oldEnd, scope), $plain.before() + inset, $plain.after() - inset,
    new Slice(Fragment.fromArray(blocks), 0, 0), $marked.before() + inset - start)
}

/** Rehearse the marker on the resulting unmarked line. Only the indentation
 * edit enters the document; its list wrapper is held until confirmation. */
export function suggestAfterIndent(editor: Editor, tr: Transaction, allowParent = true) {
  tr.setMeta(pending, null)
  const { selection, doc } = tr
  const { $from } = selection
  if (!(selection instanceof TextSelection) || !selection.empty || pickedLinePositions(tr).length ||
      !['paragraph', 'heading'].includes($from.parent.type.name) || listKindAt($from) ||
      ($from.depth > 1 && $from.index(-1) === 0 && isMovableHead($from.node(-1), 1))) return tr
  const level = lineDepth(doc.resolve($from.before()), $from.parent) - 1
  if (level < 0) return tr
  const choice = markerSuggestion($from, level, undefined, allowParent)
  if (!choice) return tr
  const { reference, ordinal } = choice
  const sameLevel = reference.level === level
  const trial = EditorState.create({ doc, selection }).tr
  if (!changeListInTransaction(trial, reference.kind, {
    continuationAttrs: { ...reference.attrs, listFormat: reference.model },
    orderedStart: ordinal, keepChildIndent: true, checked: sameLevel && reference.hasCheckbox ? false : undefined,
  })) return tr
  const promoted = tr.getMeta(outdentingSuggestion) && promoteSuggestedItem(trial, reference.listDepth)
  if (promoted && !setMarkerContext(trial, markerContext(trial.selection.$from), reference.kind, reference, ordinal, false))
    return tr
  const head = trial.selection.$from
  const item = head.node(-1)
  const lineIndent = promoted ? level - headBase(item, depthBefore(head, head.depth - 1))
    : item.attrs.lineIndent + level - markerLevel(head)
  if (lineIndent !== item.attrs.lineIndent) trial.setNodeAttribute(head.before(-1), 'lineIndent', lineIndent)
  if (sameLevel && reference.style) trial.setNodeAttribute(head.before(-1), 'markerStyle', reference.style)
  const marked = trial.selection.$from
  const wrap = wrapMarkerChoice($from, marked, true)
  const outside = !$from.parent.attrs.indent || ($from.depth > 1 && $from.index(-1) === 0 && !!$from.node(-1).attrs.markerGutter)
  return tr.setMeta(pending, describeSuggestion(editor, marked, wrap, outside, markerContext(marked),
    hasContent(doc, wrap.gapFrom, wrap.gapTo) ? 'indent-text' : 'indent-empty'))
}

export function setSuggestionKind(editor: Editor, kind: 'orderedList' | 'bulletList', replaceBullets: boolean): boolean | null {
  const suggestion = pending.getState(editor.state)
  if (!suggestion) return null
  const tr = editor.state.tr.step(suggestion.wrap)
  const current = markerContext(tr.selection.$from)
  if (current.kind !== kind) {
    const choice = markerSuggestion(editor.state.selection.$from, current.level, kind)
    const ordinal = kind === 'orderedList' ? choice?.ordinal ?? 1 : undefined
    if (!setMarkerContext(tr, current, kind, choice?.reference, ordinal, suggestion.source === 'enter')) return false
  }
  const clearTask = kind === 'bulletList' && replaceBullets && suggestion.task !== null
  if (clearTask) tr.setNodeAttribute(tr.selection.$from.before(-1), 'taskChecked', null)
  if (current.kind === kind && suggestion.source === 'indent-text') {
    const confirmed = confirmSuggestion(editor.state, suggestion, editor)
    if (clearTask) confirmed.setNodeAttribute(confirmed.selection.$from.before(-1), 'taskChecked', null)
    editor.view.dispatch(closeHistory(confirmed).scrollIntoView())
    return true
  }
  const $head = tr.selection.$from
  const wrap = current.kind !== kind || clearTask ? wrapMarkerChoice(editor.state.selection.$from, $head, suggestion.source !== 'enter') : suggestion.wrap
  const next = describeSuggestion(editor, $head, wrap, suggestion.insidePrevious, markerContext($head), suggestion.source)
  editor.view.dispatch(editor.state.tr.setMeta(pending, next))
  return true
}

function matchIndentMarker(tr: Transaction, oldLevel: number, original: Suggestion['originalMarker']) {
  const current = markerContext(tr.selection.$from)
  if (oldLevel === current.level) return true
  const outward = current.level < oldLevel
  const peer = outward ? findMarker(tr.selection.$from, current.level, -1) : undefined
  const target = outward ? peer : current.level === original.level ? original : undefined
  const kind = target?.kind ?? (outward ? current.kind : original.kind)
  const ordinal = outward && kind === 'orderedList' ? (peer?.ordinal ?? 0) + 1 : target?.ordinal

  return setMarkerContext(tr, current, kind, target, ordinal)
}

function setMarkerContext(tr: Transaction, current: Suggestion['originalMarker'],
  kind: ListKind, target?: Suggestion['originalMarker'], ordinal?: number, enterContinuation = true) {
  if (current.kind !== kind || (ordinal !== undefined && current.ordinal !== ordinal) ||
      (target && current.model !== target.model)) {
    const attrs = target ? { ...target.attrs, listFormat: target.model } : current.kind === kind ? current.attrs : undefined
    if (!changeListInTransaction(tr, kind, { continuationAttrs: attrs, orderedStart: ordinal,
      continueSequence: enterContinuation, pendingRemoval: enterContinuation })) return false
  }
  const head = tr.selection.$from
  const style = target?.style ?? null
  if (style !== head.node(-1).attrs.markerStyle) {
    const marks = tr.storedMarks
    tr.setNodeAttribute(head.before(-1), 'markerStyle', style).setStoredMarks(marks)
  }
  return true
}

/** Rehearse an indent against the suggested item. Only the resulting plain
 * paragraph and the new preview enter the real editor and its history. */
export function indentSuggestion(editor: Editor, indent: (target: IndentTarget) => boolean): boolean | null {
  const suggestion = pending.getState(editor.state)
  if (!suggestion || suggestion.source !== 'enter') return null
  const tr = editor.state.tr.step(suggestion.wrap)
  const state = EditorState.create({
    doc: tr.doc, selection: tr.selection, storedMarks: editor.state.storedMarks,
  })
  let applied = false
  const dispatch = (move: Transaction) => {
    for (const step of move.steps) tr.step(step)
    tr.setSelection(move.selection.getBookmark().resolve(tr.doc)).setStoredMarks(move.storedMarks)
    if (matchIndentMarker(tr, markerLevel(state.selection.$from), suggestion.originalMarker) &&
        suggest(editor, tr, suggestion.originalMarker)) {
      editor.view.dispatch(recordSuggestedIndent(editor.state, closeHistory(tr)).scrollIntoView())
      applied = true
    }
  }
  indent({ state, view: { dispatch } })
  return applied
}

// A list split or lift can change later ordinals in the same ol, even at other
// visual levels or styles. Recover them before continuing the matching run.
function restoreSiblingOrdinals(tr: Transaction, from: number, to: number, line: number) {
  const old: number[] = []
  tr.before.nodesBetween(from, to, (node, _pos, parent, index) => {
    if (parent?.type.name === 'orderedList') old.push(Number(parent.attrs.start) + index)
    return !node.isTextblock
  })
  const changes = new Map<number, number>(), lists = new Set<number>()
  let index = 0
  const end = to + tr.doc.content.size - tr.before.content.size
  tr.doc.nodesBetween(from, end, (node, pos, parent, offset) => {
    if (pos + 1 !== line && parent?.type.name === 'orderedList') {
      const previous = old[index++]
      if (previous !== undefined && previous !== Number(parent.attrs.start) + offset) {
        changes.set(pos + 1, previous)
        lists.add(tr.doc.resolve(pos).before())
      }
    }
    return !node.isTextblock
  })
  const firstStep = tr.steps.length
  if (changes.size) writeOrdinals(tr, changes, lists)
  return tr.mapping.slice(firstStep).map(line)
}

function confirmSuggestion(state: EditorState, value: Suggestion, editor?: Editor, typingAtStart = false) {
  const tr = state.tr.setMeta(pending, null)
  const selection = state.selection
  if (tr.maybeStep(value.wrap).failed) return tr
  if (selection instanceof TextSelection && (selection.from < value.wrap.gapFrom || selection.to > value.wrap.gapTo)) {
    // A click can land inside a neighboring list that the wrap just joined.
    // Its textblock and character offset survive even if the step replaced its wrapper.
    const moved = positionsAfterListChange(state.doc, tr.doc)
    const endpoint = ($pos: ResolvedPos) => $pos.parent.isTextblock
      ? moved.get($pos.before())! + 1 + $pos.parentOffset : tr.mapping.map($pos.pos)
    tr.setSelection(TextSelection.create(tr.doc, endpoint(selection.$anchor), endpoint(selection.$head)))
  }
  const wrap = value.wrap
  const line = restoreSiblingOrdinals(tr, wrap.from, wrap.to, suggestedLine(value))
  const firstNumberStep = tr.steps.length
  if (editor) continueNumberingAfterInsertion(editor, tr, line)
  if (typingAtStart) rememberSuggestedPrefix(tr, firstNumberStep, value.marker)
  return tr.setStoredMarks(state.storedMarks)
}

// A preview is drawn by the paragraph's pseudo-elements. Restrict clicks to
// their rendered columns so clicking or selecting the text remains native.
function onSuggestedMarker(view: EditorView, event: MouseEvent) {
  const line = event.target
  if (!(line instanceof HTMLElement) || !line.hasAttribute('data-pending-marker')) return false
  const box = line.getBoundingClientRect()
  const zoom = line.currentCSSZoom || 1
  const x = (event.clientX - box.left) / zoom, y = (event.clientY - box.top) / zoom
  const height = parseFloat(getComputedStyle(line).lineHeight)
  const caret = view.coordsAtPos(view.posAtDOM(line, 0))
  const above = line.hasAttribute('data-long-pending-marker') && event.clientY < caret.top
  if (!above && (y < 0 || y >= height || event.clientX >= caret.left)) return false
  return ['::before', '::after'].some(pseudo => {
    const style = getComputedStyle(line, pseudo)
    if (style.display === 'none' || style.content === 'none') return false
    if (style.position === 'static') {
      if (above) return true
      const start = (caret.left - box.left) / zoom + parseFloat(style.marginLeft)
      return x >= start && x <= start + parseFloat(style.width)
    }
    const start = parseFloat(style.left)
    return x >= start && x <= start + parseFloat(style.width)
  })
}

function dismissSuggestion(editor: Editor, value: Suggestion, outdent: boolean) {
  const { state, view } = editor
  const tr = state.tr.setMeta(pending, null).setMeta(outdentingSuggestion, outdent)
  dismissMarkerAtCursor(editor, tr, value.level, value.insidePrevious)
  view.dispatch(tr.docChanged ? recordSuggestedIndent(state, closeHistory(tr)).scrollIntoView() : tr)
}

// The first line of an unmarked item can have a different indent from
// its children. A split inherits the children's column, so compensate on
// the new paragraph alone, including when it sits left of its parent.
function continueProse(tr: Transaction, level: number) {
  tr.setMeta(pending, null).setMeta(continuingProse, true)
  const { $from } = tr.selection
  const line = $from.parent
  const inherited = depthBefore($from, $from.depth)
  const delta = level - inherited - line.attrs.indent
  if (!delta) return true
  const next = relocate(line, inherited, inherited, delta, true)
  const marks = tr.storedMarks
  tr.replaceWith($from.before(), $from.after(), next)
  tr.setSelection(TextSelection.create(tr.doc, $from.pos + Number(!next.isTextblock))).setStoredMarks(marks)
  return true
}

function leaveContinuation(state: EditorState) {
  const { $from } = state.selection
  const owner = $from.node(-1)
  const groupedHead = owner.type.name === 'unmarkedItem' && $from.index(-1) === 0
  const blank = state.schema.nodes.paragraph.create({ ...$from.parent.attrs, indent: 0 })
  const tr = closeHistory(state.tr).setMeta(pending, null)
  // A provisional line can sit between a parent and its children. Cancel
  // inherited indentation locally so neither the children nor their ordinals move.
  const depth = groupedHead && owner.childCount === 1 ? $from.depth - 1 : $from.depth
  const inherited = depthBefore($from, depth)
  const line = relocate(blank, 0, inherited, 0, true)
  const start = $from.before(depth)
  const after = $from.after(depth)
  let second: number
  if (groupedHead && owner.childCount > 1) {
    // This group still owns following blocks and requires its leading paragraph.
    const base = headBase(owner, depthBefore($from, depth - 1))
    tr.setNodeAttribute($from.before(-1), 'lineIndent', -base)
    tr.insert(after, line)
    second = after
  } else {
    tr.replaceWith(start, after, [line, line])
    second = start + line.nodeSize
  }
  const caret = TextSelection.near(tr.doc.resolve(second), 1)
  tr.setSelection(caret).setStoredMarks(state.storedMarks)
  return recordSuggestedIndent(state, tr).scrollIntoView()
}

function handleSuggestionKey(editor: Editor, key: 'Enter' | 'Backspace') {
  const { state, view } = editor
  const { $from, $to, empty } = state.selection
  const value = pending.getState(state)
  if (value && key === 'Enter' && (!empty || (value.source === 'indent-text' && $to.parentOffset === $to.parent.content.size))) {
    // Keep writing at this indent without searching for another marker.
    return editor.chain().splitBlock().command(({ tr }) => continueProse(tr, value.level + 1)).run()
  }
  if (!empty || (key === 'Backspace' && $from.parentOffset)) return false
  if (outdentingSuggestion.getState(state)) {
    if (lineDepth($from.doc.resolve($from.before()), $from.parent) > 0 && outdentAfterDismissal(editor)) return true
    if (key === 'Enter' && !$from.parent.content.size) {
      view.dispatch(leaveContinuation(state))
      return true
    }
  } else if (value) {
    dismissSuggestion(editor, value, true)
    return true
  }
  return false
}

function suggestNextItem(editor: Editor) {
  const item = editor.state.selection.$from.node(-1)
  const attrs = item.type.name === 'taskItem' ? { checked: false } : item.attrs.taskChecked != null ? { taskChecked: false } : {}
  return editor.chain().splitListItem(item.type.name, attrs)
    .command(({ tr }) => suggest(editor, closeHistory(tr))).run()
}

/** Only the end of a filled item opts into the note's Enter behavior.
 * Plain paragraphs, selections and breaks inside the text stay inline. */
export function continueCellList(editor: Editor) {
  const { state } = editor
  if (pending.getState(state) === undefined) return false
  if (handleSuggestionKey(editor, 'Enter')) return true
  const { $from, empty } = state.selection
  if (!empty || !$from.parentOffset || $from.parentOffset !== $from.parent.content.size ||
      $from.index(-1) !== 0 || !['listItem', 'taskItem'].includes($from.node(-1).type.name) ||
      $from.nodeBefore?.type.name === 'hardBreak') return false
  return suggestNextItem(editor)
}

export const PendingList = Extension.create({
  name: 'folioPendingList',
  priority: 1150,
  addProseMirrorPlugins() {
    const editor = this.editor
    return [new Plugin<Suggestion | null>({
      key: pending,
      view: view => watchCellListPreview(view, pending),
      state: {
        init: () => null,
        apply(tr, previous) {
          const next = tr.getMeta(pending)
          if (next !== undefined) return next
          if (!previous || isHistoryTransaction(tr)) return null
          const inset = Number(previous.source === 'enter')
          if (!tr.docChanged) {
            if (!tr.selectionSet || (tr.selection.from >= previous.wrap.gapFrom + inset &&
                tr.selection.to <= previous.wrap.gapTo - inset)) return previous
            return previous.source === 'indent-text' ? { ...previous, confirm: true } : null
          }
          // A text insertion, composition or paste can include several blocks.
          // Other edits invalidate this snapshot so it cannot overwrite them.
          let wrap: ReplaceAroundStep | null = previous.wrap
          let edited = false
          for (const step of tr.steps) {
            if (!(step instanceof ReplaceStep) || step.from < wrap.gapFrom + inset || step.to > wrap.gapTo - inset) return null
            if (step.from !== step.to || step.slice.content.firstChild?.type.name !== 'hardBreak') edited = true
            wrap = wrap.map(step.getMap())
            if (!wrap) return null
          }
          if (previous.source === 'enter') return { ...previous, wrap, confirm: wrap.gapTo - wrap.gapFrom > 2 }
          // Confirm the edit itself, including removal of the last character.
          // A key that did not edit the content must leave the preview alone.
          const confirm = previous.source === 'indent-text' ? edited : hasContent(tr.doc, wrap.gapFrom, wrap.gapTo)
          return { ...previous, wrap, confirm }
        },
      },
      appendTransaction(transactions, before, state) {
        if (transactions.some(tr => tr.getMeta(splitOrigin))) return null
        const value = pending.getState(state)
        if (value?.confirm) {
          const typingAtStart = !before.selection.$from.parentOffset && transactions.some(tr => tr.docChanged && !tr.getMeta('paste'))
          return confirmSuggestion(state, value, editor, typingAtStart)
        }
        // Undo of the first typed text should leave the line created by Enter.
        if (transactions.some(tr => tr.getMeta(pending))) return closeHistory(state.tr)
        return null
      },
      props: {
        decorations(state) {
          let value = pending.getState(state)
          if (!value) return null
          // A toolbar toggle or an undo can leave an existing preview on screen.
          // Remeasure its proposed marker without confirming or editing the line.
          if (value.byLevel !== listMarkersByLevel(state)) {
            const { wrap, source, originalMarker, insidePrevious } = value
            const proposed = wrap.apply(state.doc).doc
            if (!proposed) return null
            const head = proposed.resolve(suggestedLine(value) + 1)
            value = describeSuggestion(editor, head, wrap, insidePrevious, originalMarker, source)
          }
          const { gapFrom, gapTo } = value.wrap
          const inset = Number(value.source !== 'enter')
          const decorations = [Decoration.node(gapFrom - inset, gapTo + inset, {
            'data-pending-marker': value.marker, style: value.style,
            ...(value.task && { 'data-pending-task': value.task, 'data-pending-align': value.align }),
            ...(value.insidePrevious && { 'data-pending-continuation': '' }),
            ...(value.long && { 'data-long-pending-marker': '' }),
          })]
          // Budget the proposed level and label before the list exists. In
          // a narrow column even changing from 9 to 10 can move the caret.
          const cell = cellAround(state.selection.$from)
          if (cell) {
            decorateCellListPreview(cell, state.doc.resolve(gapFrom - inset), value.wrap, decorations)
            const levels = value.level + 1 - depthBefore(cell, cell.depth)
            decorations.push(Decoration.node(cell.pos, cell.pos + cell.nodeAfter!.nodeSize, {
              style: '--pending-cell-levels:' + levels + ';--pending-cell-width:' + value.widestEm + 'em',
            }))
          }
          return DecorationSet.create(state.doc, decorations)
        },
        handleDOMEvents: {
          mousedown(view, event) {
            const value = pending.getState(view.state)
            if (!value || event.button !== 0 || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
                !onSuggestedMarker(view, event)) return false
            event.preventDefault()
            view.dispatch(closeHistory(confirmSuggestion(view.state, value, editor)))
            return true
          },
          blur(view) {
            const value = pending.getState(view.state)
            if (value || outdentingSuggestion.getState(view.state)) {
              const tr = value?.source === 'indent-text' ? closeHistory(confirmSuggestion(view.state, value, editor))
                : view.state.tr.setMeta(pending, null)
              view.dispatch(tr.setMeta(outdentingSuggestion, false))
            }
            return false
          },
        },
        handleTextInput(view, _from, _to, text) {
          const value = pending.getState(view.state)
          return !!value && value.source !== 'indent-text' && /^[ \u00a0]+$/.test(text)
        },
        handleKeyDown(view, event) {
          if (event.isComposing) return false
          const { $from, $to } = view.state.selection
          const value = pending.getState(view.state)
          if (keyboardAction(event, editorBindings(view.state)) === 'confirmMarker') {
            if (!value) return editor.commands.setHardBreak()
            view.dispatch(closeHistory(confirmSuggestion(view.state, value, editor)).scrollIntoView())
            return true
          }
          if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
          const outdenting = outdentingSuggestion.getState(view.state)
          if ((value || outdenting) && event.key === 'Escape') {
            if (value) dismissSuggestion(editor, value, false)
            else view.dispatch(view.state.tr.setMeta(outdentingSuggestion, false))
            return true
          }
          if (event.key === 'Backspace') return handleSuggestionKey(editor, 'Backspace')
          if (event.key !== 'Enter') return false
          if (handleSuggestionKey(editor, 'Enter')) return true
          const atEnd = $to.parentOffset === $to.parent.content.size
          if ($from.sameParent($to) && atEnd &&
              ['paragraph', 'heading'].includes($to.parent.type.name) && !listKindAt($to)) {
            if (continuingProse.getState(view.state)) return editor.chain().splitBlock().setMeta(continuingProse, true).run()
            const level = lineDepth($to.doc.resolve($to.before()), $to.parent) - 1
            if (level >= 0 && markerSuggestion($to, level))
              return editor.chain().splitBlock().command(({ tr }) => {
                suggestAfterIndent(editor, tr)
                return true
              }).run()
          }
          // An abandoned preview can be an unmarked paragraph between the
          // owning item's head and its children. Enter adds a line there.
          if ($from.sameParent($to) && !$from.parent.content.size && $from.parent.type.name === 'paragraph' &&
              $from.depth >= 2) {
            const owner = $from.node(-1)
            if ((['listItem', 'taskItem'].includes(owner.type.name) && $from.index(-1) > 0) ||
                (owner.type.name === 'unmarkedItem' && owner.attrs.itemIndent < 0))
              return editor.commands.splitBlock()
          }
          if (!$from.sameParent($to) || $from.depth < 3 || !['listItem', 'taskItem'].includes($from.node(-1).type.name) ||
              $from.index(-1) !== 0 || !$to.parent.content.size) return false
          const itemType = $from.node(-1).type.name
          const task = $from.node(-1).attrs.taskChecked != null
          if ($to.parentOffset !== $to.parent.content.size) {
            if ($from.node(-2).type.name !== 'orderedList')
              return task && editor.commands.splitListItem('listItem', { taskChecked: false })
            return editor.chain().splitListItem(itemType, task ? { taskChecked: false } : {})
              .command(({ tr }) => {
                const inserted = $from.parentOffset === 0 ? $from.before() : tr.selection.$from.before()
                const line = restoreSiblingOrdinals(tr, $from.before(-2), $from.after(-2), inserted)
                continueNumberingAfterInsertion(editor, tr, line)
                return true
              }).run()
          }
          return suggestNextItem(editor)
        },
      },
    }), new Plugin<boolean>({
      key: outdentingSuggestion,
      state: {
        init: () => false,
        apply: (tr, active) => tr.getMeta(outdentingSuggestion) ??
          (active && !tr.docChanged && !tr.selectionSet && tr.getMeta(pending) === undefined),
      },
    }), new Plugin<boolean>({
      key: continuingProse,
      state: {
        init: () => false,
        // After declining a marker at the end, allow consecutive plain lines
        // until the user leaves this paragraph or changes its indentation.
        apply(tr, active, before) {
          if (tr.getMeta(continuingProse)) return true
          if (!active || tr.getMeta('blur') || tr.getMeta(pending) !== undefined || isHistoryTransaction(tr)) return false
          const { $from, $to } = tr.selection
          return $from.sameParent($to) && $from.start() === before.selection.$from.start() &&
            $from.parent.sameMarkup(before.selection.$from.parent)
        },
      },
    }), indentHistoryPlugin(editor), suggestedPrefixPlugin()]
  },
})
