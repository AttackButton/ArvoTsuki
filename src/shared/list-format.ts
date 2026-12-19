export const NUMBER_STYLES = {
  decimal: '1., 2., 3.',
  'upper-roman': 'I., II., III.',
  'lower-roman': 'i., ii., iii.',
  'upper-alpha': 'A., B., C.',
  'lower-alpha': 'a., b., c.',
  ordinal: '1º, 2º, 3º',
  'cardinal-words': 'Um, Dois, Três',
  'ordinal-words': 'Primeiro, Segundo, Terceiro',
  'decimal-leading-zero': '01., 02., 03.',
  'roman-dash': 'I -, II -, III -',
  'alpha-paren': 'a), b), c)',
} as const
export const BULLET_STYLES = {
  disc: '•', circle: '◦', square: '▪', 'hollow-square': '▫',
  spade: '♠', 'hollow-spade': '♤',
  heart: '♥', 'hollow-heart': '♡',
  club: '♣', 'hollow-club': '♧',
  diamond: '♦', 'hollow-diamond': '♢',
  'triangle-right': '▶', 'hollow-triangle-right': '▷',
  dash: '–',
  'triangle-up': '▲', 'hollow-triangle-up': '△',
  'chess-king': '♚', 'chess-queen': '♛', 'chess-rook': '♜',
  'chess-bishop': '♝', 'chess-knight': '♞', 'chess-pawn': '♟',
  'hollow-chess-king': '♔', 'hollow-chess-queen': '♕', 'hollow-chess-rook': '♖',
  'hollow-chess-bishop': '♗', 'hollow-chess-knight': '♘', 'hollow-chess-pawn': '♙',
  // Private-use alternates in Folio Bullets. Notes store the style identifiers.
  'chess-king-2': '\uE000', 'chess-queen-2': '\uE001', 'chess-pawn-2': '\uE002',
  'hollow-chess-king-2': '\uE003', 'hollow-chess-queen-2': '\uE004', 'hollow-chess-pawn-2': '\uE005',
} as const
export type NumberStyle = keyof typeof NUMBER_STYLES
export type BulletStyle = keyof typeof BULLET_STYLES
export const MAX_MARKER_GAP_CM = 1

export function isNumberStyle(value: unknown): value is NumberStyle {
  return typeof value === 'string' && Object.hasOwn(NUMBER_STYLES, value)
}

export function isBulletStyle(value: unknown): value is BulletStyle {
  return typeof value === 'string' && Object.hasOwn(BULLET_STYLES, value)
}

/** Only a direct, non-task list item can own an explicit marker. */
export function markerStyleFromHTML(el: Element): NumberStyle | BulletStyle | null {
  const value = el.getAttribute('data-marker-style')
  if (!value || !el.matches('li:not([data-checked], [data-type="taskItem"])')) return null
  if (el.parentElement?.tagName === 'OL' && isNumberStyle(value)) return value
  if (el.parentElement?.matches('ul:not([data-type])') && isBulletStyle(value)) return value
  return null
}

// Explicit formats saved in older notes keep their original cycle.
type FourBulletLevels = [BulletStyle, BulletStyle, BulletStyle, BulletStyle]
type SixBulletLevels = [...FourBulletLevels, BulletStyle, BulletStyle]
type TenBulletLevels = [...SixBulletLevels, ...FourBulletLevels]
type ElevenBulletLevels = [...TenBulletLevels, BulletStyle]
type TwelveBulletLevels = [...SixBulletLevels, ...SixBulletLevels]
const standardBullets: ElevenBulletLevels = [
  'disc', 'circle', 'square', 'hollow-square', 'diamond', 'hollow-diamond',
  'triangle-right', 'hollow-triangle-right', 'dash', 'triangle-up', 'hollow-triangle-up',
]
export const FILLED_CHESS_BULLETS: SixBulletLevels = [
  'chess-king', 'chess-queen', 'chess-rook', 'chess-bishop', 'chess-knight', 'chess-pawn',
]
export const CHESS_2_BULLETS: TwelveBulletLevels = [
  ...FILLED_CHESS_BULLETS,
  'hollow-chess-king', 'hollow-chess-queen', 'hollow-chess-rook',
  'hollow-chess-bishop', 'hollow-chess-knight', 'hollow-chess-pawn',
]
// The newer drawing is now the main preset. Keep the saved glyph IDs stable.
const chessPieces: SixBulletLevels = [
  'chess-king-2', 'chess-queen-2', 'chess-rook', 'chess-bishop', 'chess-knight', 'chess-pawn-2',
]
export const CHESS_BULLETS: TwelveBulletLevels = [
  ...chessPieces,
  'hollow-chess-king-2', 'hollow-chess-queen-2', 'hollow-chess-rook',
  'hollow-chess-bishop', 'hollow-chess-knight', 'hollow-chess-pawn-2',
]
export const CHESS_SUIT_BULLETS: TenBulletLevels = [...chessPieces, 'spade', 'heart', 'club', 'diamond']

