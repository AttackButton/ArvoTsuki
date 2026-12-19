import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep, type Step } from '@tiptap/pm/transform'

interface PendingTaskPrefix {
  bulletDoc: Node
  bulletPos: number
  originalPos: number
  undoMarker: Step[]
}

const pending = new PluginKey<PendingTaskPrefix | null>('folioTypedTaskPrefix')

/** A completed "- " acts immediately. Keep just its marker edits reversible
 * while the user can still complete a checkbox at the same caret. */
export function rememberTaskPrefix(tr: Transaction, firstMarkerStep: number, originalPos: number) {
  const undoMarker = tr.steps.slice(firstMarkerStep).map((step, i) => step.invert(tr.docs[firstMarkerStep + i])).reverse()
  tr.setMeta(pending, { bulletDoc: tr.doc, bulletPos: tr.selection.from, originalPos, undoMarker })
}

/** Called after the checkbox rule has removed its text from the input transaction. */
export function restoreTaskPrefix(state: EditorState, tr: Transaction) {
  const prefix = pending.getState(state)
  if (!prefix || tr.selection.from !== prefix.bulletPos || !tr.doc.eq(prefix.bulletDoc)) return
  const marks = tr.storedMarks
  for (const step of prefix.undoMarker) tr.step(step)
  tr.setSelection(TextSelection.create(tr.doc, prefix.originalPos))
  if (marks) tr.setStoredMarks(marks)
}

export const TypedTaskPrefix = Extension.create({
  name: 'typedTaskPrefix',
  addProseMirrorPlugins() {
    return [new Plugin<PendingTaskPrefix | null>({
      key: pending,
      state: {
        init: () => null,
        apply(tr, previous, state) {
          const started = tr.getMeta(pending) as PendingTaskPrefix | undefined
          if (started) return started
          if (!previous || tr.getMeta('blur') || !tr.selection.empty) return null
          if (!tr.docChanged) return tr.selection.eq(state.selection) ? previous : null
          const step = tr.steps[0]
          if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) ||
              step.from !== step.to || step.from !== state.selection.from ||
              tr.selection.from !== step.from + step.slice.size) return null
          const length = tr.selection.from - previous.bulletPos
          if (length < 1 || length > 4) return null
          const typed = tr.doc.textBetween(previous.bulletPos, tr.selection.from, '\n', '\ufffc')
          return /^\[[ xX\u00a0]?(?:\][ \u00a0]?)?$/.test(typed) ? previous : null
        },
      },
    })]
  },
})
