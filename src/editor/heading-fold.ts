import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

interface Section {
  node: PMNode
  pos: number
  body: number
  end: number
}

interface Folds {
  enabled: boolean
  sections: Map<number, Section>
  closed: number[]
  decorations: DecorationSet
}

const folds = new PluginKey<Folds>('folioHeadingFolds')
const empty: number[] = []

/** Each block container has its own outline. A heading inside a quote, list
 * item or table cell ends at the latest at that container's closing token. */
function indexSections(doc: PMNode) {
  const sections = new Map<number, Section>()
  function visit(parent: PMNode, start: number) {
    const stack: Section[] = []
    parent.forEach((node, offset, i) => {
      const pos = start + offset
      if (node.type.name === 'heading') {
        while (stack.length && stack.at(-1)!.node.attrs.level >= node.attrs.level) stack.pop()!.end = pos
        const next = parent.maybeChild(i + 1)
        if (next && (next.type.name !== 'heading' || next.attrs.level > node.attrs.level)) {
          const section = { node, pos, body: pos + node.nodeSize, end: start + parent.content.size }
          sections.set(pos, section)
          stack.push(section)
        }
      } else if (!node.isLeaf && !node.inlineContent) visit(node, pos + 1)
    })
  }
  visit(doc, 0)
  return sections
}

function samePositions(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((pos, i) => pos === b[i])
}

export function readHeadingFolds(state: EditorState): number[] {
  return folds.getState(state)?.closed ?? empty
}

export function headingSectionEnd(state: EditorState, pos: number) {
  return folds.getState(state)?.sections.get(pos)?.end
}

export function hiddenHeadingSections(state: EditorState) {
  const current = folds.getState(state)
  return current?.enabled ? current.closed.map(pos => current.sections.get(pos)!) : []
}

export function headingSectionsFromLevel(state: EditorState, minLevel: number): number[] {
  const sections = folds.getState(state)?.sections
  return sections ? [...sections.values()].filter(section => section.node.attrs.level >= minLevel).map(section => section.pos) : []
}

function containsBody(section: Section, pos: number) {
  return pos >= section.body && pos < section.end
}

function changeFolds(view: EditorView, current: Folds, closed: number[], enabled: boolean) {
  const { state } = view
  const tr = state.tr.setMeta(folds, { closed, enabled }).setMeta('addToHistory', false)
  if (enabled) {
    const previous = new Set(current.enabled ? current.closed : [])
    const sections = closed.map(pos => current.sections.get(pos)!)
    const hiddenSelection = sections.find(section =>
      !previous.has(section.pos) && state.selection.ranges.some(({ $from, $to }) =>
        $from.pos === $to.pos ? containsBody(section, $from.pos) : $from.pos < section.end && $to.pos > section.body))
    if (hiddenSelection) {
      const visible = sections.find(section => containsBody(section, hiddenSelection.pos)) ?? hiddenSelection
      tr.setSelection(TextSelection.create(state.doc, visible.body - 1))
    }
  }
  view.dispatch(tr)
}

export function setHeadingFoldingEnabled(view: EditorView, enabled: boolean) {
  const current = folds.getState(view.state)
  if (current && current.enabled !== enabled) changeFolds(view, current, current.closed, enabled)
}

export function restoreHeadingFolds(view: EditorView, positions: readonly number[]) {
  const current = folds.getState(view.state)
  if (!current) return
  const wanted = new Set(positions)
  const closed = [...current.sections.keys()].filter(pos => wanted.has(pos))
  if (!samePositions(current.closed, closed)) changeFolds(view, current, closed, current.enabled)
}

export function revealHeadingPosition(view: EditorView, pos: number) {
  const current = folds.getState(view.state)
  if (current?.enabled && current.closed.length) {
    const closed = current.closed.filter(head => !containsBody(current.sections.get(head)!, pos))
    if (closed.length !== current.closed.length) restoreHeadingFolds(view, closed)
  }
}

function toggleWidget(section: Section, closed: boolean, name: string) {
  return Decoration.widget(section.body - 1, (view, getPos) => {
    const button = view.dom.ownerDocument.createElement('button')
    button.type = 'button'
    button.className = 'heading-fold-toggle'
    button.contentEditable = 'false'
    button.title = (closed ? t('Expandir seção:') + ' ' : t('Recolher seção:') + ' ') + name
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
      restoreHeadingFolds(view, previous.includes(head) ? previous.filter(pos => pos !== head) : [...previous, head])
      if (focused) {
        const heading = view.nodeDOM(head)
        if (heading instanceof Element) heading.querySelector<HTMLElement>('.heading-fold-toggle')?.focus({ preventScroll: true })
      }
    })
    // An uneditable element at the very end of a textblock makes ProseMirror
    // insert a synthetic IMG in Chromium. Keep only the actual button
    // uneditable so attachment actions see the note's real images.
    const wrapper = view.dom.ownerDocument.createElement('span')
    wrapper.append(button)
    return wrapper
  }, { key: 'heading-fold-' + closed + '-' + name, raw: true, side: 1, marks: [], ignoreSelection: true, stopEvent: () => true })
}

function decorations(doc: PMNode, sections: Map<number, Section>, closed: number[]) {
  const hidden = new Set(closed)
  const result: Decoration[] = []
  let coveredUntil = -1
  for (const section of sections.values()) {
    if (section.pos < coveredUntil) continue
    const name = section.node.textContent.trim() || t('Título sem texto')
    result.push(Decoration.node(section.pos, section.body, { class: 'heading-fold-section', 'aria-label': name }),
      toggleWidget(section, hidden.has(section.pos), name))
    if (!hidden.has(section.pos)) continue
    const at = doc.resolve(section.body)
    let pos = section.body
    for (let i = at.index(); pos < section.end; i++) {
      const end = pos + at.parent.child(i).nodeSize
      result.push(Decoration.node(pos, end, { class: 'heading-fold-hidden' }))
      pos = end
    }
    coveredUntil = section.end
  }
  return DecorationSet.create(doc, result)
}

