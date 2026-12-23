import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep, Step, StepResult, type Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Preferences } from '../shared/api'
import { firstBlankOutlineLine, isList, isMovableHead, visitMarkerLines } from './list-depth'
import { extendAcrossFold, foldPointerSelection } from './fold-navigation'
import { anchorFoldButton } from './fold-scroll'
import { bounded, foldTextStart, headingLimits, insertBesideHeading, isHeadingSeparator, mapLimits,
  type HeadingEnds, type Section } from './heading-boundary'

export type FoldPreferences = Pick<Preferences, 'showHeadingFoldControls' | 'showListFoldControls' | 'foldControlsOnHover'>
interface FoldControls {
  headings: boolean
  lists: boolean
  hover: boolean
}

interface Folds {
  controls: FoldControls
  sections: Map<number, Section>
  closed: number[]
  ends?: HeadingEnds
  decorations: DecorationSet
}

const folds = new PluginKey<Folds>('folioHeadingFolds')
const empty: number[] = []

// Keep the full index and the persisted closed positions even for disabled
// controls. Only active folds hide text or affect editing and navigation.
function enabled(section: Section, controls: FoldControls) {
  return section.node.type.name === 'heading' ? controls.headings : controls.lists
}

export function movementState(state: EditorState) {
  const plugin = folds.get(state)
  return state.reconfigure({ plugins: plugin ? [plugin] : [] })
}

// A move can rebuild both a list item and its head. Keep the correspondence
// alongside the invertible steps, without sharing a pane's choice of folds.
class FoldMove extends Step {
  constructor(readonly before: readonly number[], readonly after: readonly number[]) { super() }
  apply(doc: PMNode) { return StepResult.ok(doc) }
  invert() { return new FoldMove(this.after, this.before) }
  map(mapping: Mappable) {
    return this.before.some(pos => pos >= 0 && mapping.map(pos) !== pos) ? null : this
  }
  toJSON() { return { stepType: 'folioFoldMove', before: this.before, after: this.after } }
  static fromJSON(_schema: unknown, json: { before: number[]; after: number[] }) {
    return new FoldMove(json.before, json.after)
  }
}
Step.jsonID('folioFoldMove', FoldMove)

// History discards transaction metadata. Keep only the folds of the blocks
// being transferred, so undo never resets unrelated toggles in this note.
class FoldTransfer extends Step {
  constructor(readonly ends: HeadingEnds, readonly inserting: boolean) { super() }
  apply(doc: PMNode) { return StepResult.ok(doc) }
  invert() { return new FoldTransfer(this.ends, !this.inserting) }
  map(mapping: Mappable) {
    return Object.entries(this.ends).some(([pos, end]) =>
      mapping.map(+pos) !== +pos || mapping.map(end, -1) !== end) ? null : this
  }
  toJSON() { return { stepType: 'folioFoldTransfer', ends: this.ends, inserting: this.inserting } }
  static fromJSON(_schema: unknown, json: { ends: HeadingEnds; inserting: boolean }) {
    return new FoldTransfer(json.ends, json.inserting)
  }
}
Step.jsonID('folioFoldTransfer', FoldTransfer)

export function recordFoldTransfer(tr: Transaction, ends: HeadingEnds, inserting: boolean) {
  if (!tr.docChanged || !Object.keys(ends).length) return
  const { selection, storedMarks } = tr
  tr.step(new FoldTransfer(ends, inserting)).setSelection(selection).setStoredMarks(storedMarks)
}

export function remapClosedFolds(tr: Transaction, before: readonly number[], after: readonly number[]) {
  if (!before.length || !tr.docChanged) return tr
  // Mapping even through an empty step can turn picked lines into a text range.
  const { selection, storedMarks } = tr
  return tr.step(new FoldMove(before, after)).setSelection(selection).setStoredMarks(storedMarks)
}

