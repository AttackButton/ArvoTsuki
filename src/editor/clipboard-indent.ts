import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import { Plugin, TextSelection, type Selection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { DisjointTextSelection } from './disjoint-text-selection'
import { hasUnmarkedIndent } from './list-depth'
import { pickedLinePositions } from './line-selection'
import { logicalLineAt } from './text-lines'
import { MarkerTextSelection, selectedMarkerParts, textSelectionForSpan } from './marker-text-selection'

export type ClipboardIndentChoice = { linePos: number; include: boolean }

export function clipboardIndentOverride(selection: Selection, linePos: number, override?: ClipboardIndentChoice) {
  if (override?.linePos === linePos) return override.include
  return selectedMarkerParts(selection, linePos)?.indent
}

// Only an explicitly reached gutter is painted. Ordinary whole paragraphs
// between the endpoints keep their indentation without adding editor controls.
export const ClipboardIndentHighlight = Extension.create({
  name: 'clipboardIndentHighlight',
  addProseMirrorPlugins() {
    return [new Plugin({ props: { decorations({ doc, selection }) {
      if (selection.empty) return null
      const positions = new Set<number>()
      if (selection instanceof MarkerTextSelection) {
        if (selection.anchorParts?.indent) positions.add(selection.$anchor.before())
        if (selection.headParts?.indent) positions.add(selection.head - 1)
      } else if (selection instanceof DisjointTextSelection) {
        for (const span of selection.spans) {
          if (span.fromParts?.indent) positions.add(span.from - 1)
          if (span.toParts?.indent) positions.add(doc.resolve(span.to).before())
        }
      }
      if (!positions.size) return null
      const highlights: Decoration[] = []
      for (const pos of positions) {
        if (!hasUnmarkedIndent(doc.resolve(pos))) continue
        highlights.push(Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, { class: 'text-indent-selected' }))
      }
      return DecorationSet.create(doc, highlights)
    } } })]
  },
})

/** The menu offers the opposite indentation choice for a single logical line. */
export function alternateLineIndent(source: Selection) {
  const selection = source instanceof DisjointTextSelection && source.spans.length === 1
    ? textSelectionForSpan(source.$from.doc, source.spans[0]) : source
  if (!(selection instanceof TextSelection) || pickedLinePositions({ selection }).length ||
      !selection.$from.sameParent(selection.$to) || !selection.$from.parent.isTextblock) return
  if (selection.from === selection.to && !selection.empty) return
  const { $from, $to } = selection
  const pos = $from.before()
  const doc = $from.doc
  if (!hasUnmarkedIndent(doc.resolve(pos))) return
  const { from, to } = logicalLineAt($from)
  if (from === to || $to.pos > to) return
  const range = selection.empty ? TextSelection.create(doc, from, to) : selection
  const whole = range.from === from && range.to === to
  const include = !(clipboardIndentOverride(selection, pos) ?? whole)
  return { range, choice: { linePos: pos, include }, label: include ? t('Copiar com recuo') : t('Copiar sem recuo') }
}
