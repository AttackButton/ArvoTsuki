export type LinkColors = Record<'light' | 'dark', { internal: string; external: string }>

export const defaultLinkColors: LinkColors = {
  light: { internal: '#865100', external: '#7343ae' },
  dark: { internal: '#f5be68', external: '#caabff' },
}

export function validLinkColors(value: unknown): value is LinkColors {
  if (!value || typeof value !== 'object' || !('dark' in value) || !('light' in value)) return false
  return [value.dark, value.light].every(pair => pair && typeof pair === 'object' &&
    ['internal', 'external'].every(key => {
      const color = (pair as Record<string, unknown>)[key]
      return typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)
    }))
}
