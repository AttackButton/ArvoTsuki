import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView, NodeView } from '@tiptap/pm/view'

type Position = () => number | undefined
interface Binding {
  node: PMNode
  position: Position
  content: NodeView
}
interface Registry {
  bindings: Set<Binding>
  pending?: Map<number, Binding>
  retired: Set<Binding>
}

const editors = new WeakMap<EditorView, Registry>()

// ProseMirror can destroy a view before or after building its replacement.
// Rebind the same controls to the moved model for this one synchronous edit.
// A deleted object never leaves a player behind for undo or a later paste.
export function retainedView(view: EditorView, node: PMNode, position: Position,
  mount: (position: Position) => NodeView): NodeView {
  let registry = editors.get(view)
  if (!registry) {
    registry = { bindings: new Set(), retired: new Set() }
    editors.set(view, registry)
  }
  const owner = registry
  const pos = owner.pending && position()
  const match = pos !== undefined && owner.pending?.get(pos)
  let binding: Binding
  if (match && match.node === node) {
    binding = match
    owner.pending!.delete(pos!)
    owner.retired.delete(binding)
    binding.position = position
    // The new node view receives its decorations from scratch. Reuse the
    // reader, but leave its selection to the new ProseMirror descriptor.
    const { dom } = binding.content
    if (dom instanceof HTMLElement) dom.classList.remove('media-range-selected', 'ProseMirror-selectednode')
  } else {
    const content = mount(() => binding ? binding.position() : position())
    binding = { node, position, content }
    owner.bindings.add(binding)
  }
  const { content } = binding
  return {
    ...content,
    update(next, outer, inner) {
      if (binding.position !== position || !content.update?.(next, outer, inner)) return false
      binding.node = next
      return true
    },
    destroy() {
      if (binding.position !== position) return
      if (owner.pending) owner.retired.add(binding)
      else {
        owner.bindings.delete(binding)
        content.destroy?.()
      }
    },
  }
}

export const RetainedViews = Extension.create({
  name: 'retainedViews',
  dispatchTransaction({ transaction: tr, next }) {
    if (!tr.docChanged) return next(tr)
    const registry = editors.get(this.editor.view)
    if (!registry?.bindings.size || registry.pending) return next(tr)
    const pending = new Map<number, Binding>()
    const moved = new Map<PMNode, Binding>()
    for (const binding of registry.bindings) {
      const old = binding.position()
      if (old === undefined) continue
      const mapped = tr.mapping.mapResult(old)
      if (!mapped.deleted && tr.doc.nodeAt(mapped.pos) === binding.node) pending.set(mapped.pos, binding)
      else if (mapped.deleted) moved.set(binding.node, binding)
    }
    if (moved.size) tr.doc.descendants((model, pos) => {
      const binding = moved.get(model)
      if (binding && !pending.has(pos)) {
        pending.set(pos, binding)
        moved.delete(model)
      }
      return moved.size > 0
    })
    registry.pending = pending
    try { next(tr) } finally {
      registry.pending = undefined
      for (const binding of registry.retired) {
        registry.bindings.delete(binding)
        binding.content.destroy?.()
      }
      registry.retired.clear()
    }
  },
})
