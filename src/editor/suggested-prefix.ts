import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep, StepMap, type Step } from '@tiptap/pm/transform'

interface SuggestedPrefix {
  start: number
  marker: string
  undoNumbering: Step[]
}

export const suggestedPrefix = new PluginKey<SuggestedPrefix | null>('folioSuggestedPrefix')

// A Roman numeral can span fifteen letters plus its punctuation.
function couldBeMarker(tr: Transaction) {
  const { $from } = tr.selection
  return tr.selection.empty && $from.parentOffset <= 16 &&
    /^(?:\d{1,9}\.?|[a-z][.)]?|[ivxlcdm]{1,15}\.?|[-+*.])$/i.test($from.parent.textBetween(0, $from.parentOffset, '', '\ufffc'))
}

// The first character confirms the preview immediately. If the user finishes
// typing a different marker here, only that marker should affect later items.
export function rememberSuggestedPrefix(tr: Transaction, firstNumberStep: number, marker: string) {
  const { $from } = tr.selection
  const start = $from.start()
  if (!couldBeMarker(tr)) return
  // The input rule removes the entire prefix before applying these inverses.
  // The numbering steps only touch list boundaries outside the typed text.
  const removal = new StepMap([start, $from.parentOffset, 0])
  const undoNumbering: Step[] = []
  for (let i = tr.steps.length - 1; i >= firstNumberStep; i--) {
    const undo = tr.steps[i].invert(tr.docs[i]).map(removal)
    if (!undo) return
    undoNumbering.push(undo)
  }
  tr.setMeta(suggestedPrefix, { start, marker, undoNumbering })
}

export function suggestedPrefixPlugin() {
  return new Plugin<SuggestedPrefix | null>({
    key: suggestedPrefix,
    state: {
      init: () => null,
      apply(tr, previous, state) {
        const started = tr.getMeta(suggestedPrefix)
        if (started) return started
        if (!previous || !tr.selection.empty || tr.getMeta('blur') || tr.getMeta('paste')) return null
        if (!tr.docChanged) return tr.selection.eq(state.selection) ? previous : null
        const step = tr.steps[0]
        if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) || step.from !== state.selection.from ||
            step.from !== step.to || tr.selection.from !== step.from + step.slice.size ||
            tr.selection.$from.start() !== previous.start || !couldBeMarker(tr)) return null
        return previous
      },
    },
  })
}
