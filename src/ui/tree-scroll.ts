export function treeScrollPorts(tree: HTMLElement, hit: Element) {
  const ports: HTMLElement[] = []
  for (
    let group = hit.closest<HTMLElement>('.tree-branch-scroll');
    group;
    group = group.parentElement?.closest<HTMLElement>('.tree-branch-scroll') ?? null
  ) {
    ports.push(group)
  }
  ports.push(tree)
  return ports
}

const gestureGapMs = 500
const turnDurationMs = 190
const firstFrameMs = 1000 / 60

// Starting a new smooth scroll on every tick stalls during a rapid sequence.
// Overlap the steps instead, each finishing in the same time as a single turn.
function wheelMotion(port: HTMLElement) {
  const steps: { start: number; pixels: number }[] = []
  let frame = 0
  let target = port.scrollTop
  let last = target
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    steps.length = 0
    target = last = port.scrollTop
  }
  function advance() {
    frame = 0
    if (!port.isConnected || port.scrollTop !== last) return stop()
    const now = performance.now()
    while (steps.length && now - steps[0].start >= turnDurationMs) steps.shift()
    let top = target
    for (const step of steps) {
      const t = (now - step.start) / turnDurationMs
      top -= step.pixels * (1 - t * t * (3 - 2 * t))
    }
    port.scrollTop = top
    last = port.scrollTop
    if (steps.length) frame = requestAnimationFrame(advance)
  }
  function move(pixels: number) {
    // Small, high-resolution deltas already arrive in steps. Keep the
    // fractional target even if scrollTop rounds to a display pixel.
    if (port.scrollTop !== last) stop()
    const instant = (!frame && Math.abs(pixels) < 32) || matchMedia('(prefers-reduced-motion: reduce)').matches
    const end = Math.max(0, Math.min(port.scrollHeight - port.clientHeight, target + pixels))
    if (instant) {
      if (frame) stop()
      port.scrollTop = target = end
      last = port.scrollTop
    } else if (end !== target) {
      // Show the first small step on this turn, even when the next wheel
      // event arrives before the next animation frame.
      steps.push({ start: performance.now() - firstFrameMs, pixels: end - target })
      target = end
      if (!frame) advance()
    }
  }
  return { port, move, stop }
}

export function listenToTreeWheel(tree: HTMLElement, dragging: () => boolean) {
  let previous: { x: number; y: number; deltaY: number; timeStamp: number } | undefined
  let motion: ReturnType<typeof wheelMotion> | undefined

  function reset() {
    motion?.stop()
    motion = undefined
    previous = undefined
  }

  function wheel(event: WheelEvent) {
    const { clientX: x, clientY: y, deltaY, timeStamp } = event
    if (dragging() || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !deltaY || Math.abs(event.deltaX) > Math.abs(deltaY) ||
        !(event.target instanceof Element) || !tree.querySelector('.tree-branch-scroll')) return reset()

    // With nested lists, either level can move under the pointer. Letting
    // Chromium take the first turn can lock even a reversal to the old level
    // and make the remaining wheel events non-cancelable.
    event.preventDefault()
    const reversed = previous && previous.deltaY * deltaY < 0
    const restart = !previous || timeStamp - previous.timeStamp >= gestureGapMs ||
      previous.x !== x || previous.y !== y || reversed
    previous = { x, y, deltaY, timeStamp }

    // The reported heights are rounded at fractional display scales.
    const canMove = (el: HTMLElement) => deltaY < 0 ? el.scrollTop > 0 :
      el.scrollHeight - el.clientHeight - el.scrollTop >= 1
    // Keep passing notebooks from taking over a continuous scroll. At an
    // edge wait for one more turn, but always recheck on reversal.
    if (restart || !motion || !tree.contains(motion.port) || !canMove(motion.port)) {
      const hit = event.isTrusted ? document.elementFromPoint(x, y) : event.target
      if (!hit || !tree.contains(hit)) return reset()
      const port = treeScrollPorts(tree, hit).find(canMove)
      if (!port) return reset()
      if (reversed || motion?.port !== port) {
        motion?.stop()
        motion = wheelMotion(port)
      }
    }
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? motion.port.clientHeight :
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? tree.querySelector<HTMLElement>('.tree-row')!.offsetHeight : 1
    motion.move(deltaY * unit)
  }
  tree.addEventListener('wheel', wheel, { passive: false })
  tree.addEventListener('pointerdown', reset, true)
  tree.addEventListener('keydown', reset, true)
  return () => {
    reset()
    tree.removeEventListener('wheel', wheel)
    tree.removeEventListener('pointerdown', reset, true)
    tree.removeEventListener('keydown', reset, true)
  }
}