// Most keystrokes only shift existing boundaries in the note. Let the view
// map its decorations without revisiting every unrelated block and table.
function inlineBodyEdit(tr: Transaction) {
  return tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd ||
      !step.slice.content.content.every(node => node.isInline)) return false
    const from = tr.docs[i].resolve(step.from)
    return from.parent.inlineContent && from.parent.type.name !== 'heading' && from.sameParent(tr.docs[i].resolve(step.to))
  })
}

function updateFolds(tr: Transaction, previous: Folds): Folds {
  const requested: Pick<Folds, 'closed' | 'enabled'> | undefined = tr.getMeta(folds)
  if (!tr.docChanged) {
    return requested ? { ...previous, ...requested, decorations: requested.enabled ?
      decorations(tr.doc, previous.sections, requested.closed) : DecorationSet.empty } : previous
  }
  if (inlineBodyEdit(tr)) {
    if (!previous.sections.size) return previous
    const sections = new Map<number, Section>()
    for (const section of previous.sections.values()) {
      const pos = tr.mapping.map(section.pos)
      sections.set(pos, { node: section.node, pos, body: pos + section.node.nodeSize, end: tr.mapping.map(section.end, -1) })
    }
    const closed = previous.closed.map(pos => tr.mapping.map(pos))
    return { enabled: previous.enabled, sections, closed: samePositions(previous.closed, closed) ? previous.closed : closed,
      decorations: previous.decorations.map(tr.mapping, tr.doc) }
  }

  const sections = indexSections(tr.doc)
  const positions = mapHeadingFolds(tr, previous.closed, sections)
  const closed = samePositions(previous.closed, positions) ? previous.closed : positions
  return { enabled: previous.enabled, sections, closed,
    decorations: previous.enabled ? decorations(tr.doc, sections, closed) : DecorationSet.empty }
}

/** Batch edits to closed notes have no view or plugin to move their folds. */
export function mapHeadingFolds(tr: Transaction, closed: readonly number[], sections = indexSections(tr.doc)) {
  const mapped = new Set<number>()
  let movedHeadings: Map<PMNode, number> | undefined
  for (const pos of closed) {
    if (pos < 0 || pos >= tr.before.content.size) continue
    const target = tr.mapping.mapResult(pos, 1)
    if (!target.deleted && sections.has(target.pos)) {
      mapped.add(target.pos)
    } else {
      // Sorting or moving a range replaces whole blocks. Follow the actual
      // immutable heading, even when another heading has identical text.
      const source = tr.before.nodeAt(pos)
      if (source?.type.name !== 'heading') continue
      movedHeadings ??= new Map([...sections.values()].map(section => [section.node, section.pos]))
      const moved = movedHeadings.get(source)
      if (moved !== undefined) mapped.add(moved)
      else {
        const renamed = sections.get(target.pos)
        if (renamed?.node.content === source.content) mapped.add(renamed.pos)
      }
    }
  }
  return [...sections.keys()].filter(pos => mapped.has(pos))
}

// Reveal the text a boundary deletion would join before modifying it.
function revealBeforeDelete(view: EditorView, backward: boolean) {
  const { selection } = view.state
  const current = folds.getState(view.state)!
  const cursor = selection instanceof TextSelection && selection.$cursor
  if (!current.enabled || !current.closed.length || !cursor) return false
  if (cursor.parentOffset !== (backward ? 0 : cursor.parent.content.size)) return false
  const boundaries = new Set<number>()
  if (backward) {
    for (let depth = cursor.depth; depth > 0; depth--) {
      boundaries.add(cursor.before(depth))
      if (cursor.index(depth - 1) !== 0) break
    }
  }
  const head = current.closed.find(pos => {
    const section = current.sections.get(pos)!
    return backward ? boundaries.has(section.end) : cursor.pos === section.body - 1
  })
  if (head === undefined) return false
  restoreHeadingFolds(view, current.closed.filter(pos => pos !== head))
  return true
}

export const HeadingFolding = Extension.create({
  name: 'folioHeadingFolding',
  priority: 1150,
  addProseMirrorPlugins: () => [new Plugin<Folds>({
    key: folds,
    state: {
      init: (_, state) => {
        const sections = indexSections(state.doc)
        return { enabled: true, sections, closed: empty, decorations: decorations(state.doc, sections, empty) }
      },
      apply: updateFolds,
    },
    props: {
      decorations: state => folds.getState(state)?.decorations,
      handleKeyDown: (view, event) => !event.isComposing && (event.key === 'Backspace' || event.key === 'Delete') &&
        revealBeforeDelete(view, event.key === 'Backspace'),
    },
    appendTransaction(transactions, _before, state) {
      const current = folds.getState(state)!
      if (!current.enabled || !current.closed.length || !transactions.some(tr => tr.docChanged || tr.selectionSet)) return null
      // Enter, undo, or a programmatic jump may put the caret inside a fold.
      const pos = state.selection.head
      const closed = current.closed.filter(head => !containsBody(current.sections.get(head)!, pos))
      return closed.length < current.closed.length ? state.tr.setMeta(folds, { closed, enabled: true }).setMeta('addToHistory', false) : null
    },
  })],
})
