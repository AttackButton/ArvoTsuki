import type { Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { hiddenHeadingSections } from './heading-fold'
import { branchEnd, outlineAt } from './outline-movement'

// Holding Ctrl+Arrow should not re-read an entire unchanged note at every step.
const starts = new WeakMap<PMNode, number[]>()

function blockStarts(doc: PMNode) {
  const cached = starts.get(doc)
  if (cached) return cached
  const lines = outlineAt(new AllSelection(doc))?.lines ?? []
  const positions: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const head = line.headCount ? line.node.firstChild! : line.node
    // Tables and other objects aren't paragraphs. Their inner text and any
    // continuation of a list item are not independent navigation stops.
    if (!line.owner && head.isTextblock && head.content.content.some(child =>
      child.isText ? child.text!.trim() : child.type.name !== 'hardBreak')) {
      positions.push(line.pos + (line.headCount ? 2 : 1))
    }
    i = branchEnd(lines, line)
  }
  starts.set(doc, positions)
  return positions
}

export function jumpToBlock(view: EditorView, direction: -1 | 1) {
  const { state } = view
  const { doc, selection } = state
  const sections = hiddenHeadingSections(state)
  const visible = (pos: number) => !sections.some(section => pos >= section.body && pos < section.end)
  const positions = blockStarts(doc)
  const target = direction < 0
    ? positions.findLast(pos => pos < selection.head && visible(pos))
    : positions.find(pos => pos > selection.head && visible(pos))
  if (target !== undefined) {
    view.dispatch(state.tr.setSelection(TextSelection.create(doc, target)).scrollIntoView())
  }
  // At either edge suppress Chromium's fallback into a child paragraph.
  return true
}