// Use the same visual columns, blank lines and scope boundaries as numbering.
// A marker occupies the first step of its line. A continuation paragraph
// starts one step beyond that marker even when aligned with the item's text.
function indexListBranches(doc: PMNode, sections: Map<number, Section>) {
  const stack: { level: number; section: Section }[] = []
  let lastEnd = 0
  function close(level = 0) {
    let end: number | undefined
    while (stack.length && stack.at(-1)!.level >= level) {
      const { section } = stack.pop()!
      if (section.body >= lastEnd) continue
      if (end === undefined) {
        // Include closing tokens so whole nested lists can be hidden at once.
        const at = doc.resolve(lastEnd)
        end = lastEnd
        for (let d = at.depth; d > 0 && at.end(d) === end; d--) end = at.after(d)
      }
      section.end = end
      sections.set(section.pos, section)
    }
  }
  visitMarkerLines(doc, 0, doc.content.size, (pos, level, marker) => {
    close(level + Number(!marker))
    if (marker && marker.list.type.name !== 'taskList') {
      const node = marker.list.child(marker.index)
      const caret = pos + node.firstChild!.nodeSize - 1
      lastEnd = caret + 1 + (isMovableHead(node, 1) ? node.child(1).nodeSize : 0)
      // Heading levels take precedence even when the next row is a peer.
      if (node.firstChild!.type.name !== 'heading')
        stack.push({ level, section: { node, pos: pos - 1, caret, body: lastEnd, end: lastEnd } })
    } else if (stack.length) lastEnd = pos + doc.nodeAt(pos)!.nodeSize
  }, close)
  close()
}

function outlineWrapper(kind: string) {
  return isList(kind) || kind === 'listItem' || kind === 'taskItem' || kind === 'unmarkedItem'
}

/** A marker changes the presentation of a heading, not its rank. List
 * wrappers share the surrounding outline. Quotes and cells keep their own. */
function indexSections(doc: PMNode) {
  const sections = new Map<number, Section>()
  let lists = false
  function visit(scope: PMNode, from: number) {
    const stack: Section[] = []
    let lastBlockEnd = from
    let trailing: number | undefined
    function close(end: number, level = 0) {
      while (stack.length && stack.at(-1)!.node.attrs.level >= level) {
        const section = stack.pop()!
        // Closing tokens alone do not give an empty heading a fold button.
        if (lastBlockEnd === section.body) sections.delete(section.pos)
        else section.end = trailing ?? end
      }
    }
    function scan(parent: PMNode, start: number, first: number) {
      let passage: Section | undefined
      parent.forEach((node, offset) => {
        const pos = start + offset
        const kind = node.type.name
        // Leave the entire next marker visible, including the list itself
        // if this is its first item. Later items delimit at their own start.
        const boundary = offset === 0 ? first : pos
        if (parent === scope && isHeadingSeparator(node)) {
          trailing ??= pos
          return
        }
        if (outlineWrapper(kind)) {
          if (kind === 'listItem') lists = true
          scan(node, pos + 1, boundary)
          return
        }
        const end = pos + node.nodeSize
        if (node.attrs.foldGroup && parent.type.name !== 'listItem' && parent.type.name !== 'taskItem') {
          if (passage?.end === pos && passage.node.attrs.foldGroup === node.attrs.foldGroup) {
            passage.end = end
            sections.set(passage.pos, passage)
          } else passage = { node, pos, caret: end - 1, body: end, end }
        } else if (kind === 'heading') {
          close(boundary, node.attrs.level)
          const section = { node, pos, caret: end - 1, body: end, end }
          sections.set(pos, section)
          stack.push(section)
        } else if (!node.isLeaf && !node.inlineContent) visit(node, pos + 1)
        trailing = undefined
        lastBlockEnd = end
      })
    }
    scan(scope, from, from)
    close(from + scope.content.size)
  }
  visit(doc, 0)
  if (!lists) return sections
  indexListBranches(doc, sections)
  return new Map([...sections].sort(([a], [b]) => a - b))
}

function samePositions(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((pos, i) => pos === b[i])
}

export function readHeadingFolds(state: EditorState): number[] {
  return folds.getState(state)?.closed ?? empty
}

export function readHeadingFoldEnds(state: EditorState) {
  return folds.getState(state)?.ends
}

export function headingSectionEnd(state: EditorState, pos: number) {
  const current = folds.getState(state)
  return current?.ends?.[pos] ?? current?.sections.get(pos)?.end
}

// A list can end before a heading in its last item does. When the outer
// branch is closed, its hidden controls must not affect visible text past
// that branch. Keep their saved positions for when the branch reopens.
function activeSections(index: Map<number, Section>, closed: number[], controls: FoldControls, ends?: HeadingEnds) {
  let coveredUntil = -1
  return closed.map(pos => bounded(index.get(pos)!, ends)).filter(section => {
    if (!enabled(section, controls)) return false
    if (section.pos < coveredUntil) return section.end <= coveredUntil
    coveredUntil = section.end
    return true
  })
}

