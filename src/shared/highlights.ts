import { t } from '../i18n'

// Kept separate from the manual palette. OCR applies these soft colors
// as normal highlight marks so Remove Highlight works on the whole result.
export const OCR_HIGHLIGHTS = ['#dcecff', '#fae6cb', '#daf1e4', '#eee2fb', '#fbe1e8', '#d8f0f3', '#faf1c9']
export const HIGHLIGHTS = [
  { name: t('Amarelo'), color: '#ffe082' },
  { name: t('Verde'), color: '#a5d6a7' },
  { name: t('Azul-claro'), color: '#90caf9' },
  { name: t('Laranja'), color: '#ffb074' },
  { name: t('Rosa'), color: '#f5a6cf' },
  { name: t('Roxo'), color: '#c4a7e7' },
  { name: t('Vermelho'), color: '#ff928f' },
  { name: t('Turquesa'), color: '#80d9d3' },
  { name: t('Verde-limão'), color: '#d4ea80' },
  { name: t('Cinza'), color: '#c5cbd4' },
]

export function preferredHighlight(color?: string) {
  return HIGHLIGHTS.find(entry => entry.color === color?.toLowerCase())?.color ?? HIGHLIGHTS[0].color
}
