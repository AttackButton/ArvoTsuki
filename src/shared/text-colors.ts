export const MAX_RECENT_TEXT_COLORS = 6

const hexColor = /^#[a-f\d]{6}$/i

export function validRecentTextColors(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > MAX_RECENT_TEXT_COLORS) return false
  const colors = new Set<string>()
  for (const color of value) {
    if (typeof color !== 'string' || !hexColor.test(color)) return false
    colors.add(color.toLowerCase())
  }
  return colors.size === value.length
}

export function rememberTextColor(recent: string[], color: string): string[] {
  if (!hexColor.test(color)) return recent
  const chosen = color.toLowerCase()
  if (recent[0] === chosen && recent.length <= MAX_RECENT_TEXT_COLORS) return recent
  return [...new Set([chosen, ...recent.map(item => item.toLowerCase())])].slice(0, MAX_RECENT_TEXT_COLORS)
}

export function normalizeTextColor(value: string) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(value))
    return (
      '#' +
      [...value.slice(1)]
        .map((c) => c + c)
        .join('')
        .toLowerCase()
    )
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value)
  if (rgb && rgb.slice(1).every((n) => Number(n) <= 255)) {
    return (
      '#' +
      rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  return ''
}