export function hiddenHeadingSections(state: EditorState) {
  const current = folds.getState(state)
  return current ? activeSections(current.sections, current.closed, current.controls, current.ends) : []
}

export function headingSectionsFromLevel(state: EditorState, minLevel: number): number[] {
  const sections = folds.getState(state)?.sections
  return sections ? [...sections.values()]
    .filter(({ node }) => node.type.name === 'heading' && node.attrs.level >= minLevel)
    .map(section => section.pos) : []
}

export interface HeadingFoldLevel { level: number; total: number; closed: number }

// Count the sections themselves, including those under closed ancestors.
// The DOM only has arrows for the headings that are currently visible.
export function headingFoldLevels(state: EditorState): HeadingFoldLevel[] {
  const current = folds.getState(state)
  if (!current) return []
  const levels = new Map<number, HeadingFoldLevel>()
  const closed = new Set(current.closed)
  for (const { node, pos } of current.sections.values()) {
    if (node.type.name !== 'heading') continue
    const level = node.attrs.level
    const counts = levels.get(level) ?? { level, total: 0, closed: 0 }
    counts.total++
    if (closed.has(pos)) counts.closed++
    levels.set(level, counts)
  }
  return [...levels.values()].sort((a, b) => a.level - b.level)
}

export function setHeadingFolds(view: EditorView, level: number | 'all', collapse: boolean) {
  const current = folds.getState(view.state)
  if (!current?.controls.headings) return
  const closed = new Set(current.closed)
  for (const { node, pos } of current.sections.values()) {
    if (node.type.name !== 'heading' || (level !== 'all' && node.attrs.level !== level)) continue
    if (collapse) closed.add(pos)
    else closed.delete(pos)
  }
  restoreHeadingFolds(view, [...closed])
}

// Use the clicked heading's actual boundary, including a saved end when
// the user has added text outside a closed section. Descend through markers
// but leave the independent outlines inside quotes and table cells alone.
export function subheadingFolds(state: EditorState, pos: number) {
  const current = folds.getState(state)
  const parent = current?.sections.get(pos)
  if (!current?.controls.headings || parent?.node.type.name !== 'heading') return
  const { body, end } = bounded(parent, current.ends)
  const children: Section[] = []
  let hasSubheading = false
  state.doc.nodesBetween(body, end, (node, at) => {
    if (at < body) return true
    if (node.type.name === 'heading' && node.attrs.level > parent.node.attrs.level) {
      hasSubheading = true
      const child = current.sections.get(at)
      if (child && child.body < end) children.push(child)
    }
    return outlineWrapper(node.type.name)
  })
  if (!hasSubheading) return
  const closed = new Set(current.closed)
  return { children, end,
    canExpand: closed.has(pos) || children.some(child => closed.has(child.pos)),
    canCollapse: children.some(child => !closed.has(child.pos)) }
}

export function setSubheadingFolds(view: EditorView, pos: number, collapse: boolean) {
  const group = subheadingFolds(view.state, pos)
  if (!group || !(collapse ? group.canCollapse : group.canExpand)) return
  const closed = new Set(readHeadingFolds(view.state))
  const ends = { ...readHeadingFoldEnds(view.state) }
  closed.delete(pos)
  for (const child of group.children) {
    if (collapse) {
      closed.add(child.pos)
      // Opening the parent must not let its last child absorb outside text.
      if ((ends[child.pos] ?? child.end) > group.end) ends[child.pos] = group.end
    } else closed.delete(child.pos)
  }
  const host = view.nodeDOM(pos)
  const anchor = host instanceof HTMLElement ? anchorFoldButton(host) : undefined
  restoreHeadingFolds(view, [...closed], ends)
  const updated = view.nodeDOM(pos)
  if (updated instanceof HTMLElement) anchor?.(updated)
}

// The heading menu leaves closed list branches and passages alone.
export function closedNonHeadingFolds(state: EditorState) {
  return readHeadingFolds(state).filter(pos => state.doc.nodeAt(pos)?.type.name !== 'heading')
}

