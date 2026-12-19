import { defaultColumnWidth, TABLE_LIMITS } from '../shared/table'

export const minimumColumnWidth = 36
const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0)

// Chromium measures the actual styled text (including hard breaks, inline
// marks and padding). Keep the space already used by each column while editing
// so deleting a letter or typing in a neighbour doesn't pull a divider back.
// These floors live only on the view, never in colwidth or undo history.
export function trackAutomaticWidths(wrapper: HTMLElement, group: HTMLTableColElement, widths: number[], fixedTotal: boolean) {
  const columns = Array.from(group.children) as HTMLElement[]
  const automatic = columns.filter((_, i) => !widths[i])
  const table = group.parentElement!
  table.style.setProperty('--fixed-space', sum(widths) + 'px')
  table.style.setProperty('--auto-columns', String(automatic.length))
  columns.forEach((col, i) => {
    if (widths[i]) col.style.setProperty('--column-floor', widths[i] + 'px')
    else col.style.removeProperty('--column-floor')
  })
  if (typeof ResizeObserver === 'undefined') return
  let room: number | undefined
  const measured = new Set<Element>()
  const observer = new ResizeObserver(entries => {
    if (!group.parentElement?.hasAttribute('data-auto-layout')) return
    const available = entries.find(entry => entry.target === wrapper)?.contentRect.width
    if (available !== undefined && available !== room) {
      const resized = room !== undefined
      room = available
      if (resized) {
        measured.clear()
        for (const col of automatic) {
          col.style.removeProperty('--column-floor')
          observer.unobserve(col)
          observer.observe(col)
        }
        return
      }
    }
    // Chromium can collapse a column covered by a merge in every row
    // and distribute its minimum width among the other columns. Feeding
    // those widths back as floors would grow the table on every frame.
    for (const { target, contentRect } of entries) {
      if (target === wrapper) continue
      if (contentRect.width > 0) measured.add(target)
      else measured.delete(target)
    }
    if (measured.size !== automatic.length) return
    for (const { target, contentRect } of entries) {
      if (!(target instanceof HTMLTableColElement)) continue
      // Repeated conversions at fractional zoom can lose a fraction of a
      // CSS pixel. A new measurement can only raise the floor.
      const floor = parseFloat(target.style.getPropertyValue('--column-floor')) || (fixedTotal ? minimumColumnWidth : defaultColumnWidth)
      if (contentRect.width > floor) target.style.setProperty('--column-floor', contentRect.width + 'px')
    }
  })
  observer.observe(wrapper)
  for (const col of automatic) observer.observe(col)
  return observer
}

/** Fit saved proportions until a column reaches its legibility floor. If even
 * those floors do not fit, use the original scrollable layout. */
export function fitIndentedColumns(widths: number[], room: number) {
  const total = sum(widths)
  if (total <= room || room < sum(widths.map(w => Math.min(w, minimumColumnWidth)))) return widths
  const result = [...widths]
  let remaining = room
  let natural = total
  // The narrowest columns are the first to need a minimum. Give the rest
  // the remaining width in their original proportions.
  const indices = widths.map((_, i) => i).sort((a, b) => widths[a] - widths[b])
  for (const i of indices) {
    const width = widths[i]
    result[i] = Math.max(Math.min(width, minimumColumnWidth), width * remaining / natural)
    remaining -= result[i]
    natural -= width
  }
  return result
}

/** Find the original width that puts the displayed divider under the pointer.
 * Its position increases monotonically as the stored column grows. */
export function resizeFittedColumn(widths: number[], room: number, index: number, movement: number) {
  const original = widths[index]
  if (Math.abs(movement) < .5) return original
  const edge = (columns: number[]) => index === widths.length - 1
    ? columns[index] : sum(columns.slice(0, index + 1))
  const target = edge(fitIndentedColumns(widths, room)) + movement
  let best = original
  let error = Math.abs(movement)
  let low = movement < 0 ? Math.min(minimumColumnWidth, original) : original
  let high = movement < 0 ? original : TABLE_LIMITS.maxSize
  while (low <= high) {
    const guess = Math.floor((low + high) / 2)
    const visible = edge(fitIndentedColumns(widths.with(index, guess), room))
    const distance = Math.abs(visible - target)
    if (distance < error || distance === error && Math.abs(guess - original) < Math.abs(best - original)) {
      best = guess
      error = distance
    }
    if (visible < target) low = guess + 1
    else high = guess - 1
  }
  return best
}
