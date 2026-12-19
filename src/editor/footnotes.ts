import { t } from '../i18n'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { revealHeadingPosition } from './heading-fold'

export type Footnote = { id: string; text: string; number: number; positions: number[] }
const numbering = new PluginKey<ReturnType<typeof indexFootnotes>>('footnoteNumbering')

function indexFootnotes(doc: PMNode) {
  const entries = new Map<string, Footnote>()
  const markers: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'footnoteReference') return
    const { id, text } = node.attrs
    let entry = entries.get(id)
    if (!entry) {
      entry = { id, text, number: entries.size + 1, positions: [] }
      entries.set(id, entry)
    }
    entry.positions.push(pos)
    markers.push(Decoration.node(pos, pos + node.nodeSize, {
      role: 'button', tabindex: '0', 'data-footnote-number': String(entry.number),
      'aria-label': t('Ir à nota de rodapé {0}', entry.number), title: text,
    }))
  })
  return { entries: [...entries.values()], markers: DecorationSet.create(doc, markers) }
}

export const FootnoteNumbering = Extension.create({
  name: 'footnoteNumbering',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: numbering,
      state: {
        init: (_, state) => indexFootnotes(state.doc),
        apply: (tr, current) => tr.docChanged ? indexFootnotes(tr.doc) : current,
      },
      props: { decorations: state => numbering.getState(state)?.markers },
    })]
  },
})

const empty: Footnote[] = []
export function footnotesIn(state: EditorState) { return numbering.getState(state)?.entries ?? empty }

export function canInsertFootnote(state: EditorState, pos = state.selection.to) {
  if (pos < 0 || pos > state.doc.content.size) return false
  const end = state.doc.resolve(pos)
  return end.parent.inlineContent && !end.parent.type.spec.code &&
    end.parent.canReplaceWith(end.index(), end.index(), state.schema.nodes.footnoteReference)
}

export function returnToFootnote(view: EditorView, pos: number) {
  revealHeadingPosition(view, pos)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)).scrollIntoView())
  view.focus()
}
