import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import type { Fragment, Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import type { Preferences } from '../shared/api'
import { pickedLinePositions } from './line-selection'
import { pending } from './pending-list'

export type LeadingSpacePreferences = Pick<Preferences,
  'preventHeadingLeadingSpaces' | 'preventBulletLeadingSpaces' | 'preventNumberLeadingSpaces'>

// A marker belongs to the first block only, never to a continuation paragraph.
function marker(at: ResolvedPos) {
  return at.depth >= 3 && at.index(-1) === 0 && at.node(-1).type.name === 'listItem'
    ? at.node(-2).type.name : undefined
}

function protectedStart(at: ResolvedPos, prefs: LeadingSpacePreferences, kind = marker(at)) {
  return (at.parent.type.name === 'heading' && prefs.preventHeadingLeadingSpaces) ||
    (kind === 'bulletList' && prefs.preventBulletLeadingSpaces) ||
    (kind === 'orderedList' && prefs.preventNumberLeadingSpaces)
}

// Count across inline formatting boundaries, stopping at tabs, hard breaks,
// inline objects and the first character that is not an ordinary space or NBSP.
function prefixLength(block: PMNode) {
  let count = 0
  for (const child of block.content.content) {
    if (!child.isText) break
    const length = child.text!.match(/^[ \u00a0]+/)?.[0].length ?? 0
    count += length
    if (length < child.nodeSize) break
  }
  return count
}

function role(at: ResolvedPos) {
  return (at.parent.attrs.level ?? 0) + '/' + (marker(at) ?? '')
}

function editedStarts(change: Transaction, prefs: LeadingSpacePreferences, visit: (start: number) => void) {
  const range = change.changedRange()
  if (!range) return
  const { from, to } = range
  const { before, doc } = change
  const first = doc.resolve(from)
  if (first.parent.isTextblock && first.sameParent(doc.resolve(to))) {
    if (protectedStart(first, prefs)) visit(first.start())
    return
  }

  // Rebuilding a list can replace the entire branch. A sibling travelling
  // with the same immutable content and role is not an edit to that sibling.
  const unchanged = new Map<Fragment, string>()
  before.nodesBetween(from, to + before.content.size - doc.content.size, (node, pos) => {
    if (!node.isTextblock) return true
    if (prefixLength(node)) unchanged.set(node.content, role(before.resolve(pos + 1)))
    return false
  })
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (prefixLength(node)) {
      const at = doc.resolve(pos + 1)
      if (protectedStart(at, prefs) && unchanged.get(node.content) !== role(at)) visit(pos + 1)
    }
    return false
  })
}

export function leadingSpaces(preferences: () => LeadingSpacePreferences | undefined) {
  return new Plugin({
    props: {
      handleTextInput(view, from, _to, text) {
        if (!/^[ \u00a0]+$/.test(text)) return false
        const prefs = preferences()
        const at = view.state.doc.resolve(from)
        if (!prefs || at.parentOffset !== 0) return false
        return protectedStart(at, prefs, pending.getState(view.state)?.kind)
      },
      handlePaste(view, _event, slice) {
        // A paste immediately after a typed prefix must undo independently
        // of the conversion that created the heading or marker.
        const prefs = preferences()
        const { $from } = view.state.selection
        if (prefs && slice.size && !$from.parentOffset && protectedStart($from, prefs, pending.getState(view.state)?.kind))
          view.dispatch(closeHistory(view.state.tr))
        return false
      },
    },
    appendTransaction(transactions, _old, state) {
      const prefs = preferences()
      if (!prefs || !(prefs.preventHeadingLeadingSpaces || prefs.preventBulletLeadingSpaces ||
        prefs.preventNumberLeadingSpaces)) return
      const starts = new Set<number>()
      transactions.forEach((change, i) => {
        const root = change.getMeta('appendedTransaction') ?? change
        // Undo must restore spaces exactly. Split panes already receive the
        // normalized steps from the originating editor.
        if (!change.docChanged || isHistoryTransaction(root) || root.getMeta('addToHistory') === false ||
            root.getMeta('preventUpdate') !== undefined) return
        editedStarts(change, prefs, start => {
          for (let j = i + 1; j < transactions.length; j++) start = transactions[j].mapping.map(start, -1)
          starts.add(start)
        })
      })
      if (!starts.size) return
      const tr = state.tr
      for (const start of [...starts].sort((a, b) => b - a)) {
        const at = state.doc.resolve(start)
        if (at.parentOffset || !protectedStart(at, prefs)) continue
        const count = prefixLength(at.parent)
        if (count) tr.delete(start, start + count)
      }
      if (!tr.docChanged) return
      if (pickedLinePositions(state).length)
        tr.setSelection(state.selection.getBookmark().map(tr.mapping).resolve(tr.doc))
      return tr.setStoredMarks(state.storedMarks)
    },
  })
}
