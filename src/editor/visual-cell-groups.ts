import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { cellAround, CellSelection, TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { hasValue } from './table-batch'
import { supportsGroupTitle } from './cell-appearance'

type Member = { pos: number; cell: PMNode }
type Group = { members: Member[]; horizontal: boolean; main: Member }
type Layout = { groups: Group[]; invalid: Member[] }

function tableGroups(table: PMNode, start: number, layout: Layout) {
  const map = TableMap.get(table)
  const sets = new Map<string, number[]>()
  map.map.forEach((offset, slot) => {
    const id = table.nodeAt(offset)!.attrs.visualGroup
    if (!id) return
    if (!sets.has(id)) sets.set(id, [])
    sets.get(id)!.push(slot)
  })
  for (const [id, slots] of sets) {
    const horizontal = id.startsWith('h-')
    const members = [...new Set(slots.map(i => map.map[i]))].map(offset =>
      ({ pos: start + offset, cell: table.nodeAt(offset)! }))
    const occupied = members.filter(({ cell }) => hasValue(cell))
    const valid = members.length > 1 && members.length === slots.length && occupied.length <= 1 &&
      members.every(({ cell }) => supportsGroupTitle(cell)) &&
      slots.every((slot, i) => slot === slots[0] + i * (horizontal ? 1 : map.width) &&
        (!horizontal || Math.floor(slot / map.width) === Math.floor(slots[0] / map.width)))
    if (valid) layout.groups.push({ members, horizontal, main: occupied[0] ?? members[0] })
    else layout.invalid.push(...members)
  }
}

// Reuse the absence of groups in unchanged subtrees when typing in long notes.
const containsGroups = new WeakMap<PMNode, boolean>()
function grouped(node: PMNode): boolean {
  if (node.isTextblock || node.isLeaf) return false
  let result = containsGroups.get(node)
  if (result === undefined) {
    result = !!node.attrs.visualGroup || node.content.content.some(grouped)
    containsGroups.set(node, result)
  }
  return result
}

function layoutFor(doc: PMNode) {
  const layout: Layout = { groups: [], invalid: [] }
  if (grouped(doc)) doc.descendants((node, pos) => {
    if (!grouped(node)) return false
    if (node.type.spec.tableRole === 'table') tableGroups(node, pos + 1, layout)
  })
  return layout
}

// Measure the actual edges, including unequal widths, indentation and zoom.
// Only a CSS translation moves the title. The DOM, caret and document keep
// every original cell and the user can still click any of the empty ones.
function positionTitles(view: EditorView, groups: Group[]) {
  if (!groups.length || typeof ResizeObserver === 'undefined') return
  const boxes = groups.flatMap(({ members, main, horizontal }) => {
    const cells = members.map(({ pos }) => view.nodeDOM(pos))
    const source = cells[members.indexOf(main)]
    if (!(source instanceof HTMLElement)) return []
    const wrapper = source.closest<HTMLElement>('.tableWrapper')
    if (!wrapper || !cells.every(cell => cell instanceof HTMLElement)) return []
    return [{ wrapper, source, cells, horizontal, property: '--group-offset-' + main.pos }]
  })
  const resize = new ResizeObserver(() => {
    const shifts = boxes.map(({ source, cells, horizontal }) => {
      const start = cells[0].getBoundingClientRect()
      const end = cells.at(-1)!.getBoundingClientRect()
      const own = source.getBoundingClientRect()
      const distance = horizontal ? start.left + end.right - own.left - own.right :
        start.top + end.bottom - own.top - own.bottom
      return distance / (2 * (source.currentCSSZoom || 1))
    })
    boxes.forEach(({ wrapper, property }, i) => wrapper.style.setProperty(property, shifts[i] + 'px'))
  })
  for (const box of boxes) for (const cell of box.cells) resize.observe(cell)
  return () => {
    resize.disconnect()
    for (const { wrapper, property } of boxes) wrapper.style.removeProperty(property)
  }
}

export function visualCellGroups(): Plugin<Layout> {
  const plugin: Plugin<Layout> = new Plugin<Layout>({
    state: {
      init: (_, state) => layoutFor(state.doc),
      apply: (tr, layout) => tr.docChanged ? layoutFor(tr.doc) : layout,
    },
    appendTransaction(transactions, _before, after) {
      if (!transactions.some(tr => tr.docChanged)) return
      const { invalid } = plugin.getState(after)!
      if (!invalid.length) return
      // A second value, a split or a gap must reveal the original cells.
      // The appended step shares the triggering edit's undo event.
      const tr = after.tr
      for (const { pos } of invalid) tr.setNodeAttribute(pos, 'visualGroup', null)
      return tr
    },
    props: {
      transformPasted(slice) {
        if (!slice.content.content.some(grouped)) return slice
        const ids = new Map<string, string>()
        function copy(node: PMNode): PMNode {
          if (!grouped(node)) return node
          const children = Fragment.fromArray(node.content.content.map(copy))
          const id = node.attrs.visualGroup
          if (!id) return node.copy(children)
          if (!ids.has(id)) ids.set(id, id.slice(0, 2) + crypto.randomUUID())
          return node.type.create({ ...node.attrs, visualGroup: ids.get(id) }, children, node.marks)
        }
        return new Slice(Fragment.fromArray(slice.content.content.map(copy)), slice.openStart, slice.openEnd)
      },
      decorations(state) {
        const { groups } = plugin.getState(state)!
        if (!groups.length) return null
        const caret = state.selection instanceof CellSelection ? undefined : cellAround(state.selection.$from)?.pos
        const decorations: Decoration[] = []
        for (const { members, main, horizontal } of groups) {
          const editing = members.some(m => m.pos === caret)
          members.forEach(({ cell, pos }, i) => {
            const edges = (i ? horizontal ? 'l' : 't' : '') + (i < members.length - 1 ? horizontal ? 'r' : 'b' : '')
            const attrs: Record<string, string> = { 'data-group-edges': edges }
            if (editing) attrs['data-editing-group'] = ''
            else if (main.pos === pos) {
              attrs['data-group-title'] = horizontal ? 'row' : 'column'
              attrs.style = '--group-offset:var(--group-offset-' + pos + ',0px)'
            }
            decorations.push(Decoration.node(pos, pos + cell.nodeSize, attrs))
          })
        }
        return DecorationSet.create(state.doc, decorations)
      },
    },
    view(view) {
      const mount = () => positionTitles(view, plugin.getState(view.state)!.groups)
      let cleanup = mount()
      return {
        update(current, previous) {
          if (current.state.doc === previous.doc) return
          cleanup?.()
          cleanup = mount()
        },
        destroy() { cleanup?.() },
      }
    },
  })
  return plugin
}
