import type { Editor } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node, Slice } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Step, StepResult, type Mappable } from '@tiptap/pm/transform'
import { outdentingSuggestion, pending, suggestAfterIndent } from './pending-list'

type Preview = NonNullable<ReturnType<typeof pending.getState>>
interface IndentPoint {
  pos: number
  line: Node
  outdenting: boolean
  preview?: { value: Preview; context: Slice }
}

function point(source: EditorState | Transaction, outdenting: boolean, value?: Preview | null): IndentPoint {
  const { $head } = source.selection
  const preview = value && { value, context: source.doc.slice(value.wrap.from, value.wrap.to) }
  return { pos: $head.pos, line: $head.parent, outdenting, preview: preview || undefined }
}

// History inverts steps, discarding the original transaction's metadata.
// Keep the intent with the indent itself so native undo/redo and the app's
// shortcuts can both restore the preview without creating another undo event.
class IndentHistoryStep extends Step {
  constructor(readonly before?: IndentPoint, readonly after?: IndentPoint) { super() }
  apply(doc: Node) { return StepResult.ok(doc) }
  invert() { return new IndentHistoryStep(this.after, this.before) }
  map(mapping: Mappable) {
    // If an intervening edit moved an endpoint, rebuild at history's
    // restored selection rather than reusing absolute positions in a wrap.
    if ([this.before, this.after].some(p => p && mapping.mapResult(p.pos).pos !== p.pos))
      return new IndentHistoryStep()
    return this
  }
  toJSON() { return { stepType: 'folioIndentHistory' } }
  static fromJSON() { return new IndentHistoryStep() }
}
Step.jsonID('folioIndentHistory', IndentHistoryStep)

export function recordSuggestedIndent(state: EditorState, tr: Transaction): Transaction {
  const marks = tr.storedMarks
  const before = point(state, !!outdentingSuggestion.getState(state), pending.getState(state))
  const after = point(tr, !!tr.getMeta(outdentingSuggestion), tr.getMeta(pending))
  return tr.step(new IndentHistoryStep(before, after)).setStoredMarks(marks)
}

export function indentHistoryPlugin(editor: Editor) {
  return new Plugin({
    appendTransaction(transactions, _old, state) {
      const history = transactions.find(isHistoryTransaction)
      const step = history?.steps.findLast(step => step instanceof IndentHistoryStep)
      if (!step) return null
      const tr = state.tr
      const target = step.after
      if (target && target.pos <= tr.doc.content.size && tr.doc.resolve(target.pos).parent.eq(target.line)) {
        if (!tr.selection.empty || tr.selection.head !== target.pos)
          tr.setSelection(TextSelection.create(tr.doc, target.pos)).setStoredMarks(state.storedMarks)
        const preview = target.preview
        tr.setMeta(outdentingSuggestion, target.outdenting)
        if (preview && preview.value.wrap.to <= tr.doc.content.size &&
            tr.doc.slice(preview.value.wrap.from, preview.value.wrap.to).eq(preview.context))
          return tr.setMeta(pending, preview.value)
        if (target.outdenting) return preview ? suggestAfterIndent(editor, tr, false) : tr.setMeta(pending, null)
      }
      return suggestAfterIndent(editor, tr)
    },
  })
}
