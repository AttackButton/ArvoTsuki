type Area = Pick<DOMRect, 'top' | 'bottom'>
type Frame = { top: number; height: number }
export type MoveEdge = 'top' | 'bottom'

const guideGap = 19
const guideInset = 6

function moveFrameTop(rows: number, guideY: number, frame: Frame) {
  return rows < 0 ? guideY + guideGap : rows > 0 ? guideY - guideGap - frame.height : frame.top
}

// The row under a stationary pointer changes in steps as the document scrolls.
// Keep the overlay on the viewport edge, independent of those row boundaries.
export function movePreview(area: Area, rows: number, guideY: number, frame: Frame, edge?: MoveEdge) {
  const top = area.top + (rows < 0 ? guideGap + guideInset : 0)
  const bottom = area.bottom - (rows > 0 ? guideGap + guideInset : 0)
  const room = Math.max(0, bottom - top)
  const natural = moveFrameTop(rows, guideY, frame)
  let height = Math.min(frame.height, room)
  let y: number
  if (edge === 'top') y = top
  else if (edge === 'bottom') y = bottom - height
  else if (frame.height <= room) y = Math.max(top, Math.min(natural, bottom - height))
  else {
    // Preserve the insertion line and clip the far end of an oversized outline.
    const strip = Math.min(24, room / 4)
    y = rows > 0 ? top : Math.max(top, Math.min(natural, bottom - strip))
    height = rows < 0 ? bottom - y : Math.max(strip, Math.min(bottom, natural + frame.height) - y)
  }
  return { y, height, lineY: rows < 0 ? y - guideGap : y + height + guideGap }
}

// Measure the unclipped preview. If it fits, reveal either end even when
// the handle is at the other end. Never chase both ends of an oversized block.
function revealDistance(area: Area, band: number, deltaY: number, rows: number, guideY: number, frame?: Frame) {
  const towardGuide = rows * deltaY > 0 && Math.abs(deltaY) >= 9
  if (frame) {
    const y = moveFrameTop(rows, guideY, frame)
    const top = rows < 0 ? guideY : y
    const bottom = rows > 0 ? guideY : y + frame.height
    const spare = area.bottom - area.top - (bottom - top)
    if (spare >= 1) {
      const margin = Math.min(band, Math.floor(spare / 2))
      if (top < area.top || (towardGuide && rows < 0 && top < area.top + margin))
        return top - area.top - margin
      if (bottom > area.bottom || (towardGuide && rows > 0 && bottom > area.bottom - margin))
        return bottom - area.bottom + margin
      return 0
    }
  }
  if (!towardGuide) return 0
  return rows < 0 ? Math.min(0, guideY - area.top - band) : Math.max(0, guideY - area.bottom + band)
}

// Wheel input takes over scrolling, but the same pointer zone still anchors
// the preview. A small vertical wobble during indentation should not pin it.
export function moveScrollZone(area: Area, pointerY: number, deltaY: number) {
  const band = (area.bottom - area.top) * .05
  const up = pointerY <= area.top || (deltaY <= -9 && pointerY < area.top + band)
  const down = pointerY >= area.bottom || (deltaY >= 9 && pointerY > area.bottom - band)
  const mode: MoveEdge | 'reveal' = up ? 'top' : down ? 'bottom' : 'reveal'
  return { band, mode }
}

// Holding the pointer at or beyond an edge advances the destination. Scrolling
// to reveal the frame instead leaves the selected row unchanged.
export function createMoveScroll() {
  let direction = 0
  let start = 0
  let last = 0
  let remainder = 0

  return (time: number, area: Area, pointerY: number,
    deltaY: number, rows: number, guideY: number, frame?: Frame) => {
    const { band, mode } = moveScrollZone(area, pointerY, deltaY)
    const distance = mode === 'top' ? pointerY - area.top - band : mode === 'bottom' ? pointerY - area.bottom + band :
      revealDistance(area, band, deltaY, rows, guideY, frame)
    const sign = Math.sign(distance)
    if (!sign || band <= 0) {
      direction = 0
      return
    }
    if (sign !== direction) {
      direction = sign
      start = last = time + 150
      remainder = 0
    }
    if (time <= last) return { pixels: 0, mode }

    // Use elapsed time so high-refresh displays don't scroll faster.
    const pressure = Math.min(1, Math.abs(distance) / band)
    const elapsed = Math.min(50, time - last)
    const ramp = Math.min(1, (time - start - elapsed / 2) / 220)
    const speed = 60 + 660 * pressure ** 2 * ramp
    const distancePx = remainder + speed * elapsed / 1000
    last = time
    const whole = Math.floor(distancePx)
    remainder = distancePx - whole
    const pixels = mode === 'reveal' ? Math.min(whole, Math.ceil(Math.abs(distance))) : whole
    return { pixels: sign * pixels, mode }
  }
}

// Wheel input takes precedence over edge scrolling until the pointer moves
// again. Discard queued motion on reversal and on release.
export function createMoveWheel() {
  let target = 0
  let last = 0
  let active = false
  return {
    add(time: number, top: number, max: number, delta: number) {
      if (!active || (target - top) * delta <= 0) target = top
      target = Math.min(max, Math.max(0, target + delta))
      if (!active || time - last > 50) last = time
      active = true
    },
    step(time: number, top: number) {
      if (!active) return
      const distance = Math.round(target - top)
      const dt = Math.max(1, Math.min(32, time - last))
      last = time
      // Ease out, capping large wheel deltas to about one line per frame.
      const amount = Math.ceil(Math.min(dt, Math.abs(distance) * (1 - Math.exp(-dt / 55))))
      return { pixels: Math.sign(distance) * amount, pending: amount < Math.abs(distance) }
    },
    reset() { active = false },
  }
}
