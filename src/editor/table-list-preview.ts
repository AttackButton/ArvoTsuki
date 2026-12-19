import type { ResolvedPos } from '@tiptap/pm/model'
import type { EditorState, PluginKey } from '@tiptap/pm/state'
import type { ReplaceAroundStep } from '@tiptap/pm/transform'
import { Decoration, type EditorView } from '@tiptap/pm/view'
import { isList } from './list-depth'

// Before confirmation a list can be split into [list, paragraph, list].
// Only blocks inside the proposed replacement share the temporary margin.
export function decorateCellListPreview(cell: ResolvedPos, line: ResolvedPos, wrap: ReplaceAroundStep, decorations: Decoration[]) {
  if (line.depth !== cell.depth + 1) return
  const align = line.nodeAfter?.attrs.textAlign ?? cell.nodeAfter!.attrs.align
  if (align !== 'center' && align !== 'right') return
  const start = line.start()
  line.parent.forEach((block, offset) => {
    const pos = start + offset
    if (pos !== line.pos && (!isList(block.type.name) || pos < wrap.from || pos + block.nodeSize > wrap.to)) return
    decorations.push(Decoration.node(pos, pos + block.nodeSize, { 'data-cell-list-preview': align }))
  })
}

/** The split parts of a pending list have independent intrinsic widths.
 * Move them together using the free space next to the widest one. The table
 * view ignores changes on its wrapper, keeping measurements out of history. */
export function watchCellListPreview<T>(view: EditorView, pending: PluginKey<T>) {
  let observer: ResizeObserver | undefined
  let wrapper: HTMLElement | null = null
  const width = '--pending-list-width'
  function destroy() {
    observer?.disconnect()
    wrapper?.style.removeProperty(width)
    observer = undefined
    wrapper = null
  }
  function update(view: EditorView, before?: EditorState) {
    const value = pending.getState(view.state)
    if (before && value === pending.getState(before)) return
    destroy()
    if (!value || typeof ResizeObserver === 'undefined' || !view.state.selection.$from.depth) return
    const line = view.nodeDOM(view.state.selection.$from.before())
    if (!(line instanceof HTMLElement) || !line.hasAttribute('data-cell-list-preview')) return
    wrapper = line.closest('.tableWrapper')
    if (!wrapper) return
    const widths = new Map<Element, number>()
    observer = new ResizeObserver(entries => {
      for (const entry of entries) widths.set(entry.target, entry.borderBoxSize[0].inlineSize)
      wrapper?.style.setProperty(width, Math.max(...widths.values()) + 'px')
    })
    for (const part of line.parentElement!.querySelectorAll(':scope > [data-cell-list-preview]'))
      observer.observe(part, { box: 'border-box' })
  }
  update(view)
  return { update, destroy }
}