function containsBody(section: Section, pos: number) {
  return pos >= section.body && pos < section.end
}

function selectionTouchesBody(section: Section, { selection }: EditorState) {
  return selection.ranges.some(({ $from, $to }) =>
    $from.pos === $to.pos ? containsBody(section, $from.pos) : $from.pos < section.end && $to.pos > section.body)
}

function changeFolds(view: EditorView, current: Folds, closed: number[], controls: FoldControls, ends = current.ends) {
  const { state } = view
  const tr = state.tr.setMeta(folds, { closed, controls, ends }).setMeta('addToHistory', false)
  if (closed.length) {
    const previous = new Set(hiddenHeadingSections(state).map(section => section.pos))
    const sections = activeSections(current.sections, closed, controls, ends)
    const hiddenSelection = sections.find(section => !previous.has(section.pos) && selectionTouchesBody(section, state))
    if (hiddenSelection) {
      const visible = sections.find(section => containsBody(section, hiddenSelection.pos)) ?? hiddenSelection
      tr.setSelection(TextSelection.create(state.doc, visible.caret))
    }
  }
  view.dispatch(tr)
}

export function setHeadingFoldingEnabled(view: EditorView, preferences: FoldPreferences | boolean) {
  const current = folds.getState(view.state)
  if (!current) return
  const { headings, lists, hover } = typeof preferences === 'boolean'
    ? { headings: preferences, lists: preferences, hover: current.controls.hover }
    : { headings: preferences.showHeadingFoldControls, lists: preferences.showListFoldControls, hover: preferences.foldControlsOnHover }
  if (current.controls.headings !== headings || current.controls.lists !== lists || current.controls.hover !== hover)
    changeFolds(view, current, current.closed, { headings, lists, hover })
}

export function restoreHeadingFolds(view: EditorView, positions: readonly number[], ends?: HeadingEnds) {
  const current = folds.getState(view.state)
  if (!current) return
  const wanted = new Set(positions)
  const closed = [...current.sections.keys()].filter(pos => wanted.has(pos))
  if (!samePositions(current.closed, closed) || ends && ends !== current.ends)
    changeFolds(view, current, closed, current.controls, ends && headingLimits(view.state.doc, current.sections, closed, ends))
}

export function revealHeadingPosition(view: EditorView, pos: number) {
  const current = folds.getState(view.state)
  if (current?.closed.length && hiddenHeadingSections(view.state).some(section => containsBody(section, pos))) {
    const closed = current.closed.filter(head => {
      const section = bounded(current.sections.get(head)!, current.ends)
      return !enabled(section, current.controls) || !containsBody(section, pos)
    })
    if (closed.length !== current.closed.length) restoreHeadingFolds(view, closed)
  }
}

function toggleWidget(section: Section, closed: boolean, name: string) {
  const item = section.node.type.name === 'listItem'
  const paragraph = section.node.type.name === 'paragraph'
  const className = item ? 'list-fold-toggle' : paragraph ? 'paragraph-fold-toggle' : 'heading-fold-toggle'
  const label = item ? (closed ? t('Expandir item:') : t('Recolher item:'))
    : paragraph ? (closed ? t('Expandir trecho:') : t('Recolher trecho:'))
    : (closed ? t('Expandir seção:') : t('Recolher seção:'))
  const anchor = item ? section.pos + section.node.nodeSize - 1 : section.caret
  return Decoration.widget(anchor, (view, getPos) => {
    const button = view.dom.ownerDocument.createElement('button')
    button.type = 'button'
    button.className = className
    button.contentEditable = 'false'
    button.title = label + ' ' + name
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-expanded', String(!closed))
    button.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault()
    })
    button.addEventListener('click', event => {
      event.preventDefault()
      const at = getPos()
      if (at === undefined) return
      const head = view.state.doc.resolve(at).before()
      const previous = readHeadingFolds(view.state)
      const focused = button === button.ownerDocument.activeElement
      const anchorButton = anchorFoldButton(button)
      restoreHeadingFolds(view, previous.includes(head) ? previous.filter(pos => pos !== head) : [...previous, head])
      const host = view.nodeDOM(head)
      const selector = item ? ':scope > .list-fold-toggle' : '.' + className
      const replacement = host instanceof Element && host.querySelector<HTMLElement>(selector)
      if (!replacement) return
      if (focused) replacement.focus({ preventScroll: true })
      anchorButton?.(replacement)
    })
    if (item) return button
    // Keep an inline box for caret coordinates beside the absolute button.
    // Let ProseMirror make the whole widget non-editable. Otherwise Chromium
    // can type into this ignored span instead of the empty heading.
    const wrapper = view.dom.ownerDocument.createElement('span')
    wrapper.append(button)
    return wrapper
  }, { key: className + '-' + closed + '-' + name, side: 1, marks: [], ignoreSelection: true, stopEvent: () => true })
}