// Plain-text destinations cannot rely on the bundled font.
const plainChess = new Map<string, string>(CHESS_BULLETS.map((style, i) =>
  [BULLET_STYLES[style], BULLET_STYLES[CHESS_2_BULLETS[i]]]))

export function plainMarker(label: string): string {
  return plainChess.get(label) ?? label
}

export interface ListFormat {
  numbers: [NumberStyle, NumberStyle, NumberStyle]
  bullets: FourBulletLevels | SixBulletLevels | TenBulletLevels | ElevenBulletLevels | TwelveBulletLevels
  align: 'left' | 'right'
  gapCm: number
}

export const STANDARD_LIST_FORMAT: ListFormat = {
  numbers: ['decimal', 'lower-alpha', 'lower-roman'],
  bullets: standardBullets,
  align: 'right',
  gapCm: 0.2,
}
export const LEGAL_LIST_FORMAT: ListFormat = {
  ...STANDARD_LIST_FORMAT,
  numbers: ['roman-dash', 'alpha-paren', 'decimal'],
}

// The old six- and ten-level defaults predate chess pieces.
function isLegacyBulletCycle(bullets: ListFormat['bullets']): boolean {
  return bullets.length === 4 ||
    ((bullets.length === 6 || bullets.length === 10) && !bullets.some(style => style.includes('chess-')))
}

/** Extend preferences only. Lists with their own format keep their original cycle. */
export function expandBulletLevels(format: ListFormat): ListFormat {
  const { bullets } = format
  if (!isLegacyBulletCycle(bullets)) return format
  const expanded: ElevenBulletLevels = [...standardBullets]
  // The new ninth level precedes the last two choices in the ten-level model.
  bullets.forEach((style, i) => { expanded[i >= 8 ? i + 1 : i] = style })
  return { ...format, bullets: expanded }
}

export function previewBulletLevels({ bullets }: ListFormat): ListFormat['bullets'] {
  if (!isLegacyBulletCycle(bullets)) return bullets
  return standardBullets.map((_, i) => bullets[i % bullets.length]) as ElevenBulletLevels
}

export function isListFormat(value: unknown): value is ListFormat {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (Object.keys(value).some((key) => !Object.hasOwn(STANDARD_LIST_FORMAT, key))) return false
  const { numbers, bullets, align, gapCm } = value as Partial<ListFormat>
  const sequence = (input: unknown, styles: object, ...lengths: number[]) =>
    Array.isArray(input) && lengths.includes(input.length) &&
    Array.from(input).every((entry) => typeof entry === 'string' && Object.hasOwn(styles, entry))
  return sequence(numbers, NUMBER_STYLES, 3) && sequence(bullets, BULLET_STYLES, 4, 6, 10, 11, 12)
    && (align === 'left' || align === 'right')
    && typeof gapCm === 'number' && gapCm >= 0 && gapCm <= MAX_MARKER_GAP_CM && Number.isInteger(gapCm * 20)
}

// The fixed order and finite vocabulary keep the HTML attribute compact and auditable.
export function encodeListFormat(format: ListFormat): string {
  return [...format.numbers, ...format.bullets, format.align, String(format.gapCm)].join(' ')
}

export function decodeListFormat(text: unknown): ListFormat | null {
  if (typeof text !== 'string' || text.length > 384) return null
  const values = text.split(' ')
  const format = {
    numbers: values.slice(0, 3), bullets: values.slice(3, -2), align: values.at(-2), gapCm: Number(values.at(-1)),
  }
  return isListFormat(format) && encodeListFormat(format) === text ? format : null
}
