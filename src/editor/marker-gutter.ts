import { t } from '../i18n'
import { MAX_MARKER_GAP_CM } from '../shared/list-format'

export const MAX_INLINE_MARKER_EM = 9

function parseMeasure(text: string | null, maximum: number): number | null {
  if (text === null || !/^\d(?:\.\d{1,3})?$/.test(text)) return null
  const value = Number(text)
  return value <= maximum ? value : null
}

export function parseMarkerWidth(text: string | null): number | null {
  return parseMeasure(text, MAX_INLINE_MARKER_EM)
}

export function validMarkerWidth(value: unknown): value is number {
  return typeof value === 'number' && parseMarkerWidth(String(value)) === value
}

/** The UnmarkedItem stores the measured marker column in em and the text gap in cm. */
export function encodeMarkerGutter(widthEm: number, gapCm: number): string {
  if (!Number.isFinite(widthEm) || !Number.isFinite(gapCm)) throw RangeError(t('Medida do marcador inválida.'))
  const width = Math.max(0, Math.min(widthEm, MAX_INLINE_MARKER_EM))
  const gap = Math.max(0, Math.min(gapCm, MAX_MARKER_GAP_CM))
  return Number(width.toFixed(3)) + ' ' + Number(gap.toFixed(3))
}

function decodeMeasures(value: unknown): { widthEm: number; gapCm: number } | null {
  if (typeof value !== 'string' || value.length > 11) return null
  const measures = value.split(' ')
  if (measures.length !== 2) return null
  const widthEm = parseMarkerWidth(measures[0])
  const gapCm = parseMeasure(measures[1], MAX_MARKER_GAP_CM)
  return widthEm !== null && gapCm !== null ? { widthEm, gapCm } : null
}

// A command can release the head's column while its children still need the
// exact width. Keep this distinct from a manual, signed line indentation.
const childPrefix = 'children '

export function childMarkerGutter(dimensions: string) {
  return childPrefix + dimensions
}

export function hasChildGutter(value: unknown) {
  return typeof value === 'string' && value.startsWith(childPrefix)
}

export function hasHeadGutter(value: unknown) {
  return !!value && !hasChildGutter(value)
}

export function gutterMeasures(value: string) {
  return hasChildGutter(value) ? value.slice(childPrefix.length) : value
}

export function decodeMarkerGutter(value: unknown) {
  return typeof value === 'string' ? decodeMeasures(gutterMeasures(value)) : null
}

// An unmarked parent can retain extra space on its first line alone. The
// recorded level releases that space whenever the line changes indentation.
export function decodeHeadMarkerSpace(value: unknown) {
  if (typeof value !== 'string') return null
  const separator = value.indexOf(' ')
  const level = value.slice(0, separator)
  const measure = decodeMeasures(value.slice(separator + 1))
  return /^[1-9]\d*$/.test(level) && Number.isSafeInteger(Number(level)) && measure
    ? { level: Number(level), ...measure } : null
}