function decorations(doc: PMNode, sections: Map<number, Section>, closed: number[], controls: FoldControls, ends?: HeadingEnds) {
  if (!controls.headings && !controls.lists) return DecorationSet.empty
  const hidden = new Set(closed)
  const result: Decoration[] = []
  let coveredUntil = -1
  for (const section of sections.values()) {
    if (section.pos < coveredUntil || !enabled(section, controls)) continue
    const item = section.node.type.name === 'listItem'
    const paragraph = section.node.type.name === 'paragraph'
    const name = item ? section.node.firstChild!.textContent.trim() || t('Item sem texto')
      : section.node.textContent.trim() || (paragraph ? t('Trecho sem texto') : t('Título sem texto'))
    if (paragraph) result.push(Decoration.node(section.pos, section.body, { class: 'paragraph-fold-section' }))
    else if (!item) result.push(Decoration.node(section.pos, section.body, { class: 'heading-fold-section', 'aria-label': name }))
    result.push(toggleWidget(section, hidden.has(section.pos), name))
    if (!hidden.has(section.pos)) continue
    // A visual branch can end inside a list, or continue outside its item.
    // Hide complete blocks only, keeping outdented siblings and their markers.
    const end = ends?.[section.pos] ?? section.end
    doc.nodesBetween(section.body, end, (node, pos) => {
      if (pos >= section.body && pos + node.nodeSize <= end) {
        result.push(Decoration.node(pos, pos + node.nodeSize, { class: 'heading-fold-hidden' }))
        return false
      }
      if (pos >= section.body && (node.type.name === 'listItem' || node.type.name === 'taskItem'))
        result.push(Decoration.node(pos, pos + node.nodeSize, { class: 'list-fold-hidden-head' }))
    })
    coveredUntil = end
  }
  return DecorationSet.create(doc, result)
}

// Most keystrokes only shift existing boundaries in the note. Let the view
// map its decorations without revisiting every unrelated block and table.
function inlineBodyEdit(tr: Transaction, previous: Folds) {
  return tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd ||
      !step.slice.content.content.every(node => node.isInline)) return false
    const from = tr.docs[i].resolve(step.from)
    if (!from.parent.inlineContent || from.parent.type.name === 'heading' || !from.sameParent(tr.docs[i].resolve(step.to))) return false
    // Refresh the control's accessible label when editing a parent. Typing
    // within a leaf only affects the outline if a blank line appears or goes.
    const parent = from.node(-1)
    const index = from.index(-1)
    if (from.parent.attrs.foldGroup && (i > 0 || previous.sections.has(from.before()))) return false
    if (index === 0 && parent.type.name === 'listItem' &&
        (i > 0 || previous.sections.has(from.before(-1)))) return false
    const after = (tr.docs[i + 1] ?? tr.doc).resolve(step.from)
    if (!from.parent.content.size || !after.parent.content.size) return false
    return firstBlankOutlineLine(from.parent, parent, index) === firstBlankOutlineLine(after.parent, after.node(-1), index)
  })
}

