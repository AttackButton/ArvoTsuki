import { Extension } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { isLibraryId } from '../shared/note-link'

// Older notes can still contain data-fold-group. Preserve their metadata
// on edits and keep pasted copies independent, without hiding any text.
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
