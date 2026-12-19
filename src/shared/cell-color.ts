import namedColors from 'color-name'

const byte = (n: number) => Math.round(n).toString(16).padStart(2, '0')

/** A portable, literal sRGB color. Dynamic CSS (var, currentColor, URLs) is never stored. */
export function normalizeTableColor(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 160) return null
  const source = value.trim().toLowerCase()
  if (/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/.test(source)) {
    const hex = source.length < 6 ? '#' + [...source.slice(1)].map(c => c + c).join('') : source
    return hex.length === 9 && hex.endsWith('ff') ? hex.slice(0, 7) : hex
  }
  if (source === 'transparent') return '#00000000'
  if (Object.hasOwn(namedColors, source)) return '#' + namedColors[source].map(byte).join('')
  // Let the CSS parser handle percentage channels, hue units and both RGB/HSL
  // syntaxes. Only absolute color functions may reach it.
  if (!/^(?:rgba?|hsla?)\([\w.%+,/\s-]+\)$/.test(source)) return null
  const color = document.createElement('span').style
  color.color = source
  const rgb = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(color.color)
  if (!rgb) return null
  const hex = '#' + rgb.slice(1, 4).map(channel => byte(Number(channel))).join('')
  const alpha = rgb[4] == null ? 'ff' : byte(Number(rgb[4]) * 255)
  return alpha === 'ff' ? hex : hex + alpha
}

// Common legacy HTML bgcolor attributes omit the leading # of a six-digit hex color.
export function normalizeLegacyTableColor(value: string | null) {
  const source = value?.trim()
  return normalizeTableColor(source && /^[a-f\d]{6}$/i.test(source) ? '#' + source : source)
}

/** Select the more legible of black and white on each of the note's two paper colors. */
export function cellTextTone(hex: string): 'dark' | 'light' | 'auto' {
  const alpha = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const lightText = (paper: number[]) => {
    const linear = channels.map((v, i) => {
      const srgb = (alpha * v + (1 - alpha) * paper[i]) / 255
      return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4
    })
    const luminance = .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
    return 1.05 / (luminance + .05) > (luminance + .05) / .05
  }
  if (!lightText([27, 29, 33])) return 'dark'
  return lightText([255, 255, 255]) ? 'light' : 'auto'
}
