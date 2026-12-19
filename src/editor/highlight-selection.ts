import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep } from '@tiptap/pm/transform'
import { pickedLinePositions } from './line-selection'

/** Keep the caret change in the same undo event as the new color. */
export function finishHighlight(tr: Transaction, selection: Selection, firstStep = 0) {
  if (!(selection instanceof TextSelection) || selection.empty || pickedLinePositions({ selection }).length) return
  const highlight = tr.doc.type.schema.marks.highlight
  // Toggling off an existing color or skipping unsupported text leaves the range intact.
  if (!tr.steps.some((step, i) => i >= firstStep && step instanceof AddMarkStep && step.mark.type === highlight)) return
  closeHistory(tr).setSelection(TextSelection.create(tr.doc, selection.to)).removeStoredMark(highlight)
}
