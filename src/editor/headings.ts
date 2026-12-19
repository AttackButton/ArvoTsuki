import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { hasPickedMarkers, pickedLinePositions, selectedLines, setPickedLines } from './line-selection'
import { DisjointTextSelection } from './disjoint-text-selection'

export const blockLevels = [0, 1, 2, 3, 4, 5, 6] as const
export type BlockLevel = (typeof blockLevels)[number]

export function selectedBlockLevel(state: EditorState): BlockLevel | 'mixed' | null {
  let level: BlockLevel | null = null
  for (const pos of selectedLines(state)) {
    const node = state.doc.nodeAt(pos)!
    const next: BlockLevel = node.type.name === 'heading' ? node.attrs.level : 0
    if (level !== null && next !== level) return 'mixed'
    level = next
  }
  return level
}

/** Change only paragraph/heading wrappers. Inline content, marks, children
 * of list items and text offsets remain identical throughout the transaction. */
export function applyBlockLevel(editor: Editor, level: BlockLevel): boolean {
  const { state, view } = editor
  const positions = selectedLines(state)
  const type = state.schema.nodes[level ? 'heading' : 'paragraph']
  const tr = state.tr
  for (const pos of positions) {
    const node = state.doc.nodeAt(pos)!
    if (node.type !== type || (level > 0 && node.attrs.level !== level)) {
      tr.setNodeMarkup(pos, type, { ...node.attrs, level }, node.marks)
    }
  }
  if (tr.docChanged) {
    const picks = pickedLinePositions(state)
    if (picks.length) setPickedLines(tr, picks, hasPickedMarkers(state))
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
    view.dispatch(closeHistory(tr))
  }
  return positions.length > 0
}

export function toggleTextBlocks(editor: Editor, kind: 'blockquote' | 'codeBlock') {
  const { selection, doc } = editor.state
  if (!(selection instanceof DisjointTextSelection)) return kind === 'blockquote'
    ? editor.commands.toggleBlockquote() : editor.commands.toggleCodeBlock()
  const lines = new Map<number, boolean>()
  for (const { from, to } of selection.spans) {
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true
      if (pos + 1 >= to || lines.has(pos)) return false
      const at = doc.resolve(pos + 1)
      let active = false
      for (let depth = at.depth; depth > 0; depth--) if (at.node(depth).type.name === kind) active = true
      lines.set(pos, active)
      return false
    })
  }
  const remove = [...lines.values()].every(active => active)
  const chain = editor.chain()
  for (const [pos, active] of lines) {
    if (!remove && active) continue
    chain.command(({ tr }) => {
      tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(pos + 1)))
      return true
    })
    if (kind === 'blockquote') {
      if (remove) chain.unsetBlockquote()
      else chain.setBlockquote()
    } else if (remove) chain.setParagraph()
    else chain.setCodeBlock()
  }
  return chain.command(({ tr }) => {
    tr.setSelection(selection.map(tr.doc, tr.mapping))
    return true
  }).run()
}

export const HeadingLines = Extension.create({
  name: 'folioHeadingLines',
  priority: 1100,
  addKeyboardShortcuts() {
    const headingShortcuts = Object.fromEntries(
      blockLevels.map((level) => ['Mod-Alt-' + level, () => applyBlockLevel(this.editor, level)]),
    )
    return {
      ...headingShortcuts,
      'Mod-Shift-b': () => toggleTextBlocks(this.editor, 'blockquote'),
      'Mod-Alt-c': () => toggleTextBlocks(this.editor, 'codeBlock'),
    }
  },
})
