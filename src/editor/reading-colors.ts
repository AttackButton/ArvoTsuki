import { Extension } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { MarkViewConstructor, NodeViewConstructor } from '@tiptap/pm/view'

// Inline styles hold the author's original colors. Mirror them only in the
// live view so CSS can derive readable tones without changing the schema,
// the DOM serializer used by copy, or the document that goes to disk.
const ink: MarkViewConstructor = (mark, view, inline) => {
  const spec = mark.type.spec.toDOM!(mark, inline)
  const rendered = DOMSerializer.renderSpec(view.dom.ownerDocument, spec)
  if (rendered.dom.style.color) rendered.dom.dataset.nightInk = rendered.dom.style.color
  return rendered
}

const cell: NodeViewConstructor = (node, view) => {
  const spec = node.type.spec.toDOM!(node)
  const rendered = DOMSerializer.renderSpec(view.dom.ownerDocument, spec)
  const fill = rendered.dom.style.backgroundColor
  if (fill) rendered.dom.dataset.nightFill = fill
  return rendered
}

export const ReadingColors = Extension.create({
  name: 'readingColors',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        markViews: { textStyle: ink },
        nodeViews: { tableCell: cell, tableHeader: cell },
      },
    })]
  },
})
