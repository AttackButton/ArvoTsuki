import { t } from '../i18n'
import { searchable } from '../shared/search-text'

export const paletteGroups = {
  all: t('Tudo'), action: t('Comandos'), page: t('Notas'), notebook: t('Cadernos'), preference: t('Preferências'), plugin: t('Plugins'),
} as const

export type PaletteGroup = keyof typeof paletteGroups
export type PaletteItem = {
  kind: Exclude<PaletteGroup, 'all'>
  label: string
  detail: string
  keywords?: string
  shortcut?: string
}

// Fold paths and labels once when the palette opens, not on every keystroke.
export function indexPalette<T extends PaletteItem>(entries: T[]) {
  return entries.map(entry => {
    const label = searchable(entry.label)
    // An action may show the current note as context. Searching that title
    // should find the note itself, not every action that can edit it.
    const path = entry.kind === 'action' ? '' : entry.detail
    const extra = searchable([path, entry.keywords, entry.shortcut].join(' '))
    return { entry, label, extra }
  })
}

export function searchPalette<T extends PaletteItem>(
  entries: ReturnType<typeof indexPalette<T>>, query: string, group: PaletteGroup,
) {
  const text = searchable(query.trim()).replace(/\s+/g, ' ')
  const terms = text.split(' ')
  // Equal scores retain command order and place recent notes ahead of other matches.
  const matches: T[][] = [[], [], [], [], [], []]
  for (const { entry, label, extra } of entries) {
    if (group !== 'all' && entry.kind !== group) continue
    if (!text || label === text) matches[0].push(entry)
    else if (label.startsWith(text)) matches[1].push(entry)
    else if (label.includes(' ' + text)) matches[2].push(entry)
    else if (label.includes(text)) matches[3].push(entry)
    else if (terms.every(term => label.includes(term))) matches[4].push(entry)
    else if (terms.every(term => label.includes(term) || extra.includes(term))) matches[5].push(entry)
  }
  return matches.flat()
}
