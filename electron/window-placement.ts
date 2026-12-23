import type { BrowserWindow, Rectangle } from 'electron'
import type { WindowBounds } from './preferences'

// Work areas and BrowserWindow bounds are already in device-independent pixels.
// A disconnected monitor can leave a valid saved rectangle entirely off screen.
export function windowPlacement(bounds: WindowBounds, primary: Rectangle, areas: Rectangle[]): Rectangle {
  const { x, y } = bounds
  let target = primary
  let largest = 0
  if (x !== undefined && y !== undefined) {
    for (const area of areas) {
      const w = Math.min(x + bounds.width, area.x + area.width) - Math.max(x, area.x)
      const h = Math.min(y + bounds.height, area.y + area.height) - Math.max(y, area.y)
      if (w > 0 && h > 0 && w * h > largest) {
        largest = w * h
        target = area
      }
    }
  }
  const width = Math.min(bounds.width, target.width)
  const height = Math.min(bounds.height, target.height)
  function position(value: number | undefined, start: number, spare: number) {
    if (!largest || value === undefined) return start + Math.floor(spare / 2)
    return Math.max(start, Math.min(value, start + spare))
  }
  return {
    x: position(x, target.x, target.width - width),
    y: position(y, target.y, target.height - height),
    width,
    height,
  }
}

// At fractional scale, the constructor can round the frame outwards several
// times. Set the bounds before showing it and compensate once for any remaining
// pixel rounding. Leave larger adjustments made by the window manager alone.
export function restoreScaledBounds(win: BrowserWindow, target: Rectangle) {
  win.setBounds(target)
  const actual = win.getBounds()
  const dx = target.x - actual.x, dy = target.y - actual.y
  const dw = target.width - actual.width, dh = target.height - actual.height
  const error = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw), Math.abs(dh))
  if (error > 0 && error <= 2) {
    win.setBounds({ x: target.x + dx, y: target.y + dy, width: target.width + dw, height: target.height + dh })
  }
}
