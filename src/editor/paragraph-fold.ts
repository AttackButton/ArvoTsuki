import { Extension } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { isLibraryId } from '../shared/note-link'
import { selectedLines } from './line-selection'

// A group is local to consecutive siblings. Never bridge a heading, a list,
// a table cell boundary, or a gap left by a disjoint selection.
function target(state: EditorState) {
  const { doc, selection } = state
  if (!(selection instanceof TextSelection || selection instanceof AllSelection)) return null
  const lines = [...selectedLines(state)].sort((a, b) => a - b)
  if (!lines.length) return null
  const start = doc.resolve(lines[0])
  const parent = start.parent
  if (parent.type.name === 'listItem' || parent.type.name === 'taskItem') return null
  if (selection instanceof AllSelection && (parent !== doc || lines.length !== doc.childCount)) return null
  const first = start.index()
  let pos = start.pos
  let group: string | null = null
  for (let i = 0; i < lines.length; i++) {
    const index = first + i
    const node = parent.maybeChild(index)
    if (lines[i] !== pos || node?.type.name !== 'paragraph') return null
    const id = node.attrs.foldGroup
    // A lone paragraph left after editing has no fold and can be regrouped.
    const active = id && (parent.maybeChild(index - 1)?.attrs.foldGroup === id ||
      parent.maybeChild(index + 1)?.attrs.foldGroup === id) ? id : null
    if (i && group !== active) return null
    group = active
    pos += node.nodeSize
  }
  if (!group) return lines.length > 1 ? { action: 'create' as const, lines } : null

  let left = first, right = first + lines.length
  while (left > 0 && parent.child(left - 1).attrs.foldGroup === group) left--
  while (parent.maybeChild(right)?.attrs.foldGroup === group) right++
  const members: number[] = []
  pos = start.posAtIndex(left)
  for (let i = left; i < right; i++) {
    members.push(pos)
    pos += parent.child(i).nodeSize
  }
  return { action: 'remove' as const, lines: members }
}

export function paragraphFoldAction(state: EditorState) {
  return target(state)?.action ?? null
}

export function applyParagraphFold(view: EditorView) {
  if (!view.editable) return false
  const range = target(view.state)
  if (!range) return false
  const id = range.action === 'create' ? crypto.randomUUID() : null
  const tr = closeHistory(view.state.tr)
  for (const pos of range.lines) tr.setNodeAttribute(pos, 'foldGroup', id)
  view.dispatch(tr)
  return true
}

export const ParagraphFolding = Extension.create({
  name: 'folioParagraphFolding',
  addGlobalAttributes: () => [{
    types: ['paragraph'],
    attributes: {
      foldGroup: {
        default: null,
        parseHTML: el => isLibraryId(el.dataset.foldGroup) ? el.dataset.foldGroup.toLowerCase() : null,
        renderHTML: attrs => attrs.foldGroup ? { 'data-fold-group': attrs.foldGroup } : {},
      },
    },
  }],
  addProseMirrorPlugins: () => [new Plugin({
    props: {
      // Pasting next to the original must not extend it or join two copies.
      transformPasted(slice) {
        const ids = new Map<string, string>()
        function copy(node: PMNode): PMNode {
          const id = node.attrs.foldGroup
          if (id) {
            if (!ids.has(id)) ids.set(id, crypto.randomUUID())
            return node.type.create({ ...node.attrs, foldGroup: ids.get(id) }, node.content, node.marks)
          }
          if (node.isLeaf || node.inlineContent) return node
          return node.copy(Fragment.fromArray(node.content.content.map(copy)))
        }
        const nodes = slice.content.content.map(copy)
        return ids.size ? new Slice(Fragment.fromArray(nodes), slice.openStart, slice.openEnd) : slice
      },
    },
    appendTransaction(transactions, _before, state) {
      // Split inside the range with the same attributes. Enter just outside
      // either end creates ordinary prose, in the same undo event as the split.
      const fix = state.tr
      transactions.forEach((tr, t) => {
        if (!tr.docChanged || isHistoryTransaction(tr)) return
        tr.steps.forEach((step, i) => {
          if (!(step instanceof ReplaceStep) || step.from !== step.to || step.slice.size !== 2 ||
              step.slice.openStart !== 1 || step.slice.openEnd !== 1) return
          const at = tr.docs[i].resolve(step.from)
          const id = at.parent.attrs.foldGroup
          if (!id) return
          const parent = at.node(-1), index = at.index(-1)
          let pos: number
          if (!at.parentOffset && parent.maybeChild(index - 1)?.attrs.foldGroup !== id) pos = at.before()
          else if (at.parentOffset === at.parent.content.size && parent.maybeChild(index + 1)?.attrs.foldGroup !== id)
            pos = step.from + 1
          else return
          pos = tr.mapping.slice(i + 1).map(pos)
          for (let j = t + 1; j < transactions.length; j++) pos = transactions[j].mapping.map(pos)
          const blank = state.doc.nodeAt(pos)
          if (blank && blank.attrs.foldGroup === id && !blank.content.size) fix.setNodeAttribute(pos, 'foldGroup', null)
        })
      })
      return fix.docChanged ? fix : null
    },
  })],
})