function updateFolds(tr: Transaction, previous: Folds): Folds {
  const requested: Pick<Folds, 'closed' | 'controls' | 'ends'> | undefined = tr.getMeta(folds)
  if (!tr.docChanged) {
    if (!requested) return previous
    const ends = headingLimits(tr.doc, previous.sections, requested.closed, requested.ends)
    return { ...previous, ...requested, ends,
      decorations: decorations(tr.doc, previous.sections, requested.closed, requested.controls, ends) }
  }
  if (inlineBodyEdit(tr, previous)) {
    if (!previous.sections.size) return previous
    const sections = new Map<number, Section>()
    for (const section of previous.sections.values()) {
      const pos = tr.mapping.map(section.pos)
      sections.set(pos, { node: tr.doc.nodeAt(pos)!, pos, caret: tr.mapping.map(section.caret),
        body: tr.mapping.map(section.body), end: tr.mapping.map(section.end, -1) })
    }
    const closed = previous.closed.map(pos => tr.mapping.map(pos))
    const ends = previous.ends && Object.fromEntries(Object.entries(previous.ends)
      .map(([pos, end]) => [tr.mapping.map(Number(pos)), tr.mapping.map(end, -1)]))
    return { controls: previous.controls, sections, ends, closed: samePositions(previous.closed, closed) ? previous.closed : closed,
      decorations: previous.decorations.map(tr.mapping, tr.doc) }
  }

  const sections = indexSections(tr.doc)
  const targets = mapFoldPositions(tr, previous.closed, sections)
  const wanted = new Set(targets)
  let ends = mapLimits(tr, previous.sections, previous.closed, previous.ends, sections, targets)
  for (const step of tr.steps) {
    if (!(step instanceof FoldTransfer) || !step.inserting) continue
    const added = Object.keys(step.ends).map(Number)
    const limits = headingLimits(tr.doc, sections, added, step.ends)
    for (const pos of added) {
      const section = sections.get(pos)
      // Never hide a neighbour that was already present at the destination.
      if (section && (section.end <= step.ends[pos] || limits?.[pos])) wanted.add(pos)
    }
    if (limits) ends = { ...ends, ...limits }
  }
  const positions = [...sections.keys()].filter(pos => wanted.has(pos))
  const closed = samePositions(previous.closed, positions) ? previous.closed : positions
  return { controls: previous.controls, sections, closed, ends,
    decorations: decorations(tr.doc, sections, closed, previous.controls, ends) }
}

/** Batch edits to closed notes have no view or plugin to move their folds. */
export function mapHeadingFoldEnds(tr: Transaction, ends?: HeadingEnds, closed: readonly number[] = Object.keys(ends ?? {}).map(Number)) {
  if (!closed.length) return
  const sections = indexSections(tr.doc)
  return mapLimits(tr, indexSections(tr.before), closed, ends, sections, mapFoldPositions(tr, closed, sections))
}

export function mapHeadingFolds(tr: Transaction, closed: readonly number[], sections = indexSections(tr.doc)) {
  const mapped = new Set(mapFoldPositions(tr, closed, sections))
  return [...sections.keys()].filter(pos => mapped.has(pos))
}

export function mapFoldPositions(tr: Transaction, closed: readonly number[], sections = indexSections(tr.doc)) {
  const movedPositions = new Map<number, number>()
  for (const step of tr.steps) {
    if (step instanceof FoldMove) step.before.forEach((pos, index) => movedPositions.set(pos, step.after[index]))
  }
  let movedHeads: Map<PMNode, number> | undefined
  return closed.map(pos => {
    if (pos < 0 || pos >= tr.before.content.size) return -1
    const movedPos = movedPositions.get(pos)
    if (movedPos !== undefined && sections.has(movedPos)) return movedPos
    const target = tr.mapping.mapResult(pos, 1)
    if (!target.deleted && sections.has(target.pos)) return target.pos
    // Sorting or moving a range replaces whole blocks. Follow the actual
    // immutable head, even when another line has identical text.
    const source = tr.before.nodeAt(pos)
    if (!source || !['heading', 'listItem', 'paragraph'].includes(source.type.name)) return -1
    movedHeads ??= new Map([...sections.values()].map(({ node, pos }) =>
      [node.type.name === 'listItem' ? node.firstChild! : node, pos]))
    const moved = movedHeads.get(source.type.name === 'listItem' ? source.firstChild! : source)
    if (moved !== undefined) return moved
    const renamed = sections.get(target.pos)
    if (renamed?.node.content === source.content) return renamed.pos
    // A list item and its leading heading share one arrow. Changing the
    // block type can transfer the arrow to the other node, one token away.
    if (source.type.name === 'heading') {
      const item = sections.get(target.pos - 1)
      if (item?.node.type.name === 'listItem' && item.node.firstChild?.content === source.content)
        return item.pos
    } else if (source.type.name === 'listItem') {
      const heading = sections.get(target.pos + 1)
      if (heading?.node.type.name === 'heading' && heading.node.content === source.firstChild?.content)
        return heading.pos
    }
    return -1
  })
}

