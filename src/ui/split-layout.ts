export type SplitDirection = 'left' | 'right' | 'up' | 'down'
export type SplitLayout = { pane: number } | {
  axis: 'x' | 'y'
  ratio: number
  first: SplitLayout
  second: SplitLayout
}

export const MAX_PANES = 6
export const initialLayout: SplitLayout = { pane: 0 }

export function leafIds(node: SplitLayout): number[] {
  return 'pane' in node ? [node.pane] : [...leafIds(node.first), ...leafIds(node.second)]
}

// Reuse untouched branches so dragging a divider never affects its siblings.
function mapBranches(node: SplitLayout, visit: (child: SplitLayout) => SplitLayout): SplitLayout {
  if ('pane' in node) return node
  const first = visit(node.first)
  const second = visit(node.second)
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

export function splitLeaf(layout: SplitLayout, target: number, newId: number, direction: SplitDirection): SplitLayout {
  const ids = leafIds(layout)
  if (ids.length >= MAX_PANES || ids.includes(newId) || !ids.includes(target)) return layout
  function split(node: SplitLayout): SplitLayout {
    if (!('pane' in node)) return mapBranches(node, split)
    if (node.pane !== target) return node
    const next = { pane: newId }
    const before = direction === 'left' || direction === 'up'
    return {
      axis: direction === 'left' || direction === 'right' ? 'x' : 'y',
      ratio: 0.5, first: before ? next : node, second: before ? node : next,
    }
  }
  return split(layout)
}

export function removeLeaf(layout: SplitLayout, id: number): SplitLayout {
  if (!id || 'pane' in layout) return layout
  if ('pane' in layout.first && layout.first.pane === id) return layout.second
  if ('pane' in layout.second && layout.second.pane === id) return layout.first
  return mapBranches(layout, child => removeLeaf(child, id))
}

export function canIsolate(panels: { pageId: string }[], pageId: string) {
  return panels.some(pane => pane.pageId === pageId) && panels.some(pane => pane.pageId !== pageId)
}

// The tabbed pane is always present. Collapse only the dividers that would
// have an empty side and keep the original tree for "Show all".
export function isolatedLayout(layout: SplitLayout, panels: { id: number; pageId: string }[], pageId: string) {
  return panels.reduce((tree, pane) => pane.pageId === pageId ? tree : removeLeaf(tree, pane.id), layout)
}

type Branch = Exclude<SplitLayout, { pane: number }>

// The nearest divider is the only one that moves this pane by itself.
export function paneDivider(layout: SplitLayout, id: number): { branch: Branch; direction: SplitDirection } | undefined {
  if ('pane' in layout) return
  const { first, second, axis } = layout
  const before = 'pane' in first && first.pane === id
  if (before || ('pane' in second && second.pane === id)) {
    return {
      branch: layout,
      direction: axis === 'x' ? (before ? 'right' : 'left') : (before ? 'down' : 'up'),
    }
  }
  return paneDivider(first, id) ?? paneDivider(second, id)
}

function replaceBranch(layout: SplitLayout, target: Branch, next: Branch): SplitLayout {
  if (layout === target) return next
  return mapBranches(layout, child => replaceBranch(child, target, next))
}

export function swapSplit(layout: SplitLayout, target: Branch): SplitLayout {
  const { axis, ratio, first, second } = target
  return replaceBranch(layout, target, { axis, ratio: 1 - ratio, first: second, second: first })
}

export function rotateSplit(layout: SplitLayout, target: Branch): SplitLayout {
  return replaceBranch(layout, target, { ...target, axis: target.axis === 'x' ? 'y' : 'x' })
}

export function resizeSplit(layout: SplitLayout, target: Branch, ratio: number): SplitLayout {
  return replaceBranch(layout, target, { ...target, ratio })
}

const gap = 7
const minimum = { width: 208, height: 152 }
type Box = { left: number; top: number; width: number; height: number }
export type Divider = {
  path: string
  branch: Branch
  box: Box
  available: number
  value: number
  min: number
  max: number
}

function minimumSize(node: SplitLayout): typeof minimum {
  if ('pane' in node) return minimum
  const a = minimumSize(node.first), b = minimumSize(node.second)
  return node.axis === 'x'
    ? { width: a.width + gap + b.width, height: Math.max(a.height, b.height) }
    : { width: Math.max(a.width, b.width), height: a.height + gap + b.height }
}

// Position all leaves within the same surface. Clamp the rendered sizes, not
// the user's saved ratio, so a temporarily narrow window can grow back.
export function splitGeometry(layout: SplitLayout, width: number, height: number) {
  const size = minimumSize(layout)
  const panes = new Map<number, Box>()
  const dividers: Divider[] = []
  function place(node: SplitLayout, box: Box, path: string) {
    if ('pane' in node) {
      panes.set(node.pane, box)
      return
    }
    const axis = node.axis === 'x' ? 'width' : 'height'
    const origin = node.axis === 'x' ? 'left' : 'top'
    const available = box[axis] - gap
    const min = minimumSize(node.first)[axis]
    const max = available - minimumSize(node.second)[axis]
    const value = Math.max(min, Math.min(Math.round(node.ratio * available), max))
    const edge = box[origin] + value
    const bar = { ...box, [origin]: edge, [axis]: gap }
    dividers.push({ path, branch: node, box: bar, available, min, max, value })
    place(node.first, { ...box, [axis]: value }, path + '0')
    place(node.second, { ...box, [origin]: edge + gap, [axis]: available - value }, path + '1')
  }
  place(layout, { left: 0, top: 0, width: Math.max(width, size.width), height: Math.max(height, size.height) }, 'root')
  return { minWidth: size.width, minHeight: size.height, panes, dividers }
}
