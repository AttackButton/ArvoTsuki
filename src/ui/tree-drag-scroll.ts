import { treeScrollPorts } from './tree-scroll'

type Edge = { port: HTMLElement; direction: number; pressure: number }

const innerEdgeWidth = 12
const startDelay = 300
const handoffDelay = 350
const rampDuration = 250
const slow = 40, fast = 192 // CSS pixels per second

function canScroll({ port, direction }: Edge) {
  // scrollHeight and clientHeight are rounded even at fractional display scales.
  return direction < 0 ? port.scrollTop > 0 : port.scrollHeight - port.clientHeight - port.scrollTop >= 1
}

function findEdge(tree: HTMLElement, rowHeight: number, hit: Element | null, x: number, y: number, active?: Edge) {
  // Outside the list the pointer can steer the root, but never supplies
  // a synthetic drop target. Favorites keeps its own drop zones.
  if (!hit || !tree.contains(hit)) {
    if (hit?.closest('.favorites-toggle, .library-favorites-panel')) return
    const box = tree.getBoundingClientRect()
    if (x < box.left) return
    if (x >= box.right && !hit?.closest('.menubar nav')) {
      const paper = tree.closest('.workspace')?.querySelector('.paper-scroll .paper')
      if (!paper || x >= paper.getBoundingClientRect().left) return
    }
    hit = tree
  }
  let top = 0, bottom = window.innerHeight, outerDirection = 0
  let rootEdge = false
  let candidate: Edge | undefined
  // Clip from the outside in. An inner edge halfway down the sidebar
  // cannot make its parent scroll unless the pointer is near that edge too.
  for (const port of treeScrollPorts(tree, hit).reverse()) {
    const box = port.getBoundingClientRect()
    top = Math.max(top, box.top + port.clientTop)
    bottom = Math.min(bottom, box.top + port.clientTop + port.clientHeight)
    // The outer band is one row deep. Keep the narrower target for
    // notebooks that end in the middle of the sidebar.
    const width = Math.min(port === tree || rootEdge ? rowHeight : innerEdgeWidth, (bottom - top) / 3)
    const distance = Math.max(0, Math.min(y - top, bottom - y))
    if (distance >= width) continue
    if (port === tree) rootEdge = true
    const direction = y - top < bottom - y ? -1 : 1
    // The opposite edge of a barely visible child must not reverse the drag.
    if (outerDirection && outerDirection !== direction) continue
    outerDirection = direction
    const edge = { port, direction, pressure: 1 - distance / width }
    const movable = canScroll(edge)
    // Keep the moving list even as other notebooks pass under the pointer.
    // At its limit, only an enclosing list on the same edge can take over.
    if (active?.port === port && active.direction === direction) {
      if (movable) return edge
      return candidate
    }
    if (movable) candidate = edge
  }
  return candidate
}

export function createTreeDragScroll(tree: HTMLElement, onAdvance?: () => void) {
  const rowHeight = tree.querySelector('.tree-row')?.getBoundingClientRect().height || 32
  let active: Edge | undefined
  let locked = false
  let frame = 0
  let start = 0, last = 0, target = 0

  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    active = undefined
    locked = false
  }

  function advance(time: number) {
    if (!active || !tree.contains(active.port)) return stop()
    const { port, direction, pressure } = active
    if (time > last) {
      // Integrate elapsed time, retaining fractional pixels. Never catch up
      // with a large jump after a stalled frame.
      const elapsed = Math.min(48, time - last)
      const ramp = Math.min(1, (time - start - elapsed / 2) / rampDuration)
      const speed = slow + (fast - slow) * pressure ** 2 * ramp
      const limit = port.scrollHeight - port.clientHeight
      target = Math.max(0, target + direction * speed * elapsed / 1000)
      if (direction > 0 && limit - target < 1) target = limit
      const before = port.scrollTop
      port.scrollTop = target
      if (port.scrollTop !== before) {
        locked = true
        onAdvance?.()
      }
      last = time
    }
    // The scroll event refreshes the drop target and handles any handoff.
    frame = canScroll(active) ? requestAnimationFrame(advance) : 0
  }

  function update(hit: Element | null, x: number, y: number) {
    const next = findEdge(tree, rowHeight, hit, x, y, locked ? active : undefined)
    if (!next) {
      stop()
      return false
    }
    if (next.port !== active?.port || next.direction !== active.direction) {
      const handoff = locked && active?.direction === next.direction && next.port.contains(active.port)
      locked = handoff
      start = last = performance.now() + (handoff ? handoffDelay : startDelay)
      target = next.port.scrollTop
    }
    active = next
    if (!frame) frame = requestAnimationFrame(advance)
    return true
  }

  return { update, stop }
}