// Reveal the text a boundary deletion would join before modifying it.
export function revealBeforeDelete(view: EditorView, backward: boolean) {
  const { selection } = view.state
  const current = folds.getState(view.state)!
  const cursor = selection instanceof TextSelection && selection.$cursor
  if (!current.closed.length || !cursor) return false
  if (cursor.parentOffset !== (backward ? 0 : cursor.parent.content.size)) return false
  const boundaries = new Set<number>()
  if (backward) {
    for (let depth = cursor.depth; depth > 0; depth--) {
      boundaries.add(cursor.before(depth))
      if (cursor.index(depth - 1) !== 0) break
    }
  }
  const head = hiddenHeadingSections(view.state).find(section =>
    backward ? boundaries.has(section.end) : cursor.pos === section.caret)?.pos
  if (head === undefined) return false
  restoreHeadingFolds(view, current.closed.filter(pos => pos !== head))
  return true
}

export const HeadingFolding = Extension.create({
  name: 'folioHeadingFolding',
  priority: 1160,
  addProseMirrorPlugins: () => [new Plugin<Folds>({
    key: folds,
    state: {
      init: (_, state) => {
        const sections = indexSections(state.doc)
        const controls = { headings: true, lists: true, hover: false }
        return { controls, sections, closed: empty, decorations: decorations(state.doc, sections, empty, controls) }
      },
      apply: updateFolds,
    },
    props: {
      attributes(state): Record<string, string> {
        return folds.getState(state)?.controls.hover ? { 'data-fold-on-hover': 'true' } : {}
      },
      decorations: state => folds.getState(state)?.decorations,
      handleKeyDown(view, event) {
        if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey &&
            !event.defaultPrevented && !event.isComposing && !view.composing && view.editable && event.target === view.dom) {
          const { selection } = view.state
          const cursor = selection instanceof TextSelection && selection.$cursor
          if (cursor && cursor.parent.type.name === 'heading' &&
              (!cursor.parentOffset || cursor.parentOffset === cursor.parent.content.size)) {
            const section = hiddenHeadingSections(view.state).find(s => s.pos === cursor.before())
            if (section) return insertBesideHeading(view, section, !cursor.parentOffset)
          }
        }
        if (event.shiftKey && event.key.startsWith('Arrow'))
          return extendAcrossFold(view, event, hiddenHeadingSections(view.state))
        return false
      },
    },
    appendTransaction(transactions, _before, state) {
      const current = folds.getState(state)!
      if (!current.closed.length || !transactions.some(tr => tr.docChanged || tr.selectionSet)) return null
      // Keep branches closed for copying or moving a visible range. A caret
      // or a range entirely inside the invisible gap still needs a target.
      const { selection } = state
      const hidden = hiddenHeadingSections(state)
      if (!hidden.some(section => selectionTouchesBody(section, state))) return null
      // Paste and redo normally put the caret at the last inserted block.
      // If it is hidden, leave the caret on the visible heading instead.
      if ((selection.empty || selection instanceof NodeSelection) &&
          transactions.some(tr => tr.steps.some(step => step instanceof FoldTransfer))) {
        const visible = hidden.find(section => selectionTouchesBody(section, state))!
        return state.tr.setSelection(TextSelection.create(state.doc, visible.caret)).setMeta('addToHistory', false)
      }
      if (transactions.some(tr => tr.getMeta('pointer')) && !transactions.some(tr => tr.docChanged)) {
        const correction = foldPointerSelection(state, hidden)
        if (correction !== undefined) return correction
      }
      // A list inside a closed heading can extend past its parent's saved
      // end after a diagonal move. Its inactive fold must survive undo.
      const active = new Map(hidden.map(section => [section.pos, section]))
      const closed = current.closed.filter(head => {
        const section = active.get(head)
        if (!section) return true
        if (!selection.empty) {
          const start = foldTextStart(section)
          if (selection.from <= start || selection.from < section.caret || selection.to > section.end + 1) return true
        }
        return !selectionTouchesBody(section, state)
      })
      return closed.length < current.closed.length ? state.tr.setMeta(folds, {
        closed, controls: current.controls, ends: current.ends,
      }).setMeta('addToHistory', false) : null
    },
  })],
})
